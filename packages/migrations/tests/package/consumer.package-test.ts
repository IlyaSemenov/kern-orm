// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"

/** Options of the checks, whose fixtures use the types of Node.js as scripts do. */
const checkOptions = { compilerOptions: { types: ["node"] } }

let consumer: Consumer

beforeAll(async () => {
  consumer = await createConsumer({
    package: join(import.meta.dirname, "../.."),
    fixtures: join(import.meta.dirname, "fixtures"),
    dependencies: ["kern-orm", "postgres", "@types/node"],
  })
}, 60_000)

afterAll(() => consumer?.dispose())

describe("types", () => {
  test("emits and checks declarations", () => consumer.checkDeclarations(checkOptions), 60_000)

  test("names the inferred types of a module through the entry point that it imports", async () => {
    // A module of another entry point in the program would name the types that an entry point fails to export or to load from the root.
    await Promise.all(
      ["cli-helper.ts", "testing-helper.ts"].map(file =>
        consumer.checkDeclarations({ ...checkOptions, include: [file] }),
      ),
    )
  }, 60_000)

  test(
    "checks the types with the oldest supported TypeScript",
    () => consumer.checkTypes({ ...checkOptions, compiler: "typescript-6" }),
    60_000,
  )
})

describe("runtimes", () => {
  test.each(["node", "bun"])("loads a history without a database on %s", async runtime => {
    const { stdout } = await consumer.run(runtime, ["migrations.ts"])

    expect(JSON.parse(stdout)).toEqual({
      keys: ["0001_create_form", "0002_drop_form"],
      steps: [{ up: "CREATE TABLE form (id integer)", down: "DROP TABLE form" }],
      addName:
        'ALTER TABLE "form" ADD COLUMN "name" text NOT NULL DEFAULT \'Acme\'\n;\nALTER TABLE "form" ALTER COLUMN "name" DROP DEFAULT',
      loadError: {
        name: "MigrationError",
        key: "0002_drop_form",
        message:
          "Migration 0002_drop_form must export a step or a non-empty array of steps as its default export",
      },
    })
  })

  test("loads the list of migrations that the new command writes", async () => {
    const run = (...args: string[]) => consumer.run("node", ["cli.ts", ...args], { reject: false })

    expect(await run("new", "create_form")).toMatchObject({
      exitCode: 0,
      stdout: `Created cli-migrations/0001_create_form.ts\nWrote cli-migrations/index.ts\n${JSON.stringify({ keys: [], loadErrors: [] })}\n`,
    })
    // The next run loads the list with the created migration, whose template fails until its blank names are filled in.
    expect(await run("unknown")).toMatchObject({
      exitCode: 1,
      stdout: `${JSON.stringify({
        keys: ["0001_create_form"],
        loadErrors: [
          "Cannot load migration 0001_create_form: identifier() takes names as non-empty strings",
        ],
      })}\n`,
      stderr: "Unknown command unknown\nRun with --help to list the commands.\n",
    })
  })

  describe.skipIf(!process.env.DATABASE_URL)("in PostgreSQL", () => {
    test("verifies a history with the migration tests of its directory", async () => {
      const { stdout } = await consumer.run("node", ["testing.ts"])

      expect(JSON.parse(stdout)).toEqual(["assertUp", "assertDown"])
    })

    test("migrates the Db of kern-orm in one transaction with its queries", async () => {
      const { stdout } = await consumer.run("node", ["migration-transaction.ts"])

      expect(JSON.parse(stdout)).toEqual({
        applied: ["0001_create_form"],
        names: ["Survey"],
        schemaExists: false,
      })
    })
  })
})
