import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { literal, sql } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { defineMigrations } from "../history"
import { runChange } from "../migration"
import { createMigrationSearchPath } from "../target"
import { verifyMigrations } from "../verification/verify"

import { addColumn } from "./columns"
import {
  createFunction,
  defineFunction,
  dropFunction,
  recreateFunction,
  replaceFunction,
} from "./functions"
import { combineSteps, invertStep } from "./step"
import { applyStep, helperSchema, inHelperSchema } from "./testing"

const addDefinition = "RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b"

const addParameters = {
  a: "integer",
  b: "integer",
}

const add = defineFunction("add", addParameters, addDefinition)

// The function `add` with a parameter that `CREATE OR REPLACE FUNCTION` cannot add.
const addOfThree = defineFunction(
  "add",
  { ...addParameters, c: { type: "integer", default: "0" } },
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b + c",
)

// Roles that the tests of privileges create in their test transactions, which drop them.
const readerRole = "migrations_helpers_reader"
const granterRole = "migrations_helpers_granter"
const ownerRole = "migrations_helpers_owner"
const renamedRole = "migrations_helpers_renamed"
const migratorRole = "migrations_helpers_migrator"
const addOfThreeSignature = "add(integer, integer, integer)"
const createAdd = `CREATE FUNCTION add(a integer, b integer) ${addDefinition}`

const checkSum = `SELECT pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), 'sum', 'integer, integer[]')::pg_catalog.regprocedure`

describe("defineFunction", () => {
  it("gives the name, the parameters, and the definition of a function", () => {
    expect(add).toEqual({ name: "add", parameters: addParameters, definition: addDefinition })
  })

  it("keeps fragments of the parameters and the definition as their text", () => {
    expect(
      defineFunction(
        "greet",
        {
          greeting: sql`text`,
          name: { type: sql`text`, default: literal("world") },
        },
        sql`RETURNS text LANGUAGE sql RETURN greeting || ${literal(", ")} || name`,
      ),
    ).toEqual({
      name: "greet",
      parameters: {
        greeting: "text",
        name: { type: "text", default: "'world'" },
      },
      definition: "RETURNS text LANGUAGE sql RETURN greeting || ', ' || name",
    })
  })

  it("throws for an empty name", () => {
    expect(getThrownError(() => defineFunction("", addParameters, addDefinition))).toEqual(
      new TypeError("identifier() takes names as non-empty strings"),
    )
  })

  it("throws for an invalid parameter", () => {
    expect(
      getThrownError(() =>
        defineFunction("f", { a: { type: "integer", mode: "output" as never } }, addDefinition),
      ),
    ).toEqual(
      new Error("Invalid parameter a of function f: mode must be in, out, inout, or variadic"),
    )
    expect(
      getThrownError(() =>
        defineFunction("f", { a: { type: "integer", mode: null as never } }, addDefinition),
      ),
    ).toEqual(
      new Error("Invalid parameter a of function f: mode must be in, out, inout, or variadic"),
    )
    expect(
      getThrownError(() =>
        defineFunction("f", { a: { type: "integer", default: 0 as never } }, addDefinition),
      ),
    ).toEqual(
      new Error("Invalid parameter a of function f: default must be a string or a SQL fragment"),
    )
    expect(getThrownError(() => defineFunction("f", { a: {} as never }, addDefinition))).toEqual(
      new Error("Invalid parameter a of function f: type must be a string or a SQL fragment"),
    )
    expect(
      getThrownError(() =>
        defineFunction("f", { a: { mode: "out", type: "integer", default: "0" } }, addDefinition),
      ),
    ).toEqual(new Error("Invalid parameter a of function f: an out parameter takes no default"))
  })
})

