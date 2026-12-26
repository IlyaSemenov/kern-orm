// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"

/** Options of the checks of modules of the clients, whose own declarations have errors. */
const clientOptions = {
  compilerOptions: { types: ["bun"] },
  ignoreDependencyErrors: ["@types/bun", "bun-types", "@types/node", "postgres"],
}

let consumer: Consumer

beforeAll(async () => {
  // The entry points that need `pg` or the types of Bun are only for the consumers that install them.
  consumer = await createConsumer({
    package: join(import.meta.dirname, "../.."),
    fixtures: join(import.meta.dirname, "fixtures"),
    dependencies: ["postgres"],
  })
}, 60_000)

afterAll(() => consumer?.dispose())

describe("types", () => {
  test.each(["typescript", "typescript-6"])(
    "emits and checks declarations with %s, without the types of Node.js, Bun, and pg",
    compiler => consumer.checkDeclarations({ compiler, ignoreDependencyErrors: ["postgres"] }),
    60_000,
  )

  test("names the inferred types of a module through the entry points that it imports", async () => {
    // A module of another entry point in the program would name the types that an entry point fails to export or to load from the internal one.
    const files = [
      "types-helper.ts",
      "builder-helper.ts",
      "builder-types-helper.ts",
      "testing-helper.ts",
      "postgres-js-helper.ts",
    ]
    await Promise.all(
      files.map(file =>
        consumer.checkDeclarations({ include: [file], ignoreDependencyErrors: ["postgres"] }),
      ),
    )
  }, 60_000)

  test("names the types of the drivers of node-postgres and Bun SQL through the entry point that a module imports", async () => {
    await using consumer = await createConsumer({
      package: join(import.meta.dirname, "../.."),
      fixtures: join(import.meta.dirname, "fixtures/drivers"),
      dependencies: ["postgres", "pg", "@types/pg", "@types/bun"],
    })
    await Promise.all(
      ["node-postgres-helper.ts", "bun-sql-helper.ts"].map(file =>
        consumer.checkDeclarations({ ...clientOptions, include: [file] }),
      ),
    )
  }, 60_000)

  test(
    "checks a query builder and the built-in types with the lib of ES2022, which lacks the types of using and AbortSignal",
    () =>
      consumer.checkTypes({
        include: ["builder-helper.ts", "types-helper.ts", "builder-types-helper.ts"],
        compilerOptions: { target: "es2022", lib: ["es2022"] },
      }),
    60_000,
  )
})

describe("runtimes", () => {
  test.each(["node", "bun"])("uses the entry points without pg on %s", async runtime => {
    const { stdout } = await consumer.run(runtime, ["db.ts"])

    expect(JSON.parse(stdout)).toEqual({
      forms: [{ id: 1, tags: ["draft", "poll"] }],
      formCount: 1,
      texts: ['"app.v2"."my ""form"""', `COMMENT ON TABLE "form" IS 'it''s ready'`],
      statements: [
        { connection: 1, text: "BEGIN", parameters: [] },
        {
          connection: 1,
          text: 'SELECT id, tags FROM form WHERE "form"."name" = $1 AND tags @> ($2::text[])',
          parameters: ["Survey", '{"poll"}'],
        },
        { connection: 1, text: "COMMIT", parameters: [] },
        { connection: 1, text: "release", parameters: [] },
        {
          connection: "pool",
          text: 'SELECT count(*) FROM form WHERE "form"."name" = $1',
          parameters: ["Survey"],
        },
      ],
    })
  })

  test("runs a third-party query builder, which compiles fragments of kern-db with its own parameters", async () => {
    const { stdout } = await consumer.run("node", ["builder.ts"])

    expect(JSON.parse(stdout)).toEqual({
      statement: {
        text: 'SELECT "id", "name" FROM "form" WHERE "id" = $1::integer AND (name = $2 OR tags @> ($3::text[]))',
        parameters: ["7", "Survey", '{"poll"}'],
      },
      records: [{ id: 7, name: "Survey" }],
    })
  })
})
