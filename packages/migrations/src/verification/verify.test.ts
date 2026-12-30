import { describe, expect, it } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"

import { getRejection } from "@kern-orm/test-harness/errors"
import type { Database, Driver } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import * as t from "kern-db/types"
import { bindSchema, defineSchema } from "kern-orm"
import postgres from "postgres"

import { describePostgres } from "../../testing/postgres"
import { createRejectingDriver } from "../../testing/rejecting-driver"
import { MigrationError } from "../error"
import { createExtension } from "../helpers/extensions"
import { createIndex, dropIndex } from "../helpers/indexes"
import { combineSteps } from "../helpers/step"
import { defineMigrations } from "../history"
import type { MigrationDatabase, MigrationStep } from "../migration"

import type { MigrationTest } from "./migration-test"
import { defineMigrationTest } from "./migration-test"
import { verifyMigrations } from "./verify"

const createForm = {
  up: "CREATE TABLE form (id integer PRIMARY KEY, name text)",
  down: "DROP TABLE form",
}

/** Reads the names of the forms of the schema of a migration, in order. */
const listFormNames = (database: MigrationDatabase) =>
  database.query`SELECT name FROM form ORDER BY id`.pluck(t.text.nullable())

/** Counts the temporary schemas of verifications. */
const countTemporarySchemas = (database: Database) =>
  database.query`SELECT count(*)::integer FROM pg_namespace WHERE nspname LIKE 'kern_verify_%'`.get(
    t.integer,
  )

it("rejects a value that is not a target, such as a client of PostgreSQL, with TypeError before checking or loading the history", async () => {
  // postgres.js connects only at the first query, which the verification never sends.
  const sql = postgres("postgres://localhost/none")
  let loaded = false
  const history = defineMigrations({
    "0001_create_form": () => {
      loaded = true
      return Promise.reject(new Error("The module failed to load"))
    },
  })
  const message =
    "The target of migrations must be a Db of kern-orm, or a Database or a driver of kern-db"

  await expect(
    verifyMigrations(sql as never, { "0001_create_form": createForm } as never),
  ).rejects.toEqual(new TypeError(message))
  await expect(verifyMigrations(sql as never, defineMigrations({}))).rejects.toEqual(
    new TypeError(message),
  )
  await expect(verifyMigrations(sql as never, history)).rejects.toEqual(new TypeError(message))
  expect(loaded).toBe(false)
})

it("rejects an object of migrations in place of a history with TypeError before any statement", async () => {
  await expect(
    verifyMigrations(createRejectingDriver(), { "0001_create_form": createForm } as never),
  ).rejects.toEqual(
    new TypeError("The history of migrations must be the result of defineMigrations(migrations)"),
  )
})

it("rejects an unknown option, such as a misspelled tests, with TypeError before any statement", async () => {
  const history = defineMigrations({ "0001_create_form": createForm })

  await expect(
    verifyMigrations(createRejectingDriver(), history, { test: {} } as object),
  ).rejects.toEqual(new TypeError('verifyMigrations has no option "test"'))
})

