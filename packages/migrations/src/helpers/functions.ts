import type { MigrationStep } from "../migration"
import { endLineComment, quoteIdentifier, quoteLiteral } from "../sql"

import { invertStep } from "./step"

/** Parameter of a function: its SQL type, such as `"text"`, or its type with its mode and its SQL default. */
export type FunctionParameter =
  | string
  | {
      readonly type: string
      /** How the function takes the parameter: `"in"`, by default, `"out"`, `"inout"`, or `"variadic"`. */
      readonly mode?: "in" | "out" | "inout" | "variadic"
      /** SQL expression that a call without the parameter takes, such as `"null"`. */
      readonly default?: string
    }

/** Parameters of a function by name, in the order of the function. */
export type FunctionParameters = Readonly<Record<string, FunctionParameter>>

/** Property of a parameter given as an object, such as `"default"`. */
type ParameterOption = keyof Exclude<FunctionParameter, string>

/** Type that a property of a parameter other than its type, mode, and default is checked against, naming the reason. */
interface NotAParameterOption {
  readonly NotAParameterOption: ParameterOption
}

/**
 * Parameter `P` of `defineFunction` with every property other than those of `FunctionParameter` rejected.
 *
 * Inferring the parameters loses the check of excess properties of an object literal, which would let a misspelled `default` drop the default.
 */
type ExactParameter<P> = P extends string
  ? P
  : {
      readonly [Option in keyof P]: Option extends ParameterOption ? P[Option] : NotAParameterOption
    }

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
 * Export the definition from the module of the migration that creates or replaces the function, so that a later migration that replaces or drops the function imports its last definition.
 * It throws for an empty name and for an invalid parameter.
 */
export function defineFunction<const Parameters extends FunctionParameters>(
  name: string,
  parameters: Parameters & {
    readonly [Name in keyof Parameters]: ExactParameter<Parameters[Name]>
  },
  definition: string,
): FunctionDefinition<Parameters> {
  quoteIdentifier(name)
  checkParameters(name, parameters)
  return { name, parameters, definition }
}

/**
 * Builds a step that creates a function, and drops it on rollback.
 *
 * Rollback drops the function of the types of the parameters, keeping its overloads, and fails when other objects depend on it, such as a trigger.
 * It throws for an invalid parameter.
 */
export function createFunction(definition: FunctionDefinition): MigrationStep {
  const parameters = checkParameters(definition.name, definition.parameters)
  const signature: string[] = []
  for (const parameter of parameters) {
    signature.push(parameter.declaration)
  }
  return {
    up: `CREATE FUNCTION ${formatFunction(definition, parameters)}`,
    // `DROP FUNCTION` rejects defaults, and ignores the `OUT` parameters.
    down: `DROP FUNCTION ${quoteIdentifier(definition.name)}(${signature.join(", ")})`,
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
 * To change what `CREATE OR REPLACE FUNCTION` cannot change, such as the types of the parameters or the return type, drop the function with `dropFunction` and create it with `createFunction`.
 * It throws for an invalid parameter, for definitions of different names or parameters, and for a default that only one of them gives, which `CREATE OR REPLACE FUNCTION` cannot remove.
 */
export function replaceFunction(from: FunctionDefinition, to: FunctionDefinition): MigrationStep {
  const fromParameters = checkParameters(from.name, from.parameters)
  const toParameters = checkParameters(to.name, to.parameters)
  checkReplacement(from, fromParameters, to, toParameters)
  // Both definitions give one name and the same types, so one check finds the function of both directions.
  const check = formatExistenceCheck(from.name, fromParameters)
  return {
    up: `${check}CREATE OR REPLACE FUNCTION ${formatFunction(to, toParameters)}`,
    down: `${check}CREATE OR REPLACE FUNCTION ${formatFunction(from, fromParameters)}`,
  }
}

/**
 * Builds the statement that fails for a function missing from the target schema, with the separator of the statement that follows it.
 *
 * `CREATE OR REPLACE FUNCTION` creates a missing function, such as of a name with a typo or of other types, rather than failing as `DROP FUNCTION` does, so the cast first fails for it.
 */
function formatExistenceCheck(name: string, parameters: readonly CheckedParameter[]): string {
  const types: string[] = []
  for (const parameter of parameters) {
    // PostgreSQL identifies a function by the types of its parameters other than `OUT`.
    if (parameter.mode !== "out") {
      types.push(endLineComment(parameter.type))
    }
  }
  return `SELECT pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), ${quoteLiteral(name)}, ${quoteLiteral(types.join(", "))})::pg_catalog.regprocedure\n;\n`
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
): string {
  const lines: string[] = []
  for (const parameter of parameters) {
    lines.push(
      parameter.default === undefined
        ? parameter.declaration
        : `${parameter.declaration} DEFAULT ${endLineComment(parameter.default)}`,
    )
  }
  const list = lines.length === 0 ? "()" : `(\n  ${lines.join(",\n  ")}\n)`
  return `${quoteIdentifier(definition.name)}${list} ${definition.definition}`
}

/** Parameter of a function with its name, its mode, `"in"` when the definition gives none, its optional SQL default, and its SQL declaration. */
interface CheckedParameter {
  readonly name: string
  readonly mode: "in" | "out" | "inout" | "variadic"
  readonly type: string
  readonly default: string | undefined
  /** The mode, the quoted name, and the type, as `DROP FUNCTION` takes them. */
  readonly declaration: string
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
      type,
      mode = "in",
      default: defaultValue,
    } = typeof value === "string" ? { type: value } : value
    if (typeof type !== "string") {
      throw describe("type must be a string")
    }
    if (!parameterModes.includes(mode)) {
      throw describe("mode must be in, out, inout, or variadic")
    }
    if (defaultValue !== undefined && typeof defaultValue !== "string") {
      throw describe("default must be a string")
    }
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
      declaration: `${prefix}${quoteIdentifier(parameter)} ${endLineComment(type)}`,
    })
  }
  return result
}