describe("createFunction", () => {
  it("creates a function of quoted names of parameters, and drops it by their types", () => {
    expect(createFunction(add)).toEqual({
      up: `CREATE FUNCTION "add"(\n  "a" integer,\n  "b" integer\n) ${addDefinition}`,
      down: 'DROP FUNCTION "add"("a" integer, "b" integer)',
    })
  })

  it("creates a function without parameters", () => {
    expect(
      createFunction(defineFunction("now_utc", {}, "RETURNS timestamp LANGUAGE sql RETURN now()")),
    ).toEqual({
      up: 'CREATE FUNCTION "now_utc"() RETURNS timestamp LANGUAGE sql RETURN now()',
      down: 'DROP FUNCTION "now_utc"()',
    })
  })

  it("creates parameters with their modes and defaults, and drops the function without the defaults", () => {
    expect(
      createFunction(
        defineFunction(
          "enqueue",
          {
            task: "text",
            payload: { type: "jsonb", default: "null" },
            tags: { mode: "variadic", type: "text[]", default: "'{}'" },
            id: { mode: "out", type: "bigint" },
          },
          "LANGUAGE sql BEGIN ATOMIC SELECT 1; END",
        ),
      ),
    ).toEqual({
      up: `CREATE FUNCTION "enqueue"(\n  "task" text,\n  "payload" jsonb DEFAULT null,\n  VARIADIC "tags" text[] DEFAULT '{}',\n  OUT "id" bigint\n) LANGUAGE sql BEGIN ATOMIC SELECT 1; END`,
      down: 'DROP FUNCTION "enqueue"("task" text, "payload" jsonb, VARIADIC "tags" text[], OUT "id" bigint)',
    })
  })

  it("ends a type or a default with a line comment with a line break, so that the comment does not comment out the SQL after it", () => {
    expect(
      createFunction(
        defineFunction(
          "convert",
          {
            rate: "numeric -- per unit",
            amount: { type: "numeric -- in cents", default: "0 -- none" },
          },
          "RETURNS numeric LANGUAGE sql RETURN amount * rate",
        ),
      ),
    ).toEqual({
      up: 'CREATE FUNCTION "convert"(\n  "rate" numeric -- per unit\n,\n  "amount" numeric -- in cents\n DEFAULT 0 -- none\n\n) RETURNS numeric LANGUAGE sql RETURN amount * rate',
      down: 'DROP FUNCTION "convert"("rate" numeric -- per unit\n, "amount" numeric -- in cents\n)',
    })
  })

  it("throws for an invalid parameter of a definition written as an object", () => {
    expect(
      getThrownError(() =>
        createFunction({
          name: "f",
          parameters: { a: { type: "integer", mode: "output" as never } },
          definition: addDefinition,
        }),
      ),
    ).toEqual(
      new Error("Invalid parameter a of function f: mode must be in, out, inout, or variadic"),
    )
  })
})

describe("dropFunction", () => {
  it("drops a function, and creates it again as createFunction does", () => {
    expect(
      dropFunction(
        defineFunction(
          "add",
          {
            a: "integer",
            b: { type: "integer", default: "0" },
          },
          addDefinition,
        ),
      ),
    ).toEqual({
      up: 'DROP FUNCTION "add"("a" integer, "b" integer)',
      down: `CREATE FUNCTION "add"(\n  "a" integer,\n  "b" integer DEFAULT 0\n) ${addDefinition}`,
    })
  })

  it("throws for an out parameter with a default before it drops the function, whose rollback could not create it again", () => {
    expect(
      getThrownError(() =>
        dropFunction({
          name: "f",
          parameters: { a: { mode: "out", type: "integer", default: "0" } },
          definition: addDefinition,
        }),
      ),
    ).toEqual(new Error("Invalid parameter a of function f: an out parameter takes no default"))
  })
})

