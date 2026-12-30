import type { SqlFragment } from "kern-db"
import { identifier, joinSql, literal, sql, sqlText, unsafeSql } from "kern-db"

import type { MigrationStep } from "../migration"
import { checkOptions } from "../options"
import { endLineComment, isSqlInput, quoteDollar, type SqlInput, toSqlText } from "../sql"

import { combineSteps, invertStep } from "./step"

/** How a function takes a parameter. */
type ParameterMode = "in" | "out" | "inout" | "variadic"

/** Parameter of a function: its SQL type, such as `"text"`, or its type with its mode and its SQL default. */
export type FunctionParameter =
  | SqlInput
  | {
      readonly type: SqlInput
      /** How the function takes the parameter: `"in"`, by default, `"out"`, `"inout"`, or `"variadic"`. */
      readonly mode?: ParameterMode
      /** SQL expression that a call without the parameter takes, such as `"null"`. */
      readonly default?: SqlInput
    }

/** Parameters of a function by name, in the order of the function. */
export type FunctionParameters = Readonly<Record<string, FunctionParameter>>

/** Property of a parameter given as an object, such as `"default"`. */
type ParameterOption = keyof Exclude<FunctionParameter, SqlInput>

/** Type that a property of a parameter other than its type, mode, and default is checked against, naming the reason. */
interface NotAParameterOption {
  readonly NotAParameterOption: ParameterOption
}

/**
 * Parameter `P` of `defineFunction` with every property other than those of `FunctionParameter` rejected.
 *
 * Inferring the parameters loses the check of excess properties of an object literal, which would let a misspelled `default` drop the default.
 */
type ExactParameter<P> = P extends SqlInput
  ? P
  : {
      readonly [Option in keyof P]: Option extends ParameterOption ? P[Option] : NotAParameterOption
    }

/** Type `T` with a fragment as a string, distributed over a union such as `SqlInput`. */
type RenderedSql<T> = T extends SqlFragment ? string : T

/** Parameter `P` of `defineFunction` with its SQL fragments as strings, as the definition keeps them. */
type RenderedParameter<P> = P extends SqlInput
  ? RenderedSql<P>
  : { readonly [Option in keyof P]: RenderedSql<P[Option]> }

/** Parameters `P` of `defineFunction` with their SQL fragments as strings. */
type RenderedParameters<P> = { readonly [Name in keyof P]: RenderedParameter<P[Name]> }

/** Definition of a function that the function helpers create, drop, and replace: its name, its parameters by name, and its SQL after the parameters. */
export interface FunctionDefinition<Parameters extends FunctionParameters = FunctionParameters> {
  readonly name: string
  readonly parameters: Parameters
  /** SQL of the function after its parameters, such as `"RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b"`. */
  readonly definition: string
}

/**
 * Defines a function for the function helpers, such as `createFunction`.
 *
 * `parameters` gives each parameter by its name, in order, such as `{ task: "text", payload: { type: "jsonb", default: "null" }, id: { mode: "out", type: "bigint" } }`.
 * `definition` is the SQL of the function after its parameters, such as `"RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b"`.
 *
 * The definition keeps the SQL of fragments as strings.
 * Export the definition from the module of the migration that creates or replaces the function, so that a later migration that replaces or drops the function imports its last definition.
 * It throws for an empty name, for an invalid parameter, and for a fragment with a parameter.
 */
export function defineFunction<const Parameters extends FunctionParameters>(
  name: string,
  parameters: Parameters & {
    readonly [Name in keyof Parameters]: ExactParameter<Parameters[Name]>
  },
  definition: SqlInput,
): FunctionDefinition<RenderedParameters<Parameters>> {
  identifier(name)
  const rendered: Record<string, FunctionParameter> = {}
  for (const parameter of checkParameters(name, parameters)) {
    rendered[parameter.name] = parameter.rendered
  }
  return {
    name,
    parameters: rendered as RenderedParameters<Parameters>,
    definition: toSqlText(definition),
  }
}

/**
 * Builds a step that creates a function, and drops it on rollback.
 *
 * Rollback drops the function of the types of the parameters, keeping its overloads, and fails when other objects depend on it, such as a trigger.
 * It throws for an invalid parameter.
 */
export function createFunction(definition: FunctionDefinition): MigrationStep {
  const parameters = checkParameters(definition.name, definition.parameters)
  const signature = parameters.map(parameter => parameter.declaration)
  return {
    up: sqlText`CREATE FUNCTION ${formatFunction(definition, parameters)}`,
    // `DROP FUNCTION` rejects defaults, and ignores the `OUT` parameters.
    down: sqlText`DROP FUNCTION ${identifier(definition.name)}(${signature.length === 0 ? sql`` : joinSql(signature)})`,
  }
}