describePostgres("verifyMigrations", context => {
  const { database, driver, testTransaction, recordStatements, wrapTestWithCommits } = context

  it("applies, rolls back, and applies again each migration in a temporary schema in a nested transaction that rolls back", async () => {
    const calls: string[] = []
    const record = (call: string) => async (database: MigrationDatabase) => {
      const schemaName = await database.query`SELECT current_schema()::text`.get(t.text)
      calls.push(`${call} in ${schemaName.replace(/^kern_verify_[0-9a-f]{12}$/, "kern_verify_*")}`)
    }
    const history = defineMigrations({
      "0001_create_form": [createForm, { up: record("up 1"), down: record("down 1") }],
      "0002_add_form_slug": [
        { up: "ALTER TABLE form ADD COLUMN slug text", down: "ALTER TABLE form DROP COLUMN slug" },
        { up: record("up 2"), down: record("down 2") },
      ],
    })

    const result = await testTransaction(async () => {
      const searchPath = await database.query`SELECT current_setting('search_path')`.get(t.text)
      await verifyMigrations(database, history)
      return {
        searchPathKept:
          searchPath === (await database.query`SELECT current_setting('search_path')`.get(t.text)),
        schemas: await countTemporarySchemas(database),
      }
    })

    expect(calls).toEqual([
      "up 1 in kern_verify_*",
      "down 1 in kern_verify_*",
      "up 1 in kern_verify_*",
      "up 2 in kern_verify_*",
      "down 2 in kern_verify_*",
      "up 2 in kern_verify_*",
    ])
    expect(result).toEqual({ searchPathKept: true, schemas: 0 })
  })

  it("runs the migrations with the search path of the temporary schema, the schemas of the history, and pg_temp, and ignores the schema of a Db", async () => {
    let searchPath: string | undefined
    const history = defineMigrations(
      {
        "0001_read_search_path": {
          up: async database => {
            searchPath = await database.query`SELECT current_setting('search_path')`.get(t.text)
          },
          down: null,
        },
      },
      { searchPath: ["extensions"] },
    )
    const db = bindSchema(defineSchema({}), database, { schemaName: "migrations_tenant" })

    await testTransaction(() => verifyMigrations(db, history))

    expect(searchPath).toMatch(/^"kern_verify_[0-9a-f]{12}", "extensions", "pg_temp"$/)
  })

  it("verifies on the database that the function of a Db bound to one returns at the call, such as of dependency injection", async () => {
    const context = new AsyncLocalStorage<Database>()
    const db = bindSchema(defineSchema({}), () => context.getStore()!)
    const forms: (string | null)[][] = []
    const history = defineMigrations({
      "0001_create_form": [
        createForm,
        {
          up: async database => {
            forms.push(await listFormNames(database))
          },
          down: null,
        },
      ],
    })

    await context.run(database, () => testTransaction(() => verifyMigrations(db, history)))

    expect(forms).toEqual([[], []])
  })

  it("verifies on a Driver in a transaction of its own that rolls back, also when it fails, and leaves the driver open", async () => {
    const applied: string[] = []
    const passing = defineMigrations({
      "0001_create_form": [
        createForm,
        {
          up: async () => {
            applied.push("0001_create_form")
          },
          down: null,
        },
      ],
    })
    const failing = defineMigrations({
      "0001_create_form": createForm,
      "0002_fail": { up: "SELECT 1", down: "DROP TABLE missing_form" },
    })

    await verifyMigrations(driver, passing)
    const error = await verifyMigrations(driver, failing).catch((error: unknown) => error)

    expect(applied).toEqual(["0001_create_form", "0001_create_form"])
    expect(error).toMatchObject({ key: "0002_fail", direction: "down" })
    expect(await testTransaction(async () => await countTemporarySchemas(database))).toBe(0)
  })

  it("verifies a step with outsideTransaction by its up and down", async () => {
    const history = defineMigrations({
      "0001_create_form": createForm,
      "0002_index_form": {
        up: "CREATE INDEX form_name_idx ON form (name)",
        down: "DROP INDEX form_name_idx",
        outsideTransaction: {
          up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
          down: "DROP INDEX CONCURRENTLY form_name_idx",
        },
      },
    })

    const statements = await testTransaction(() =>
      recordStatements(() => verifyMigrations(database, history)),
    )

    expect(statements).toEqual(
      expect.arrayContaining([
        "CREATE INDEX form_name_idx ON form (name)",
        "DROP INDEX form_name_idx",
      ]),
    )
    expect(statements.filter(text => text.includes("CONCURRENTLY"))).toEqual([])
  })

  it("rejects a rollback that leaves the structure of the schema different from before the migration", async () => {
    const history = defineMigrations({
      "0001_create_form": createForm,
      "0002_require_form_name": [
        { up: "ALTER TABLE form ALTER COLUMN name SET NOT NULL", down: null },
        { up: "CREATE INDEX form_name_idx ON form (name)", down: "SELECT 1" },
      ],
    })

    const error = await testTransaction(() => verifyMigrations(database, history)).catch(
      (error: unknown) => error,
    )

    expect((error as Error).message.split("\n")).toEqual([
      "Rolling back migration 0002_require_form_name does not restore the structure of the schema (- before the migration, + after its rollback):",
      "  - column form.name text",
      "  + column form.name text NOT NULL",
      expect.stringMatching(
        /^ {2}\+ index CREATE INDEX form_name_idx ON kern_verify_\w+\.form USING btree \(name\)$/,
      ),
    ])
  })

  it("compares the owners of objects with the role that runs the verification, whatever role a migration sets", async () => {
    const history = defineMigrations({
      "0001_create_form": createForm,
      "0002_give_form": {
        up: "ALTER TABLE form OWNER TO pg_database_owner; SET LOCAL ROLE pg_database_owner",
        down: null,
      },
    })

    const error = await testTransaction(() => verifyMigrations(database, history)).catch(
      (error: unknown) => error,
    )

    expect((error as Error).message.split("\n")).toEqual([
      "Rolling back migration 0002_give_form does not restore the structure of the schema (- before the migration, + after its rollback):",
      "  - table form",
      "  + table form OWNER pg_database_owner",
    ])
  })

  it("accepts a rollback that restores the structure even when a migration changes how PostgreSQL prints definitions", async () => {
    const history = defineMigrations({
      "0001_create_form": {
        up: "CREATE TABLE form (id integer, opens_at timestamptz DEFAULT '2026-01-01 00:00+00')",
        down: "DROP TABLE form",
      },
      "0002_set_time_zone": { up: "SET LOCAL TimeZone = 'Asia/Tokyo'", down: null },
    })

    await testTransaction(() => verifyMigrations(database, history))
  })

  it("indents the continuation lines of a definition in the lines that differ", async () => {
    const history = defineMigrations({
      "0001_create_function": {
        up: "CREATE FUNCTION form_count() RETURNS bigint LANGUAGE sql AS 'SELECT 1'",
        down: null,
      },
    })

    const error = await testTransaction(() => verifyMigrations(database, history)).catch(
      (error: unknown) => error,
    )

    expect((error as Error).message.split("\n")).toEqual([
      "Rolling back migration 0001_create_function does not restore the structure of the schema (- before the migration, + after its rollback):",
      expect.stringMatching(
        /^ {2}\+ function CREATE OR REPLACE FUNCTION kern_verify_\w+\.form_count\(\)$/,
      ),
      "     RETURNS bigint",
      "     LANGUAGE sql",
      "    AS $function$SELECT 1$function$",
    ])
  })

  it("accepts a rollback that keeps the objects of the extensions that the migration creates", async () => {
    const history = defineMigrations({
      "0001_create_user": [
        createExtension("citext"),
        { up: "CREATE TABLE app_user (email citext)", down: "DROP TABLE app_user" },
      ],
    })

    await testTransaction(() => verifyMigrations(database, history))
  })

  it("rejects a migration that fails to apply again after its rollback, such as one that inserts a row again", async () => {
    const history = defineMigrations({
      "0001_create_form": createForm,
      "0002_insert_form": { up: "INSERT INTO form (id) VALUES (1)", down: null },
    })

    const error = await testTransaction(() => verifyMigrations(database, history)).catch(
      (error: unknown) => error,
    )

    expect(error).toMatchObject({
      message:
        'Migration 0002_insert_form fails to apply again after its rollback: Migration 0002_insert_form failed in up of step 1: duplicate key value violates unique constraint "form_pkey"',
      cause: { name: "MigrationError", key: "0002_insert_form", step: 1, direction: "up" },
    })
  })

  it.each([
    ["up", { up: "SELECT * FROM missing_form", down: "SELECT 1" }],
    ["down", { up: "SELECT 1", down: "DROP TABLE missing_form" }],
  ] as const)("rejects with the MigrationError of %s that fails", async (direction, step) => {
    const history = defineMigrations({ "0001_create_form": createForm, "0002_fail": step })

    const error = await testTransaction(() => verifyMigrations(database, history)).catch(
      (error: unknown) => error,
    )

    expect(error).toBeInstanceOf(MigrationError)
    expect(error).toMatchObject({ key: "0002_fail", step: 1, direction })
  })

  describe("baseline", () => {
    const addFormSlug = {
      up: "ALTER TABLE form ADD COLUMN slug text",
      down: "ALTER TABLE form DROP COLUMN slug",
    }
    const replaces = ["0001_create_form", "0002_add_form_slug"]

    it("verifies the baseline on the empty schema and then the migrations after the replaced ones, skipping the replaced ones that the history keeps and their migration tests", async () => {
      const calls: string[] = []
      const record = (call: string) => async () => {
        calls.push(call)
      }
      const history = defineMigrations(
        {
          // It starts from the schema that the migrations before it built, which the history lacks.
          "0002_add_form_slug": [addFormSlug, { up: record("up 2"), down: record("down 2") }],
          "0003_add_form_title": [
            {
              up: "ALTER TABLE form ADD COLUMN title text",
              down: "ALTER TABLE form DROP COLUMN title",
            },
            { up: record("up 3"), down: record("down 3") },
          ],
        },
        {
          baseline: {
            migration: [
              createForm,
              addFormSlug,
              { up: record("up baseline"), down: record("down baseline") },
            ],
            replaces,
          },
        },
      )
      const tests = {
        // The verification loads and checks the file of a skipped migration as any other, and does not run its tests.
        "./0002_add_form_slug.migration-test.ts": async () => {
          calls.push("load test 2")
          return { default: defineMigrationTest("is skipped", { setup: record("test 2") }) }
        },
        "./0003_add_form_title.migration-test.ts": {
          default: defineMigrationTest("runs", { setup: record("test 3") }),
        },
      }

      await testTransaction(() => verifyMigrations(database, history, { tests }))

      expect(calls).toEqual([
        "load test 2",
        "up baseline",
        "down baseline",
        "up baseline",
        "up 3",
        "down 3",
        "test 3",
        "up 3",
        "down 3",
        "up 3",
        "up 3",
      ])
    })

    it("verifies a history of a baseline alone", async () => {
      const history = defineMigrations({}, { baseline: { migration: createForm, replaces } })

      await testTransaction(() => verifyMigrations(database, history))
    })

    it("rejects a baseline whose rollback leaves the structure different from the empty schema, naming the baseline", async () => {
      const history = defineMigrations(
        {},
        {
          baseline: {
            migration: [
              createForm,
              { up: "CREATE TABLE tag (id integer PRIMARY KEY)", down: null },
            ],
            replaces,
          },
        },
      )

      const error = await testTransaction(() => verifyMigrations(database, history)).catch(
        (error: unknown) => error,
      )

      expect((error as Error).message.split("\n")).toEqual([
        "Rolling back the baseline does not restore the structure of the schema (- before the migration, + after its rollback):",
        "  + table tag",
      ])
    })

    it("rejects a baseline that fails with a MigrationError without a key, and one that fails to apply again after its rollback", async () => {
      const failing = defineMigrations(
        {},
        { baseline: { migration: { up: "SELECT missing_function()", down: null }, replaces } },
      )
      const kept = defineMigrations(
        {},
        { baseline: { migration: { up: createForm.up, down: null }, replaces } },
      )

      const errors = await testTransaction(async () => [
        await verifyMigrations(database, failing).catch((error: unknown) => error),
        await verifyMigrations(database, kept).catch((error: unknown) => (error as Error).message),
      ])

      expect(errors[0]).toBeInstanceOf(MigrationError)
      expect(errors[0]).toMatchObject({ key: undefined, step: 1, direction: "up" })
      expect(errors[1]).toStartWith(
        "Rolling back the baseline does not restore the structure of the schema",
      )
    })
  })

  describe("with outsideTransaction", () => {
    /** Error that the driver of the tests rejects the drop of a schema with, for a test that sets it. */
    let dropError: Error | undefined

    const itWithCommits = wrapTestWithCommits(it, {
      connect: name => {
        const driver = postgresJsDriver(
          postgres(process.env.DATABASE_URL!, {
            database: name,
            // The schema drops on the connection that the session used.
            max: 1,
            // The second runs of changes with `IF [NOT] EXISTS` send notices.
            onnotice: () => {},
          }),
        )
        const executeScript = (executor: Pick<Driver, "executeScript">) => (text: string) =>
          dropError !== undefined && text.includes("DROP SCHEMA")
            ? Promise.reject(dropError)
            : executor.executeScript(text)
        return {
          ...driver,
          executeScript: executeScript(driver),
          async acquire() {
            const connection = await driver.acquire()
            return { ...connection, executeScript: executeScript(connection) }
          },
        }
      },
      prepare: async () => {},
    })

    const createFormIndex = "CREATE INDEX form_name_idx ON form (name)"
    const dropFormIndex = "DROP INDEX form_name_idx"

    /** Defines a history that creates table `form` and then its index, with `outsideTransaction` of the step of the index. */
    const defineIndexHistory = (outsideTransaction: MigrationStep["outsideTransaction"]) =>
      defineMigrations({
        "0001_create_form": createForm,
        "0002_index_form": { up: createFormIndex, down: dropFormIndex, outsideTransaction },
      })

    /** Creates a recorder of changes: `record` gives the change that runs a script, and `calls` tells for each run whether it was in a transaction or in the session outside one. */
    const createCallRecorder = () => {
      const calls: string[] = []
      const record = (sql: string) => async (migrationDatabase: MigrationDatabase) => {
        calls.push(`${database.isInTransactionBlock() ? "transaction" : "session"}: ${sql}`)
        await migrationDatabase.script(sql)
      }
      return { calls, record }
    }

    // rake-db-testing verifies migrations only in a transaction: https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69
    itWithCommits(
      "verifies up and down of every migration, then runs each change outside a transaction twice in a schema that it drops",
      async () => {
        const { calls, record } = createCallRecorder()
        const createConcurrently =
          "CREATE INDEX CONCURRENTLY IF NOT EXISTS form_name_idx ON form (name)"
        const dropConcurrently = "DROP INDEX CONCURRENTLY IF EXISTS form_name_idx"
        const rename = "ALTER INDEX form_name_idx RENAME TO form_name_key"
        const renameBack = "ALTER INDEX form_name_key RENAME TO form_name_idx"
        const history = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: record(createFormIndex),
            down: record(dropFormIndex),
            outsideTransaction: { up: record(createConcurrently), down: record(dropConcurrently) },
          },
          "0003_rename_form_index": { up: record(rename), down: record(renameBack) },
        })

        await verifyMigrations(database, history, { outsideTransaction: true })

        expect(calls).toEqual([
          `transaction: ${createFormIndex}`,
          `transaction: ${dropFormIndex}`,
          `transaction: ${createFormIndex}`,
          `transaction: ${rename}`,
          `transaction: ${renameBack}`,
          `transaction: ${rename}`,
          `session: ${createConcurrently}`,
          `session: ${createConcurrently}`,
          `session: ${dropConcurrently}`,
          `session: ${dropConcurrently}`,
          `session: ${createConcurrently}`,
          `session: ${createConcurrently}`,
        ])
        expect(await countTemporarySchemas(database)).toBe(0)
      },
    )

    itWithCommits(
      "runs outsideTransaction.up twice for an irreversible migration after verifying that later migrations can use its enum value",
      async () => {
        const { calls, record } = createCallRecorder()
        const history = defineMigrations({
          "0001_create_status": {
            up: "CREATE TYPE form_status AS ENUM ('draft')",
            down: "DROP TYPE form_status",
          },
          "0002_add_status": {
            up: record("ALTER TYPE form_status ADD VALUE 'archived'"),
            outsideTransaction: {
              up: record("ALTER TYPE form_status ADD VALUE IF NOT EXISTS 'archived'"),
            },
            irreversible: true,
          },
          "0003_create_form": {
            up: "CREATE TABLE form (status form_status DEFAULT 'archived')",
            down: "DROP TABLE form",
          },
        })

        await verifyMigrations(database, history, {
          outsideTransaction: true,
        })

        expect(calls).toEqual([
          "transaction: ALTER TYPE form_status ADD VALUE 'archived'",
          "session: ALTER TYPE form_status ADD VALUE IF NOT EXISTS 'archived'",
          "session: ALTER TYPE form_status ADD VALUE IF NOT EXISTS 'archived'",
        ])
      },
    )

    itWithCommits("accepts createIndex with concurrently", async () => {
      const history = defineMigrations({
        "0001_create_form": createForm,
        "0002_index_form": createIndex("form", ["name"], { concurrently: true }),
      })

      await verifyMigrations(database, history, { outsideTransaction: true })
    })

    itWithCommits(
      "accepts several steps with concurrently, also combined into one step to replace an index under its name",
      async () => {
        const history = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": [
            createIndex("form", ["name"], { concurrently: true }),
            createIndex("form", ["id", "name"], { concurrently: true }),
          ],
          "0003_replace_index": combineSteps(
            dropIndex("form", ["name"], { concurrently: true }),
            createIndex("form", ["lower(name)"], { name: "form_name_idx", concurrently: true }),
          ),
        })

        await verifyMigrations(database, history, { outsideTransaction: true })
      },
    )

    itWithCommits(
      "runs up or down in a transaction for a direction without a change outside one",
      async () => {
        const { calls, record } = createCallRecorder()
        const withUp = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: createFormIndex,
            down: record(dropFormIndex),
            outsideTransaction: {
              up: "CREATE INDEX CONCURRENTLY IF NOT EXISTS form_name_idx ON form (name)",
            },
          },
        })
        const withDown = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: record(createFormIndex),
            down: dropFormIndex,
            outsideTransaction: { down: "DROP INDEX CONCURRENTLY IF EXISTS form_name_idx" },
          },
        })

        await verifyMigrations(database, withUp, { outsideTransaction: true })
        await verifyMigrations(database, withDown, { outsideTransaction: true })

        // The verification that rolls back and the session each run `down` once and `up` twice.
        expect(calls).toEqual([
          `transaction: ${dropFormIndex}`,
          `transaction: ${dropFormIndex}`,
          `transaction: ${createFormIndex}`,
          `transaction: ${createFormIndex}`,
          `transaction: ${createFormIndex}`,
          `transaction: ${createFormIndex}`,
        ])
      },
    )

    itWithCommits(
      "runs the changes outside a transaction of all the steps in the order of their direction, and then all of them again",
      async () => {
        const { calls, record } = createCallRecorder()
        const history = defineMigrations({
          "0001_create_form": [
            { up: "SELECT 1", down: null },
            {
              up: createForm.up,
              down: createForm.down,
              outsideTransaction: { down: record("DROP TABLE IF EXISTS form") },
            },
            {
              up: createFormIndex,
              down: dropFormIndex,
              outsideTransaction: { down: record("DROP INDEX IF EXISTS form_name_idx") },
            },
          ],
        })

        await verifyMigrations(database, history, { outsideTransaction: true })

        expect(calls).toEqual([
          "session: DROP INDEX IF EXISTS form_name_idx",
          "session: DROP TABLE IF EXISTS form",
          "session: DROP INDEX IF EXISTS form_name_idx",
          "session: DROP TABLE IF EXISTS form",
        ])
      },
    )

    itWithCommits(
      "runs nothing in a session for an irreversible migration that has changes outside a transaction only for down",
      async () => {
        const { calls, record } = createCallRecorder()
        const history = defineMigrations({
          "0001_create_form": [
            {
              up: record(createForm.up),
              down: createForm.down,
              outsideTransaction: { down: record("DROP TABLE IF EXISTS form") },
            },
            { up: "SELECT 1", irreversible: true },
          ],
        })

        await verifyMigrations(database, history, { outsideTransaction: true })

        expect(calls).toEqual([`transaction: ${createForm.up}`])
      },
    )

    itWithCommits(
      "runs each sequence of migrations without outsideTransaction in one transaction, as migrate does",
      async () => {
        const transactions: { form: string[]; column: string[] } = { form: [], column: [] }
        const record =
          (name: "form" | "column", sql: string) =>
          async (migrationDatabase: MigrationDatabase) => {
            await migrationDatabase.script(sql)
            transactions[name].push(
              await migrationDatabase.query`SELECT pg_current_xact_id()::text`.get(t.text),
            )
          }
        const history = defineMigrations({
          "0001_create_form": { up: record("form", createForm.up), down: createForm.down },
          "0002_add_form_slug": {
            up: record("column", "ALTER TABLE form ADD COLUMN slug text"),
            down: "ALTER TABLE form DROP COLUMN slug",
          },
          "0003_index_form": createIndex("form", ["slug"], { concurrently: true }),
        })

        await verifyMigrations(database, history, { outsideTransaction: true })

        // The verification that rolls back applies each migration twice in its transaction, and the session once.
        expect(transactions.form).toHaveLength(3)
        expect(transactions.column).toEqual(transactions.form)
        expect(new Set(transactions.form).size).toBe(2)
      },
    )

    itWithCommits(
      "accepts the same structure from changes that set how PostgreSQL prints definitions",
      async () => {
        const up = "CREATE INDEX CONCURRENTLY IF NOT EXISTS form_name_idx ON form (name)"
        const history = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: `SET LOCAL quote_all_identifiers = on; ${createFormIndex}`,
            down: dropFormIndex,
            outsideTransaction: { up },
          },
        })

        await verifyMigrations(database, history, { outsideTransaction: true })
      },
    )

    itWithCommits(
      "rejects a change outside a transaction that gives another structure than up or down, and drops its schema",
      async () => {
        const otherUp = defineIndexHistory({
          up: "CREATE INDEX CONCURRENTLY IF NOT EXISTS form_name_idx ON form (name DESC)",
        })
        // `down` that only checks for the index leaves it.
        const otherDown = defineIndexHistory({ down: "SELECT 'form_name_idx'::regclass" })

        const upError = (await getRejection(
          verifyMigrations(database, otherUp, { outsideTransaction: true }),
        )) as Error
        const downError = (await getRejection(
          verifyMigrations(database, otherDown, { outsideTransaction: true }),
        )) as Error

        expect(upError.message).toStartWith(
          "Migration 0002_index_form gives another structure in outsideTransaction.up than in up (- up, + outsideTransaction.up):\n",
        )
        expect(upError.message).toContain("(name DESC)")
        expect(downError.message).toStartWith(
          "Migration 0002_index_form gives another structure in outsideTransaction.down than in down (- down, + outsideTransaction.down):\n",
        )
        expect(await countTemporarySchemas(database)).toBe(0)
      },
    )

    itWithCommits(
      "rejects a down that undoes up in one transaction but not outsideTransaction.up",
      async () => {
        const history = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: `${createFormIndex}; SET LOCAL app.indexed = 'yes'`,
            down: `DO $$ BEGIN IF current_setting('app.indexed', true) = 'yes' THEN ${dropFormIndex}; END IF; END $$`,
            outsideTransaction: {
              up: "CREATE INDEX CONCURRENTLY IF NOT EXISTS form_name_idx ON form (name)",
            },
          },
        })

        await expect(
          verifyMigrations(database, history, { outsideTransaction: true }),
        ).rejects.toThrow(
          "Migration 0002_index_form gives different structures in down in the session and in the verification transaction (- verification transaction, + session):\n",
        )
      },
    )

    itWithCommits(
      "rejects a change outside a transaction that cannot run again after it succeeds",
      async () => {
        const failing = defineIndexHistory({
          up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
        })
        // Without a name, each run builds one more index.
        const repeating = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: createFormIndex,
            down: dropFormIndex,
            outsideTransaction: { up: "CREATE INDEX CONCURRENTLY ON form (name)" },
          },
        })

        const error = (await getRejection(
          verifyMigrations(database, failing, { outsideTransaction: true }),
        )) as Error

        expect(error.message).toBe(
          'Migration 0002_index_form fails to run outsideTransaction.up again after it succeeds, which a failure to record the migration requires: Migration 0002_index_form failed in up of step 1 outside a transaction: relation "form_name_idx" already exists',
        )
        expect(error.cause).toBeInstanceOf(MigrationError)
        await expect(
          verifyMigrations(database, repeating, { outsideTransaction: true }),
        ).rejects.toThrow(
          "Migration 0002_index_form gives another structure when outsideTransaction.up runs again after it succeeds (- first run, + second run):\n",
        )
      },
    )

    describe("cleanup", () => {
      itWithCommits("drops its schema after a migration that sets another role", async () => {
        const history = defineMigrations({
          "0001_create_form": createForm,
          "0002_index_form": {
            up: createFormIndex,
            down: dropFormIndex,
            outsideTransaction: { up: "SET ROLE pg_monitor" },
          },
        })

        await expect(
          verifyMigrations(database, history, { outsideTransaction: true }),
        ).rejects.toThrow("gives another structure in outsideTransaction.up than in up")
        expect(await countTemporarySchemas(database)).toBe(0)
      })

      itWithCommits("drops its schema after a change that loses the connection", async () => {
        const history = defineIndexHistory({
          up: "SELECT pg_terminate_backend(pg_backend_pid())",
        })

        const error = await getRejection(
          verifyMigrations(database, history, { outsideTransaction: true }),
        )

        expect(error).toBeInstanceOf(MigrationError)
        expect(error).toMatchObject({ key: "0002_index_form", direction: "up" })
        expect(await countTemporarySchemas(database)).toBe(0)
      })

      itWithCommits(
        "keeps the error of a migration in a SuppressedError when dropping the schema fails too",
        async () => {
          const history = defineIndexHistory({ up: "SELECT 1 / 0" })
          dropError = new Error("Cannot drop the schema")

          try {
            const error = await getRejection(
              verifyMigrations(database, history, { outsideTransaction: true }),
            )

            expect(error).toBeInstanceOf(SuppressedError)
            expect((error as SuppressedError).error).toBe(dropError)
            expect((error as SuppressedError).suppressed).toBeInstanceOf(MigrationError)
          } finally {
            dropError = undefined
          }
        },
      )

      itWithCommits("drops nothing when its session cannot start", async () => {
        const history = defineIndexHistory({ up: createFormIndex })
        dropError = new Error("Cannot drop the schema")

        try {
          await expect(
            database.session(() =>
              verifyMigrations(database, history, { outsideTransaction: true }),
            ),
          ).rejects.toThrow("Cannot start a session")
        } finally {
          dropError = undefined
        }
      })
    })

    it("rejects inside a transaction before executing any statement", async () => {
      const history = defineIndexHistory({ up: createFormIndex })
      let statements: string[] = []

      await testTransaction(async () => {
        statements = await recordStatements(() =>
          expect(verifyMigrations(database, history, { outsideTransaction: true })).rejects.toEqual(
            new Error(
              "Cannot verify changes outside a transaction inside one; call verifyMigrations with outsideTransaction outside a transaction, such as in a test of wrapTestWithCommits",
            ),
          ),
        )
      })

      expect(statements).toEqual([])
    })
  })

  it("rejects a history without migrations", async () => {
    await expect(
      testTransaction(() => verifyMigrations(database, defineMigrations({}))),
    ).rejects.toThrow("Cannot verify a history without migrations")
  })

  it("rejects a file of migration tests that matches no migration and a migration that fails to load before it executes any statement", async () => {
    const history = defineMigrations({ "0001_create_form": createForm })
    const broken = defineMigrations({ "0001_create_form": async () => ({ default: [] }) })

    const errors = await testTransaction(async () => {
      const tests = {
        "./0002_add_form_slug.migration-test.ts": { default: { name: "x", setup() {} } },
      }
      return {
        statements: await recordStatements(async () => {
          await verifyMigrations(database, history, { tests }).catch(() => {})
          await verifyMigrations(database, broken).catch(() => {})
        }),
        unknownTest: await verifyMigrations(database, history, { tests }).catch(
          (error: unknown) => (error as Error).message,
        ),
        brokenMigration: await verifyMigrations(database, broken).catch(
          (error: unknown) => (error as Error).message,
        ),
      }
    })

    expect(errors).toEqual({
      statements: [],
      unknownTest:
        "File of migration tests ./0002_add_form_slug.migration-test.ts matches no migration of the history: name it <key>.migration-test.ts or <key>.<name>.migration-test.ts after the key of its migration",
      brokenMigration:
        "Migration 0001_create_form must export a step or a non-empty array of steps as its default export",
    })
  })

  it("rejects an unmarked step without down from an earlier version of kern-migrations before it executes any statement", async () => {
    const load = async () => [{ up: createForm.up }] as unknown as MigrationStep[]
    const history = defineMigrations({ "0001_create_form": createForm })
    const squashed = defineMigrations(
      {},
      { baseline: { migration: createForm, replaces: ["0001_create_form"] } },
    )
    const errors: unknown[] = []

    const statements = await testTransaction(() =>
      recordStatements(async () => {
        for (const earlier of [
          { ...history, load },
          { ...squashed, baseline: { ...squashed.baseline!, load } },
        ]) {
          errors.push(await getRejection(verifyMigrations(database, earlier)))
        }
      }),
    )

    const problem =
      "has no down: add down, down: null when there is nothing to undo, or irreversible: true when it cannot be undone"
    expect(statements).toEqual([])
    expect(errors).toEqual([
      new MigrationError(`Step 1 of migration 0001_create_form ${problem}`, {
        key: "0001_create_form",
        step: 1,
      }),
      new MigrationError(`Step 1 of the baseline ${problem}`, { key: undefined, step: 1 }),
    ])
  })

  describe("an irreversible migration", () => {
    const createStatus = {
      up: "CREATE TYPE form_status AS ENUM ('draft'); CREATE TABLE form (status form_status)",
      down: "DROP TABLE form; DROP TYPE form_status",
    }
    const addStatus = {
      up: "ALTER TYPE form_status ADD VALUE 'archived'",
      irreversible: true,
    } as const

    it("applies all its steps once without rolling back any, and verifies the migrations around it", async () => {
      const history = defineMigrations({
        "0001_create_status": createStatus,
        "0002_add_status": [{ up: "CREATE TABLE tag ()", down: "DROP TABLE tag" }, addStatus],
        "0003_name_tags": {
          up: "ALTER TABLE tag ADD COLUMN name text",
          down: "ALTER TABLE tag DROP COLUMN name",
        },
      })

      const statements = await testTransaction(() =>
        recordStatements(() => verifyMigrations(database, history)),
      )

      expect(statements.filter(text => text === "CREATE TABLE tag ()")).toHaveLength(1)
      expect(statements.filter(text => text === addStatus.up)).toHaveLength(1)
      expect(statements).not.toContain("DROP TABLE tag")
      expect(statements).toContain("DROP TABLE form; DROP TYPE form_status")
      expect(statements).toContain("ALTER TABLE tag DROP COLUMN name")
    })

    it("runs setup, up, and assertUp of its migration tests from the schema before it", async () => {
      const calls: string[] = []
      // Reads the catalog, since PostgreSQL rejects the use of a new value in the nested transaction that adds it.
      const recordStatuses = (call: string) => async (database: MigrationDatabase) => {
        const statuses = await database.query`
          SELECT enumlabel::text FROM pg_enum WHERE enumtypid = 'form_status'::regtype ORDER BY enumsortorder
        `.pluck(t.text)
        calls.push(`${call}: ${statuses.join()}`)
      }

      await testTransaction(() =>
        verifyMigrations(
          database,
          defineMigrations({ "0001_create_status": createStatus, "0002_add_status": addStatus }),
          {
            tests: {
              "./0002_add_status.migration-test.ts": {
                default: ["1", "2"].map(name =>
                  defineMigrationTest(name, {
                    setup: recordStatuses(`setup ${name}`),
                    assertUp: recordStatuses(`assertUp ${name}`),
                  }),
                ),
              },
            },
          },
        ),
      )

      expect(calls).toEqual([
        "setup 1: draft",
        "assertUp 1: draft,archived",
        "setup 2: draft",
        "assertUp 2: draft,archived",
      ])
    })

    it("applies an irreversible baseline", async () => {
      const history = defineMigrations(
        { "0002_add_status": addStatus },
        {
          baseline: {
            migration: { up: createStatus.up, irreversible: true },
            replaces: ["0001_create_status"],
          },
        },
      )

      await testTransaction(() => verifyMigrations(database, history))
    })

    it("rejects assertDown of its migration test, which would never run, before it executes any statement", async () => {
      const history = defineMigrations({
        "0001_create_status": createStatus,
        "0002_add_status": addStatus,
      })
      const tests = {
        "./0002_add_status.migration-test.ts": {
          default: defineMigrationTest("keeps forms", { assertDown: () => {} }),
        },
      }
      let error: unknown

      const statements = await testTransaction(() =>
        recordStatements(async () => {
          error = await getRejection(verifyMigrations(database, history, { tests }))
        }),
      )

      expect(statements).toEqual([])
      expect(error).toEqual(
        new Error(
          'Migration test "keeps forms" in ./0002_add_status.migration-test.ts has assertDown, but its migration is irreversible, so it never rolls back',
        ),
      )
    })
  })

  describe("migration tests", () => {
    const addFormSlug = {
      up: "ALTER TABLE form ADD COLUMN slug text; UPDATE form SET slug = lower(name)",
      down: "ALTER TABLE form DROP COLUMN slug",
    }

    const history = defineMigrations({
      "0001_create_form": createForm,
      "0002_add_form_slug": addFormSlug,
      "0003_create_tag": { up: "CREATE TABLE tag (id integer)", down: "DROP TABLE tag" },
    })

    /** Verifies `history` with migration tests in files by path, given as modules. */
    const verifyWithTests = (tests: Record<string, MigrationTest | MigrationTest[]>) => {
      const modules: Record<string, unknown> = {}
      for (const [path, exported] of Object.entries(tests)) {
        modules[path] = { default: exported }
      }
      return testTransaction(() => verifyMigrations(database, history, { tests: modules }))
    }

    it("runs each migration test from the schema before its migration, in a nested transaction of its own", async () => {
      const calls: string[] = []
      const recordForms = (call: string) => async (database: MigrationDatabase) => {
        calls.push(`${call}: ${JSON.stringify(await listFormNames(database))}`)
      }

      await verifyWithTests({
        "./0002_add_form_slug.migration-test.ts": [
          defineMigrationTest("fills slugs from names", {
            setup: async database => {
              await recordForms("setup 1")(database)
              await database.query`INSERT INTO form (id, name) VALUES (1, 'Survey')`
            },
            assertUp: async database => {
              calls.push(
                `assertUp 1: ${JSON.stringify(await database.query`SELECT slug FROM form`.pluck(t.text))}`,
              )
            },
            assertDown: recordForms("assertDown 1"),
          }),
          defineMigrationTest("applies to forms without names", {
            setup: async database => {
              await recordForms("setup 2")(database)
              await database.query`INSERT INTO form (id) VALUES (2)`
            },
          }),
        ],
        "./0001_create_form.migration-test.ts": defineMigrationTest("creates no forms", {
          assertUp: recordForms("assertUp 0"),
        }),
        "./0003_create_tag.migration-test.ts": defineMigrationTest("keeps forms", {
          setup: recordForms("setup 3"),
        }),
      })

      expect(calls).toEqual([
        "assertUp 0: []",
        "setup 1: []",
        'assertUp 1: ["survey"]',
        'assertDown 1: ["Survey"]',
        "setup 2: []",
        "setup 3: []",
      ])
    })

    it("gives assertUpError the MigrationError of up, after which the database of the test still runs queries", async () => {
      const uniqueNames = defineMigrations({
        "0001_create_form": createForm,
        "0002_add_unique_name": {
          up: "CREATE UNIQUE INDEX form_lower_name_idx ON form (lower(name))",
          down: "DROP INDEX form_lower_name_idx",
        },
      })
      let result: unknown

      await testTransaction(() =>
        verifyMigrations(database, uniqueNames, {
          tests: {
            "./0002_add_unique_name.migration-test.ts": {
              default: defineMigrationTest("rejects names that differ only by case", {
                setup: database =>
                  database.script(
                    "INSERT INTO form (id, name) VALUES (1, 'Survey'), (2, 'SURVEY')",
                  ),
                assertUpError: async (error, database) => {
                  result = {
                    error: error instanceof MigrationError && {
                      key: error.key,
                      step: error.step,
                      direction: error.direction,
                      code: (error.cause as { code?: string }).code,
                    },
                    forms: await listFormNames(database),
                  }
                },
              }),
            },
          },
        }),
      )

      expect(result).toEqual({
        error: { key: "0002_add_unique_name", step: 1, direction: "up", code: "23505" },
        forms: ["Survey", "SURVEY"],
      })
    })

    it("rejects a migration test whose up applies although the test expects it to fail", async () => {
      await expect(
        verifyWithTests({
          "./0002_add_form_slug.migration-test.ts": defineMigrationTest("rejects forms", {
            assertUpError: () => {},
          }),
        }),
      ).rejects.toThrow(
        'Migration test "rejects forms" in ./0002_add_form_slug.migration-test.ts expects up to fail, but it applied',
      )
    })

    it.each([
      ["setup", { setup: () => Promise.reject(new Error("broken")) }],
      ["assertUp", { assertUp: () => Promise.reject(new Error("broken")) }],
      ["assertDown", { assertDown: () => Promise.reject(new Error("broken")) }],
    ])(
      "rejects a failure of %s with an error that names the test, its file, and the stage, keeping the error in cause",
      async (stage, callbacks) => {
        const error = await verifyWithTests({
          "./0002_add_form_slug.migration-test.ts": defineMigrationTest("fills slugs", callbacks),
        }).catch((error: unknown) => error)

        expect(error).toMatchObject({
          message: `Migration test "fills slugs" in ./0002_add_form_slug.migration-test.ts failed in ${stage}: broken`,
          cause: { message: "broken" },
        })
      },
    )

    it("rejects up of a migration test that fails without assertUpError, naming the step of the migration", async () => {
      const error = await verifyWithTests({
        "./0002_add_form_slug.migration-test.ts": defineMigrationTest("fills slugs", {
          setup: database => database.script("ALTER TABLE form ADD COLUMN slug text"),
        }),
      }).catch((error: unknown) => error)

      expect(error).toMatchObject({
        message:
          'Migration test "fills slugs" in ./0002_add_form_slug.migration-test.ts failed in up: Migration 0002_add_form_slug failed in up of step 1: column "slug" of relation "form" already exists',
        cause: { name: "MigrationError", key: "0002_add_form_slug", direction: "up" },
      })
    })
  })
})
