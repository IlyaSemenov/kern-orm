import { describe, test } from "bun:test"

import type { SqlFragment } from "kern-db"
import { literal, sql } from "kern-db"

import type { Migration, MigrationStep } from "../migration"
import { defineMigration } from "../migration"
import type { SqlInput } from "../sql"

import type { FunctionDefinition, FunctionParameter } from "./functions"
import { createFunction, defineFunction, recreateFunction, replaceFunction } from "./functions"

describe("defineFunction", () => {
  test("keeps the parameters by name, so that a later definition adds a parameter among them", () => {
    const enqueue = defineFunction(
      "enqueue",
      {
        task: "text",
        id: { mode: "out", type: "bigint" },
      },
      "LANGUAGE sql BEGIN ATOMIC SELECT 1; END",
    )
    const { id, ...inputs } = enqueue.parameters
    const withPriority = defineFunction(
      enqueue.name,
      {
        ...inputs,
        priority: { type: "integer", default: "null" },
        id,
      },
      enqueue.definition,
    )

    void (id satisfies { readonly mode: "out"; readonly type: "bigint" })
    void (withPriority.parameters.task satisfies "text")
    // @ts-expect-error The definition has no such parameter.
    void enqueue.parameters.priority
  })

  test("gives a definition that the helpers take, as an object of its properties is", () => {
    const add = defineFunction("add", { a: "integer" }, "LANGUAGE sql RETURN a")
    const written: FunctionDefinition = {
      name: "add",
      parameters: { a: "integer" },
      definition: "LANGUAGE sql RETURN a + 1",
    }

    void (createFunction(add) satisfies MigrationStep)
    void (replaceFunction(add, written) satisfies MigrationStep)
    void (written.parameters.a satisfies FunctionParameter | undefined)
  })

  test("takes SQL fragments for types, defaults, and the definition, and keeps them as strings", () => {
    const greet = defineFunction(
      "greet",
      {
        greeting: sql`text`,
        name: { type: sql`text`, default: literal("world") },
      },
      sql`RETURNS text LANGUAGE sql RETURN greeting || name`,
    )

    void (createFunction(greet) satisfies MigrationStep)
    void (greet.parameters.greeting satisfies string)
    void (greet.parameters.name satisfies { readonly type: string; readonly default: string })
  })

  test("keeps as strings the SQL of a parameter typed as a string or a fragment", () => {
    const parameter: { type: SqlInput; default?: SqlFragment } = { type: "text" }
    const echo = defineFunction(
      "echo",
      { value: parameter },
      "RETURNS text LANGUAGE sql RETURN value",
    )

    void (echo.parameters.value.type satisfies string)
    void (echo.parameters.value.default satisfies string | undefined)
  })

  test("rejects an invalid mode and an unknown property of a parameter", () => {
    // @ts-expect-error A mode is one of in, out, inout, and variadic.
    defineFunction("f", { a: { type: "integer", mode: "output" } }, "LANGUAGE sql RETURN 1")
    // @ts-expect-error A parameter has no such property, which would drop the default.
    defineFunction("f", { a: { type: "integer", defualt: "0" } }, "LANGUAGE sql RETURN a")
  })
})

describe("recreateFunction", () => {
  test("gives a pair of steps that a migration takes alone, spreads, or puts around other steps", () => {
    const add = defineFunction("add", { a: "integer" }, "LANGUAGE sql RETURN a")
    const addOfTwo = defineFunction(
      "add",
      { a: "integer", b: "integer" },
      "LANGUAGE sql RETURN a + b",
    )
    const [drop, create] = recreateFunction(add, addOfTwo)

    void (defineMigration([...recreateFunction(add, addOfTwo)]) satisfies Migration)
    void (defineMigration([
      drop,
      { up: "SELECT 1", irreversible: true },
      create,
    ]) satisfies Migration)
    // The pair alone is the steps of a migration.
    void (defineMigration(recreateFunction(add, addOfTwo)) satisfies Migration)
  })
})