describe("replaceFunction", () => {
  it("checks that the target schema has the function of the types of the parameters other than OUT, replaces its definition, and restores the previous definition", () => {
    const sum = defineFunction(
      "sum",
      {
        first: "integer",
        rest: { mode: "variadic", type: "integer[]" },
        total: { mode: "out", type: "integer" },
      },
      "LANGUAGE sql IMMUTABLE RETURN first + rest[1]",
    )

    expect(
      replaceFunction(
        sum,
        defineFunction(
          sum.name,
          sum.parameters,
          "LANGUAGE sql IMMUTABLE RETURN first + (SELECT sum(x) FROM unnest(rest) AS x)",
        ),
      ),
    ).toEqual({
      up: `${checkSum}\n;\nCREATE OR REPLACE FUNCTION "sum"(\n  "first" integer,\n  VARIADIC "rest" integer[],\n  OUT "total" integer\n) LANGUAGE sql IMMUTABLE RETURN first + (SELECT sum(x) FROM unnest(rest) AS x)`,
      down: `${checkSum}\n;\nCREATE OR REPLACE FUNCTION "sum"(\n  "first" integer,\n  VARIADIC "rest" integer[],\n  OUT "total" integer\n) LANGUAGE sql IMMUTABLE RETURN first + rest[1]`,
    })
  })

  it("writes the parameters of each definition in its direction, whose defaults may differ", () => {
    expect(
      replaceFunction(
        defineFunction(
          "add",
          { a: "integer", b: { type: "integer", default: "0" } },
          addDefinition,
        ),
        defineFunction(
          "add",
          { a: "integer", b: { type: "integer", default: "1" } },
          addDefinition,
        ),
      ),
    ).toEqual({
      up: `SELECT pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), 'add', 'integer, integer')::pg_catalog.regprocedure\n;\nCREATE OR REPLACE FUNCTION "add"(\n  "a" integer,\n  "b" integer DEFAULT 1\n) ${addDefinition}`,
      down: `SELECT pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), 'add', 'integer, integer')::pg_catalog.regprocedure\n;\nCREATE OR REPLACE FUNCTION "add"(\n  "a" integer,\n  "b" integer DEFAULT 0\n) ${addDefinition}`,
    })
  })

  it("compares a type of a fragment by its rendered text", () => {
    const written = {
      name: "echo",
      parameters: { value: sql`text` },
      definition: "RETURNS text LANGUAGE sql RETURN value",
    }

    expect(
      replaceFunction(
        written,
        defineFunction("echo", { value: "text" }, "RETURNS text LANGUAGE sql RETURN value || ''"),
      ).up,
    ).toContain('CREATE OR REPLACE FUNCTION "echo"(\n  "value" text\n)')
  })

  it("throws for definitions of different names", () => {
    expect(
      getThrownError(() =>
        replaceFunction(add, defineFunction("sum", addParameters, addDefinition)),
      ),
    ).toEqual(
      new Error("Cannot replace function add: the definition that replaces it names function sum"),
    )
  })

  it("throws for definitions whose parameters differ in number, name, mode, or type", () => {
    expect(
      getThrownError(() =>
        replaceFunction(add, defineFunction("add", { a: "integer" }, addDefinition)),
      ),
    ).toEqual(
      new Error(
        "Cannot replace function add: its definitions give 2 and 1 parameters, and must give the same parameters",
      ),
    )
    expect(
      getThrownError(() =>
        replaceFunction(add, defineFunction("add", { a: "integer", c: "integer" }, addDefinition)),
      ),
    ).toEqual(
      new Error(
        "Cannot replace function add: parameter 2 is IN b integer in one definition and IN c integer in the other, and must be the same",
      ),
    )
    expect(
      getThrownError(() =>
        replaceFunction(
          add,
          defineFunction(
            "add",
            { a: "integer", b: { mode: "inout", type: "integer" } },
            addDefinition,
          ),
        ),
      ),
    ).toEqual(
      new Error(
        "Cannot replace function add: parameter 2 is IN b integer in one definition and INOUT b integer in the other, and must be the same",
      ),
    )
    // Definitions of other types could name another overload, which applying would replace rather than the function of `from`.
    expect(
      getThrownError(() =>
        replaceFunction(add, defineFunction("add", { a: "integer", b: "int" }, addDefinition)),
      ),
    ).toEqual(
      new Error(
        "Cannot replace function add: parameter 2 is IN b integer in one definition and IN b int in the other, and must be the same",
      ),
    )
  })

  it("throws for a default that only one definition gives, which rollback or applying could not remove", () => {
    const withDefault = defineFunction(
      "add",
      { a: "integer", b: { type: "integer", default: "0" } },
      addDefinition,
    )
    const error = new Error(
      "Cannot replace function add: give a default of parameter b in both definitions or in neither, since CREATE OR REPLACE FUNCTION cannot remove a default",
    )

    expect(getThrownError(() => replaceFunction(add, withDefault))).toEqual(error)
    expect(getThrownError(() => replaceFunction(withDefault, add))).toEqual(error)
  })
})