/**
 * Builds a step that drops a function, and creates it again on rollback as `createFunction` of the same definition does.
 *
 * Rollback restores neither the grants on the function nor anything else that the definition does not describe, such as its comment.
 */
export function dropFunction(definition: FunctionDefinition): MigrationStep {
  return invertStep(createFunction(definition))
}

/**
 * Builds a step that replaces a function of definition `from` with definition `to` by `CREATE OR REPLACE FUNCTION`, and restores `from` on rollback the same way.
 *
 * Replacing keeps the owner of the function, the grants on it, and the objects that depend on it, such as triggers, and requires `to` to return the type that the function returns.
 * `from` and `to` must give the same name and the same parameters as the function has, whose defaults may differ, with each type written the same, such as `integer` in both rather than `int` in one.
 * To change what `CREATE OR REPLACE FUNCTION` cannot change, such as the types of the parameters or the return type, recreate the function with `recreateFunction`.
 * It throws for an invalid parameter, for definitions of different names or parameters, and for a default that only one of them gives, which `CREATE OR REPLACE FUNCTION` cannot remove.
 */
export function replaceFunction(from: FunctionDefinition, to: FunctionDefinition): MigrationStep {
  const fromParameters = checkParameters(from.name, from.parameters)
  const toParameters = checkParameters(to.name, to.parameters)
  checkReplacement(from, fromParameters, to, toParameters)
  // Both definitions give one name and the same types, so one check finds the function of both directions.
  const check = formatExistenceCheck(from.name, fromParameters)
  return {
    up: sqlText`${check}CREATE OR REPLACE FUNCTION ${formatFunction(to, toParameters)}`,
    down: sqlText`${check}CREATE OR REPLACE FUNCTION ${formatFunction(from, fromParameters)}`,
  }
}

/**
 * Builds a pair of steps that recreate a function of definition `from` as definition `to`, keeping its owner and the privileges on it: the first step drops the function, and the second creates it.
 *
 * Use it for a change that `replaceFunction` cannot make, such as of the parameters or the return type, and put between the steps the steps that the function must not exist for, such as an `alterTable` of a table that its body depends on.
 * Spread the pair into the steps of a migration when nothing goes between them, such as `...recreateFunction(from, to)`.
 * For functions that depend on each other, drop a function before the functions that it calls, and create the functions that it calls before it.
 *
 * Rollback drops `to` and creates `from` with the owner and the privileges that `to` had.
 * Both steps must be in one migration: the second fails when the first did not run in its transaction.
 *
 * Recreating fails when other objects depend on the function, such as a trigger, and loses what the definitions do not describe, such as its comment.
 * A privilege that a role other than the owner granted becomes one that the owner granted.
 * Giving the function back to an owner other than the role of the migration requires, unless that role is a superuser, that it can `SET ROLE` to the owner, and that the owner has `CREATE` on the schema of the function.
 * Restoring privileges that differ from those of the new function then requires that role to inherit the privileges of the owner.
 * It throws for an invalid parameter.
 */
export function recreateFunction(
  from: FunctionDefinition,
  to: FunctionDefinition,
): readonly [drop: MigrationStep, create: MigrationStep] {
  const fromParameters = checkParameters(from.name, from.parameters)
  const toParameters = checkParameters(to.name, to.parameters)
  const fromFunction = formatRegprocedure(from.name, fromParameters)
  const toFunction = formatRegprocedure(to.name, toParameters)
  // Names the pair among those of the transaction, such as of the other functions that its migration recreates; JSON keeps the key unambiguous for any names.
  const key = literal(
    JSON.stringify([
      from.name,
      listIdentityTypes(fromParameters),
      to.name,
      listIdentityTypes(toParameters),
    ]),
  )
  return [
    combineSteps(
      {
        up: saveOwnerAndPrivileges(key, fromFunction),
        down: restoreOwnerAndPrivileges(key, from.name, fromFunction),
      },
      dropFunction(from),
    ),
    combineSteps(createFunction(to), {
      up: restoreOwnerAndPrivileges(key, to.name, toFunction),
      down: saveOwnerAndPrivileges(key, toFunction),
    }),
  ]
}

// Setting local to the transaction that keeps the owners and the privileges of the functions that `recreateFunction` has dropped, as a JSON object by the keys of their pairs of steps.
const recreatedFunctionsSetting = /* @__PURE__ */ literal("kern_migrations.recreated_functions")

