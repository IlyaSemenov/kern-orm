import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { describePostgres } from "../../testing/postgres"
import { defineMigrations } from "../history"
import { runChange } from "../migration"
import { createMigrationSearchPath } from "../target"
import { verifyMigrations } from "../verification/verify"

import { createFunction, defineFunction, dropFunction, replaceFunction } from "./functions"
import { combineSteps, invertStep } from "./step"
import { applyStep, helperSchema } from "./testing"

const addDefinition = "RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b"

const addParameters = {
  a: "integer",
  b: "integer",
}

const add = defineFunction("add", addParameters, addDefinition)

const checkSum = `SELECT pg_catalog.format('%I.%I(%s)', pg_catalog.current_schema(), 'sum', 'integer, integer[]')::pg_catalog.regprocedure`

describe("defineFunction", () => {
  it("gives the name, the parameters, and the definition of a function", () => {
    expect(add).toEqual({ name: "add", parameters: addParameters, definition: addDefinition })
  })

  it("throws for an empty name", () => {
    expect(getThrownError(() => defineFunction("", addParameters, addDefinition))).toEqual(
      new Error("Cannot quote an empty name"),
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
        defineFunction("f", { a: { type: "integer", default: 0 as never } }, addDefinition),
      ),
    ).toEqual(new Error("Invalid parameter a of function f: default must be a string"))
    expect(getThrownError(() => defineFunction("f", { a: {} as never }, addDefinition))).toEqual(
      new Error("Invalid parameter a of function f: type must be a string"),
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

  it("createFunction and replaceFunction keep a line comment of a type or a default from commenting out the SQL after it", async () => {
    const convert = defineFunction(
      "convert",
      {
        rate: "numeric -- per unit",
        amount: { type: "numeric -- in cents", default: "0 -- none" },
      },
      "RETURNS numeric LANGUAGE sql RETURN amount * rate",
    )
    const result = await testTransaction(() =>
      applyStep(database, combineSteps(createFunction(convert), replaceFunction(convert, convert))),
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