describe("recreateFunction", () => {
  it("gives a step that saves the owner and the privileges of a function and drops it, and a step that creates the function of the new definition and restores them", () => {
    const [drop, create] = recreateFunction(add, addOfThree)

    expect(drop.up).toStartWith("SELECT pg_catalog.set_config(")
    expect(drop.up).toEndWith('\n;\nDROP FUNCTION "add"("a" integer, "b" integer)')
    expect(drop.down).toStartWith(
      `CREATE FUNCTION "add"(\n  "a" integer,\n  "b" integer\n) ${addDefinition}\n;\nDO $$`,
    )
    expect(create.up).toStartWith(
      `CREATE FUNCTION "add"(\n  "a" integer,\n  "b" integer,\n  "c" integer DEFAULT 0\n) ${addOfThree.definition}\n;\nDO $$`,
    )
    expect(create.down).toStartWith("SELECT pg_catalog.set_config(")
    expect(create.down).toEndWith('\n;\nDROP FUNCTION "add"("a" integer, "b" integer, "c" integer)')
  })

  it("names the saved owner and privileges by the functions of both definitions, so that the pairs of a migration keep theirs apart", () => {
    const key = `'["add","integer, integer","add","integer, integer, integer"]'`
    const [drop, create] = recreateFunction(add, addOfThree)

    for (const change of [drop.up, drop.down, create.up, create.down]) {
      expect(change).toContain(key)
    }
  })

  it("throws for an invalid parameter of either definition", () => {
    const invalid = {
      name: "f",
      parameters: { a: { mode: "out", type: "integer", default: "0" } },
      definition: addDefinition,
    } as const
    const error = new Error("Invalid parameter a of function f: an out parameter takes no default")

    expect(getThrownError(() => recreateFunction(invalid, add))).toEqual(error)
    expect(getThrownError(() => recreateFunction(add, invalid))).toEqual(error)
  })
})