/**
 * Builds the SQL expression of the privileges of ACL `acl` of a function owned by `owner` as JSON: an array of the grantees by OID, `0` for `PUBLIC`, each with whether it can grant, in the order of the OIDs.
 *
 * - An ACL of `NULL` gives the default privileges of PostgreSQL, so that privileges compare whether the ACL is explicit or not.
 * - It gives roles by OID rather than by name, as the text of an ACL does, since a step between the steps of a pair may rename a role and give its name to another one.
 * - It leaves out who granted a privilege, which restoring cannot keep.
 */
function formatPrivileges(acl: SqlFragment, owner: SqlFragment): SqlFragment {
  return sql`(
  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('grantee', held.grantee::pg_catalog.text, 'grantable', held.grantable)
      ORDER BY held.grantee
    ),
    '[]'
  )
  FROM (
    SELECT acl.grantee, pg_catalog.bool_or(acl.is_grantable) AS grantable
    FROM pg_catalog.aclexplode(coalesce(${acl}, pg_catalog.acldefault('f', ${owner}))) AS acl
    GROUP BY acl.grantee
  ) AS held
)`
}

/**
 * Builds the statement that saves the owner and the privileges of the function of SQL expression `target` under SQL literal `key` in a setting local to the transaction, which fails for a function missing from the target schema.
 *
 * The steps of a pair are SQL scripts that share no state of the process, which several calls that migrate at once, such as of tenants, would share too, so the transaction carries it.
 */
function saveOwnerAndPrivileges(key: SqlFragment, target: SqlFragment): string {
  return sqlText`SELECT pg_catalog.set_config(
  ${recreatedFunctionsSetting},
  (
    coalesce(nullif(pg_catalog.current_setting(${recreatedFunctionsSetting}, true), ''), '{}')::pg_catalog.jsonb
    || pg_catalog.jsonb_build_object(
      ${key},
      pg_catalog.jsonb_build_object(
        'owner', proc.proowner::pg_catalog.text,
        'privileges', ${formatPrivileges(sql`proc.proacl`, sql`proc.proowner`)}
      )
    )
  )::pg_catalog.text,
  true
)
FROM pg_catalog.pg_proc AS proc
WHERE proc.oid = ${target}`
}

/**
 * Builds the statement that gives the function `name` of SQL expression `target` the owner and the privileges saved under SQL literal `key`, and removes them from the setting.
 *
 * - It fails when the setting has no such key, since the step that saves it did not run in the transaction.
 * - It changes the owner first, since PostgreSQL rewrites the ACL of a function for its new owner.
 * - It changes no privileges of a function whose privileges equal the saved ones, so that the ACL of a function of default privileges stays `NULL` when PostgreSQL creates it so.
 * - Otherwise it revokes what the function has, such as the default privileges of its owner, which may differ from those that the dropped function was created with, and grants what each saved grantee had, with its grant option.
 * - It fails for a saved grantee that no longer exists, such as a role that a step between the steps of the pair dropped.
 * - It fails when the function then has other privileges than the saved ones, since `GRANT` and `REVOKE` by a role that has a privilege without its grant option may only warn and change nothing, such as by a role of the migration that can set the owner but does not inherit its privileges.
 */