describePostgres("function helpers in PostgreSQL", ({ database, testTransaction }) => {
  it("createFunction creates a function of parameters with modes and defaults, and its rollback drops it", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        createFunction(
          defineFunction(
            "enqueue",
            {
              task: "text",
              payload: { type: "jsonb", default: "null" },
              tags: { mode: "variadic", type: "text[]", default: "'{}'" },
              id: { mode: "out", type: "bigint" },
              created: { mode: "out", type: "boolean" },
            },
            "LANGUAGE sql BEGIN ATOMIC SELECT 1::bigint, true; END",
          ),
        ),
      ),
    )

    expect(result.up).toHaveLength(1)
    expect(result.up[0]).toStartWith(
      "function CREATE OR REPLACE FUNCTION migrations_helpers.enqueue(task text, payload jsonb DEFAULT NULL::jsonb, VARIADIC tags text[] DEFAULT '{}'::text[], OUT id bigint, OUT created boolean)",
    )
    expect(result.down).toEqual(result.before)
  })

  it("createFunction, replaceFunction, and recreateFunction keep a line comment of a type or a default from commenting out the SQL after it", async () => {
    const convert = defineFunction(
      "convert",
      {
        rate: "numeric -- per unit",
        amount: { type: "numeric -- in cents", default: "0 -- none" },
      },
      "RETURNS numeric LANGUAGE sql RETURN amount * rate",
    )
    const result = await testTransaction(() =>
      applyStep(
        database,
        combineSteps(
          createFunction(convert),
          replaceFunction(convert, convert),
          ...recreateFunction(convert, convert),
        ),
      ),
    )

    expect(result.up).toEqual([
      expect.stringContaining("convert(rate numeric, amount numeric DEFAULT 0)"),
    ])
    expect(result.down).toEqual(result.before)
  })

  it("dropFunction drops the overload of its parameters, and its rollback creates it again", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        dropFunction(add),
        `CREATE FUNCTION add(a integer, b integer) ${addDefinition}; CREATE FUNCTION add(a text, b text) RETURNS text LANGUAGE sql RETURN a || b`,
      ),
    )

    expect(result.up).toEqual([expect.stringContaining("add(a text, b text)")])
    expect(result.down).toEqual(result.before)
  })

  // node-pg-migrate rolls back createFunction with replace: true by dropping the function: https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/createFunction.ts#L92
  it("replaceFunction replaces the definition of a function keeping its grants, and its rollback restores the definition keeping them", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        replaceFunction(
          add,
          defineFunction(
            "add",
            addParameters,
            "RETURNS integer LANGUAGE sql IMMUTABLE RETURN b + a",
          ),
        ),
        `CREATE FUNCTION add(a integer, b integer) ${addDefinition}; REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC`,
      ),
    )

    expect(result.up).toEqual([expect.stringMatching(/RETURN \(b \+ a\).* GRANT \{/s)])
    expect(result.down).toEqual(result.before)
  })

  it("replaceFunction fails for a function missing from the target schema rather than creating it", async () => {
    await testTransaction(async () => {
      const step = replaceFunction(add, add)
      const otherOverload = `CREATE FUNCTION add(a text, b text) RETURNS text LANGUAGE sql RETURN a || b`

      await expect(applyStep(database, step, otherOverload)).rejects.toMatchObject({
        code: "42883",
      })
    })
  })

  it("replaceFunction fails for a function missing from the target schema that a later schema of the search path has", async () => {
    const laterSchema = "migrations_helpers_later"
    await testTransaction(async () => {
      const step = replaceFunction(add, add)
      await database.script(
        `CREATE SCHEMA ${helperSchema}; CREATE SCHEMA ${laterSchema}; CREATE FUNCTION ${laterSchema}.add(a integer, b integer) ${addDefinition}`,
      )

      const replacing = database.transaction(() => runChange(database, step.up), {
        searchPath: createMigrationSearchPath(helperSchema, [laterSchema]),
      })

      await expect(replacing).rejects.toMatchObject({ code: "42883" })
    })
  })

  it("replaceFunction fails rollback for a function missing from the target schema rather than creating it", async () => {
    await testTransaction(async () => {
      const step = replaceFunction(add, add)

      await expect(applyStep(database, invertStep(step))).rejects.toMatchObject({
        code: "42883",
      })
    })
  })

  it("recreateFunction keeps a grant, a grant option, and a revoke from PUBLIC across a change of parameters, and its rollback restores them", async () => {
    const { owner, result } = await testTransaction(async () => {
      const { rows } = await database.execute({ text: "SELECT current_user", parameters: [] })
      return {
        owner: rows[0]![0] as string,
        result: await applyStep(
          database,
          combineSteps(...recreateFunction(add, addOfThree)),
          `CREATE ROLE ${readerRole}; CREATE ROLE ${granterRole}; ${createAdd};
          REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC;
          GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${readerRole};
          GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${granterRole} WITH GRANT OPTION`,
        ),
      }
    })
    // The description sorts the items of an ACL by their bytes, so the item of the owner takes the place of its name among the roles.
    const acl = [`${owner}=X/${owner}`, `${granterRole}=X*/${owner}`, `${readerRole}=X/${owner}`]
      .sort()
      .join(",")

    expect(result.up).toEqual([
      expect.stringContaining("add(a integer, b integer, c integer DEFAULT 0)"),
    ])
    expect(result.up[0]).toEndWith(` GRANT {${acl}}`)
    expect(result.down).toEqual(result.before)
  })

  // A drop and a create give the function the default privileges of its owner: EXECUTE of PUBLIC, which the application had revoked.
  it("dropFunction and createFunction lose the privileges that recreateFunction keeps", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        combineSteps(dropFunction(add), createFunction(addOfThree)),
        `${createAdd}; REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC`,
      ),
    )

    expect(result.before).toEqual([expect.stringContaining(" GRANT {")])
    expect(result.up).toEqual([expect.not.stringContaining(" GRANT {")])
  })

  it("recreateFunction leaves a function of default privileges without an ACL", async () => {
    const acl = await testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script(createAdd)
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
        const { rows } = await database.execute({
          text: "SELECT proacl FROM pg_catalog.pg_proc WHERE oid = 'add(integer, integer, integer)'::regprocedure",
          parameters: [],
        })
        return rows[0]![0]
      }),
    )

    expect(acl).toBeNull()
  })

  it("recreateFunction keeps the privileges of a function whose owner has got other default privileges since", async () => {
    const result = await testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script(
          `CREATE ROLE ${readerRole}; ${createAdd}; ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`,
        )
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
        await database.script("CREATE FUNCTION created_now() RETURNS integer LANGUAGE sql RETURN 1")
        const { rows } = await database.execute({
          text: `SELECT
            has_function_privilege('${readerRole}', 'add(integer, integer, integer)', 'EXECUTE'),
            has_function_privilege('${readerRole}', 'created_now()', 'EXECUTE')`,
          parameters: [],
        })
        return rows[0]
      }),
    )

    expect(result).toEqual(["t", "f"])
  })

  it("recreateFunction keeps the owner of a function with the privileges that the owner granted, and its rollback restores them", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        combineSteps(...recreateFunction(add, addOfThree)),
        `CREATE ROLE ${readerRole}; CREATE ROLE ${ownerRole}; ${createAdd};
        ALTER FUNCTION add(integer, integer) OWNER TO ${ownerRole};
        REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${readerRole}`,
      ),
    )

    expect(result.up).toEqual([
      expect.stringContaining(
        ` OWNER ${ownerRole} GRANT {${ownerRole}=X/${ownerRole},${readerRole}=X/${ownerRole}}`,
      ),
    ])
    expect(result.down).toEqual(result.before)
  })

  it("recreateFunction gives the function back to its owner as a role that can set that owner, and replaces the default privileges of the role with those of the function", async () => {
    const result = await testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script(
          `CREATE ROLE ${readerRole}; CREATE ROLE ${ownerRole}; CREATE ROLE ${migratorRole};
          GRANT ${ownerRole} TO ${migratorRole};
          GRANT USAGE, CREATE ON SCHEMA ${helperSchema} TO ${ownerRole}, ${migratorRole};
          ${createAdd};
          ALTER FUNCTION add(integer, integer) OWNER TO ${ownerRole};
          REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC;
          ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} GRANT EXECUTE ON FUNCTIONS TO ${readerRole};
          SET LOCAL ROLE ${migratorRole}`,
        )
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
        await database.script("RESET ROLE")
        const { rows } = await database.execute({
          text: `SELECT pg_get_userbyid(proowner), proacl::text FROM pg_catalog.pg_proc WHERE oid = '${addOfThreeSignature}'::regprocedure`,
          parameters: [],
        })
        return rows[0]
      }),
    )

    expect(result).toEqual([ownerRole, `{${ownerRole}=X/${ownerRole}}`])
  })

  it("recreateFunction fails rather than leave other privileges as a role that can set the owner of the function but does not inherit its privileges", async () => {
    await testTransaction(async () => {
      const recreating = inHelperSchema(database, async () => {
        await database.script(
          `CREATE ROLE ${ownerRole}; CREATE ROLE ${migratorRole};
          GRANT ${ownerRole} TO ${migratorRole} WITH INHERIT FALSE, SET TRUE;
          ALTER SCHEMA ${helperSchema} OWNER TO ${migratorRole};
          GRANT USAGE, CREATE ON SCHEMA ${helperSchema} TO ${ownerRole};
          ${createAdd};
          ALTER FUNCTION add(integer, integer) OWNER TO ${ownerRole};
          REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC;
          SET LOCAL ROLE ${migratorRole}`,
        )
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
      })

      // The role has EXECUTE through PUBLIC without its grant option, so its REVOKE only warns and changes nothing, and the step checks the privileges that it restored.
      await expect(recreating).rejects.toMatchObject({
        code: "P0001",
        message: expect.stringContaining(
          "Cannot restore the privileges of function add: the role of the migration could not revoke and grant them as the owner of the function",
        ),
      })
    })
  })

  it("recreateFunction fails as a role that cannot set the owner of the function", async () => {
    await testTransaction(async () => {
      const recreating = inHelperSchema(database, async () => {
        await database.script(
          `CREATE ROLE ${ownerRole}; CREATE ROLE ${migratorRole};
          ALTER SCHEMA ${helperSchema} OWNER TO ${migratorRole};
          ${createAdd};
          ALTER FUNCTION add(integer, integer) OWNER TO ${ownerRole};
          SET LOCAL ROLE ${migratorRole}`,
        )
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
      })

      // The role drops and creates the function as the owner of its schema, and fails only to change the owner.
      await expect(recreating).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining(`SET ROLE "${ownerRole}"`),
      })
    })
  })

  it("recreateFunction gives a privilege that a role granted with its grant option as one that the owner granted", async () => {
    const result = await testTransaction(() =>
      inHelperSchema(database, async () => {
        await database.script(
          `CREATE ROLE ${readerRole}; CREATE ROLE ${granterRole};
          GRANT USAGE ON SCHEMA ${helperSchema} TO ${granterRole};
          ${createAdd};
          GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${granterRole} WITH GRANT OPTION;
          SET LOCAL ROLE ${granterRole};
          GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${readerRole};
          RESET ROLE`,
        )
        await runChange(database, combineSteps(...recreateFunction(add, addOfThree)).up)
        const { rows } = await database.execute({
          text: `SELECT pg_get_userbyid(acl.grantee), acl.is_grantable, acl.grantor = proc.proowner
            FROM pg_catalog.pg_proc AS proc, aclexplode(proc.proacl) AS acl
            WHERE proc.oid = '${addOfThreeSignature}'::regprocedure AND acl.grantee NOT IN (0, proc.proowner)
            ORDER BY 1`,
          parameters: [],
        })
        return rows
      }),
    )

    expect(result).toEqual([
      [granterRole, "t", "t"],
      [readerRole, "f", "t"],
    ])
  })

  it("recreateFunction gives the privileges of a role that a step between its steps renames to that role, not to another role that takes its name", async () => {
    const result = await testTransaction(() =>
      inHelperSchema(database, async () => {
        const [drop, create] = recreateFunction(add, addOfThree)
        await database.script(
          `CREATE ROLE ${readerRole}; ${createAdd};
          REVOKE EXECUTE ON FUNCTION add(integer, integer) FROM PUBLIC;
          GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${readerRole}`,
        )
        await runChange(database, drop.up)
        await database.script(
          `ALTER ROLE ${readerRole} RENAME TO ${renamedRole}; CREATE ROLE ${readerRole}`,
        )
        await runChange(database, create.up)
        const { rows } = await database.execute({
          text: `SELECT
            has_function_privilege('${renamedRole}', '${addOfThreeSignature}', 'EXECUTE'),
            has_function_privilege('${readerRole}', '${addOfThreeSignature}', 'EXECUTE')`,
          parameters: [],
        })
        return rows[0]
      }),
    )

    expect(result).toEqual(["t", "f"])
  })

  it("recreateFunction fails to create the function when a role that had privileges on it no longer exists", async () => {
    await testTransaction(async () => {
      const recreating = inHelperSchema(database, async () => {
        const [drop, create] = recreateFunction(add, addOfThree)
        await database.script(
          `CREATE ROLE ${readerRole}; ${createAdd}; GRANT EXECUTE ON FUNCTION add(integer, integer) TO ${readerRole}`,
        )
        await runChange(database, drop.up)
        await database.script(`DROP ROLE ${readerRole}`)
        await runChange(database, create.up)
      })

      await expect(recreating).rejects.toMatchObject({
        code: "P0001",
        message: expect.stringMatching(
          /^Cannot restore the privileges of function add: the role of OID \d+ that had them no longer exists/,
        ),
      })
    })
  })

  it("recreateFunction fails to drop a function missing from the target schema", async () => {
    await testTransaction(async () => {
      const [drop] = recreateFunction(add, addOfThree)
      const otherOverload = `CREATE FUNCTION add(a text, b text) RETURNS text LANGUAGE sql RETURN a || b`

      await expect(applyStep(database, drop, otherOverload)).rejects.toMatchObject({
        code: "42883",
      })
    })
  })

  it("recreateFunction fails to drop a function missing from the target schema that a later schema of the search path has, keeping that function", async () => {
    const laterSchema = "migrations_helpers_later"
    await testTransaction(async () => {
      const [drop] = recreateFunction(add, addOfThree)
      await database.script(
        `CREATE SCHEMA ${helperSchema}; CREATE SCHEMA ${laterSchema}; CREATE FUNCTION ${laterSchema}.add(a integer, b integer) ${addDefinition}`,
      )

      const dropping = database.transaction(() => runChange(database, drop.up), {
        searchPath: createMigrationSearchPath(helperSchema, [laterSchema]),
      })

      await expect(dropping).rejects.toMatchObject({ code: "42883" })
      const { rows } = await database.execute({
        text: `SELECT to_regprocedure('${laterSchema}.add(integer, integer)') IS NOT NULL`,
        parameters: [],
      })
      expect(rows).toEqual([["t"]])
    })
  })

  it("recreateFunction fails to create the function when its step that drops the function did not run in the transaction", async () => {
    await testTransaction(async () => {
      const [, create] = recreateFunction(add, addOfThree)

      await expect(applyStep(database, create)).rejects.toMatchObject({
        code: "P0001",
        message: expect.stringContaining(
          "Cannot restore the owner and the privileges of function add: the step of recreateFunction that drops the function it replaces did not run in this transaction",
        ),
      })
    })
  })

  it("verifyMigrations accepts a migration that recreates functions that depend on each other around a change of the table of their bodies, keeping the privileges of each", async () => {
    const firstJob = defineFunction(
      "first_job",
      {},
      "RETURNS integer LANGUAGE sql BEGIN ATOMIC SELECT min(id) FROM job; END",
    )
    const nextJob = defineFunction(
      "next_job",
      {},
      "RETURNS integer LANGUAGE sql BEGIN ATOMIC SELECT first_job() + 1; END",
    )
    // Its body depends on the column that the migration adds.
    const firstJobOfPriority = defineFunction(
      "first_job",
      { priority: { type: "integer", default: "0" } },
      "RETURNS integer LANGUAGE sql BEGIN ATOMIC SELECT min(id) FROM job WHERE job.priority >= first_job.priority; END",
    )
    const nextJobOfPriority = defineFunction(
      "next_job",
      { priority: { type: "integer", default: "0" } },
      "RETURNS integer LANGUAGE sql BEGIN ATOMIC SELECT first_job(next_job.priority) + 1; END",
    )
    const [dropFirstJob, createFirstJob] = recreateFunction(firstJob, firstJobOfPriority)
    const [dropNextJob, createNextJob] = recreateFunction(nextJob, nextJobOfPriority)
    const privileges: string[] = []
    const history = defineMigrations({
      "0001_create_jobs": [
        { up: "CREATE TABLE job (id integer)", down: "DROP TABLE job" },
        createFunction(firstJob),
        createFunction(nextJob),
        {
          up: `REVOKE EXECUTE ON FUNCTION first_job() FROM PUBLIC; GRANT EXECUTE ON FUNCTION next_job() TO ${readerRole} WITH GRANT OPTION`,
        },
      ],
      "0002_priority": [
        dropNextJob,
        dropFirstJob,
        addColumn("job", "priority", "integer NOT NULL DEFAULT 0"),
        createFirstJob,
        createNextJob,
        {
          up: async migrationDatabase => {
            const { rows } = await migrationDatabase.execute({
              text: `SELECT
                has_function_privilege('${readerRole}', 'first_job(integer)', 'EXECUTE'),
                has_function_privilege('${readerRole}', 'next_job(integer)', 'EXECUTE WITH GRANT OPTION')`,
              parameters: [],
            })
            privileges.push(rows[0]!.join())
          },
        },
      ],
    })

    await testTransaction(async () => {
      await database.script(`CREATE ROLE ${readerRole}`)
      await verifyMigrations(database, history)
    })

    // The migration applies twice: before its rollback and after it.
    expect(privileges).toEqual(["f,t", "f,t"])
  })

  it("verifyMigrations accepts a history that creates, replaces, and drops a function", async () => {
    const created = defineFunction(
      "add",
      {
        a: "integer",
        b: { mode: "inout", type: "integer", default: "0" },
      },
      "LANGUAGE sql RETURN a + b",
    )
    const replaced = defineFunction("add", created.parameters, "LANGUAGE sql RETURN b + a")
    const history = defineMigrations({
      "0001_create_add": createFunction(created),
      "0002_replace_add": replaceFunction(created, replaced),
      "0003_drop_add": dropFunction(replaced),
    })

    await testTransaction(() => verifyMigrations(database, history))
  })
})