function restoreOwnerAndPrivileges(key: SqlFragment, name: string, target: SqlFragment): string {
  const quotedName = literal(name)
  return `DO ${quoteDollar(sqlText`
DECLARE
  target pg_catalog.regprocedure := ${target};
  saved_functions pg_catalog.jsonb := nullif(pg_catalog.current_setting(${recreatedFunctionsSetting}, true), '')::pg_catalog.jsonb;
  saved pg_catalog.jsonb := saved_functions -> ${key};
  saved_owner pg_catalog.oid;
  function_owner pg_catalog.oid;
  function_privileges pg_catalog.jsonb;
  item record;
BEGIN
  IF saved IS NULL THEN
    RAISE EXCEPTION 'Cannot restore the owner and the privileges of function %: the step of recreateFunction that drops the function it replaces did not run in this transaction', ${quotedName};
  END IF;
  PERFORM pg_catalog.set_config(${recreatedFunctionsSetting}, (saved_functions - ${key})::pg_catalog.text, true);
  saved_owner := (saved ->> 'owner')::pg_catalog.oid;
  SELECT proc.proowner INTO function_owner FROM pg_catalog.pg_proc AS proc WHERE proc.oid = target;
  IF function_owner <> saved_owner THEN
    EXECUTE pg_catalog.format('ALTER FUNCTION %s OWNER TO %I', target, pg_catalog.pg_get_userbyid(saved_owner));
  END IF;
  SELECT ${formatPrivileges(sql`proc.proacl`, sql`proc.proowner`)} INTO function_privileges
  FROM pg_catalog.pg_proc AS proc
  WHERE proc.oid = target;
  IF function_privileges <> saved -> 'privileges' THEN
    FOR item IN
      SELECT granted.grantee, role.rolname
      FROM (
        SELECT (privilege ->> 'grantee')::pg_catalog.oid AS grantee
        FROM pg_catalog.jsonb_array_elements(function_privileges) AS privilege
      ) AS granted
      LEFT JOIN pg_catalog.pg_roles AS role ON role.oid = granted.grantee
    LOOP
      EXECUTE pg_catalog.format(
        'REVOKE ALL ON FUNCTION %s FROM %s',
        target,
        CASE item.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(item.rolname) END
      );
    END LOOP;
    FOR item IN
      SELECT granted.grantee, granted.grantable, role.rolname
      FROM (
        SELECT (privilege ->> 'grantee')::pg_catalog.oid AS grantee, (privilege ->> 'grantable')::boolean AS grantable
        FROM pg_catalog.jsonb_array_elements(saved -> 'privileges') AS privilege
      ) AS granted
      LEFT JOIN pg_catalog.pg_roles AS role ON role.oid = granted.grantee
    LOOP
      IF item.grantee <> 0 AND item.rolname IS NULL THEN
        RAISE EXCEPTION 'Cannot restore the privileges of function %: the role of OID % that had them no longer exists', ${quotedName}, item.grantee;
      END IF;
      EXECUTE pg_catalog.format(
        'GRANT EXECUTE ON FUNCTION %s TO %s%s',
        target,
        CASE item.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(item.rolname) END,
        CASE WHEN item.grantable THEN ' WITH GRANT OPTION' ELSE '' END
      );
    END LOOP;
    SELECT ${formatPrivileges(sql`proc.proacl`, sql`proc.proowner`)} INTO function_privileges
    FROM pg_catalog.pg_proc AS proc
    WHERE proc.oid = target;
    IF function_privileges <> saved -> 'privileges' THEN
      RAISE EXCEPTION 'Cannot restore the privileges of function %: the role of the migration could not revoke and grant them as the owner of the function', ${quotedName};
    END IF;
  END IF;
END
`)}`
}

/**
 * Builds the statement that fails for a function missing from the target schema, with the separator of the statement that follows it.
 *
 * `CREATE OR REPLACE FUNCTION` creates a missing function, such as of a name with a typo or of other types, rather than failing as `DROP FUNCTION` does, so the cast first fails for it.
 */
function formatExistenceCheck(name: string, parameters: readonly CheckedParameter[]): SqlFragment {
  return sql`SELECT ${formatRegprocedure(name, parameters)}\n;\n`
}

/** Builds the SQL expression of the function `name` of the target schema as `regprocedure`, whose cast fails for a function that the schema lacks. */
function formatRegprocedure(name: string, parameters: readonly CheckedParameter[]): SqlFragment {
  return sql`pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), ${literal(name)}, ${literal(listIdentityTypes(parameters))})::pg_catalog.regprocedure`
}

/** Lists the types of the parameters that identify a function for PostgreSQL, those other than `OUT`, as `regprocedure` takes them. */
function listIdentityTypes(parameters: readonly CheckedParameter[]): string {
  const types: string[] = []
  for (const parameter of parameters) {
    if (parameter.mode !== "out") {
      types.push(endLineComment(parameter.type))
    }
  }
  return types.join(", ")
}

/**
 * Throws when definitions `from` and `to` give different names or parameters, or a default that only one of them gives, which `CREATE OR REPLACE FUNCTION` cannot remove.
 *
 * It compares the types as text, rejecting such as `int` and `integer`, since definitions of different types could name two overloads, and each direction would replace another one.
 */
function checkReplacement(
  from: FunctionDefinition,
  fromParameters: readonly CheckedParameter[],
  to: FunctionDefinition,
  toParameters: readonly CheckedParameter[],
): void {
  const describe = (problem: string) =>
    new Error(`Cannot replace function ${from.name}: ${problem}`)
  if (from.name !== to.name) {
    throw describe(`the definition that replaces it names function ${to.name}`)
  }
  if (fromParameters.length !== toParameters.length) {
    throw describe(
      `its definitions give ${fromParameters.length} and ${toParameters.length} parameters, and must give the same parameters`,
    )
  }
  for (let index = 0; index < fromParameters.length; index++) {
    const before = fromParameters[index]!
    const after = toParameters[index]!
    if (before.name !== after.name || before.mode !== after.mode || before.type !== after.type) {
      throw describe(
        `parameter ${index + 1} is ${describeParameter(before)} in one definition and ${describeParameter(after)} in the other, and must be the same`,
      )
    }
    if ((before.default === undefined) !== (after.default === undefined)) {
      throw describe(
        `give a default of parameter ${before.name} in both definitions or in neither, since CREATE OR REPLACE FUNCTION cannot remove a default`,
      )
    }
  }
}

/** Names a parameter with its mode and its type for an error, such as `OUT id bigint`. */
function describeParameter(parameter: CheckedParameter): string {
  return `${parameter.mode.toUpperCase()} ${parameter.name} ${parameter.type}`
}

/** Builds the SQL of a function that follows `CREATE FUNCTION` or `CREATE OR REPLACE FUNCTION`: its name, its parameters with their defaults, and its definition. */
function formatFunction(
  definition: FunctionDefinition,
  parameters: readonly CheckedParameter[],
): SqlFragment {
  const lines: SqlFragment[] = []
  for (const parameter of parameters) {
    lines.push(
      parameter.default === undefined
        ? parameter.declaration
        : sql`${parameter.declaration} DEFAULT ${unsafeSql(endLineComment(parameter.default))}`,
    )
  }
  const list = lines.length === 0 ? sql`()` : sql`(\n  ${joinSql(lines, sql`,\n  `)}\n)`
  return sql`${identifier(definition.name)}${list} ${unsafeSql(toSqlText(definition.definition))}`
}

/** Parameter of a function with its name, its mode, `"in"` when the definition gives none, its optional SQL default, and its SQL declaration. */
interface CheckedParameter {
  readonly name: string
  readonly mode: ParameterMode
  readonly type: string
  readonly default: string | undefined
  /** The mode, the quoted name, and the type, as `DROP FUNCTION` takes them. */
  readonly declaration: SqlFragment
  /** The parameter as the definition of `defineFunction` keeps it: in the form that it was given, with its SQL as strings. */
  readonly rendered: FunctionParameter
}

/** Builds a parameter given as an object with its SQL as strings, with the mode and the default that it gives. */
function renderParameterObject(
  type: string,
  mode: ParameterMode | undefined,
  defaultValue: string | undefined,
): FunctionParameter {
  const rendered: { type: string; mode?: ParameterMode; default?: string } = { type }
  if (mode !== undefined) {
    rendered.mode = mode
  }
  if (defaultValue !== undefined) {
    rendered.default = defaultValue
  }
  return rendered
}

const parameterModes: readonly string[] = ["in", "out", "inout", "variadic"]

/**
 * Checks the parameters of the definition of function `name`, and gives each with its name, its mode, its optional default, and its SQL declaration.
 *
 * It throws for an invalid parameter, such as from JavaScript, which would otherwise fail only when the step runs, such as on rollback of `dropFunction`.
 */
function checkParameters(name: string, parameters: FunctionParameters): CheckedParameter[] {
  const result: CheckedParameter[] = []
  for (const [parameter, value] of Object.entries(parameters)) {
    const describe = (problem: string) =>
      new Error(`Invalid parameter ${parameter} of function ${name}: ${problem}`)
    const {
      type: typeInput,
      mode: modeInput,
      default: defaultInput,
    } = isSqlInput(value) ? { type: value } : value
    const mode = modeInput === undefined ? "in" : modeInput
    if (!isSqlInput(typeInput)) {
      throw describe("type must be a string or a SQL fragment")
    }
    // Checking the type first rejects a fragment of another copy of `kern-db` as SQL rather than for its properties.
    if (!isSqlInput(value)) {
      checkOptions(`parameter ${parameter} of function ${name}`, value, {
        type: true,
        mode: true,
        default: true,
      })
    }
    if (!parameterModes.includes(mode)) {
      throw describe("mode must be in, out, inout, or variadic")
    }
    if (defaultInput !== undefined && !isSqlInput(defaultInput)) {
      throw describe("default must be a string or a SQL fragment")
    }
    const type = toSqlText(typeInput)
    const defaultValue = defaultInput === undefined ? undefined : toSqlText(defaultInput)
    // PostgreSQL rejects it only when the step runs, such as on rollback of `dropFunction`, after the function is gone.
    if (defaultValue !== undefined && mode === "out") {
      throw describe("an out parameter takes no default")
    }
    const prefix = mode === "in" ? "" : `${mode.toUpperCase()} `
    result.push({
      name: parameter,
      mode,
      type,
      default: defaultValue,
      rendered: isSqlInput(value) ? type : renderParameterObject(type, modeInput, defaultValue),
      declaration: sql`${unsafeSql(prefix)}${identifier(parameter)} ${unsafeSql(endLineComment(type))}`,
    })
  }
  return result
}
