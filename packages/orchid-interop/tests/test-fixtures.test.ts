import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { postgresJsCodecs } from "@kern-orm/orchid-interop/codecs/postgres-js"
import type { IsolationLevel } from "kern-db"
import { createTestHelpers, openTestFixture } from "kern-db/testing"
import { defineMigrations, migrate } from "kern-migrations"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import { createBaseTable } from "orchid-orm"

const BaseTable = createBaseTable()
class ItemTable extends BaseTable {
  override readonly table = "kern_orchid_fixture_item"
  override columns = this.setColumns(t => ({
    id: t.integer().primaryKey(),
    name: t.text(),
  }))
}
const schema = defineSchema({
  item: declareTable("kern_orchid_fixture_item", {
    id: t.integer.primaryKey(),
    name: t.text,
  }),
})
const migrations = defineMigrations(
  {
    "0001_create_item": {
      up: "CREATE TABLE kern_orchid_fixture_item (id integer PRIMARY KEY, name text NOT NULL)",
      down: "DROP TABLE kern_orchid_fixture_item",
    },
  },
  { tableName: "kern_orchid_fixture_migration" },
)

const { DATABASE_URL } = process.env
const isolationLevels = ["read committed", "repeatable read", "serializable"] as const

describe.skipIf(!DATABASE_URL)(
  "transactions of the code under test in a test fixture that applies migrations",
  () => {
    describe.each(isolationLevels)("at %s", fixtureIsolation => {
      let context: Awaited<ReturnType<typeof connect>>
      beforeAll(async () => {
        context = await connect()
        const { database, orchid } = context
        // The fixture of the whole run, as in a preload.
        await openTestFixture(database, () => migrate(database, migrations), {
          isolation: fixtureIsolation,
        })
        // The nested fixture of a test file.
        await openTestFixture(database, () => orchid.item.insert({ id: 1, name: "fixture" }))
      })
      // Closing the database rolls back its fixtures.
      afterAll(async () => {
        await context?.database.close()
      })

      /** Functions of both ORMs that start a transaction at `isolation`. */
      const transactions = {
        "db.$transaction": <T>(callback: () => Promise<T>, isolation: IsolationLevel) =>
          context.db.$transaction(callback, { isolation }),
        "orchid.$transaction": <T>(callback: () => Promise<T>, isolation: IsolationLevel) =>
          context.orchid.$transaction(
            isolation.toUpperCase() as Uppercase<IsolationLevel>,
            callback,
          ),
      }

      for (const [name, transaction] of Object.entries(transactions)) {
        test(`${name} runs at the isolation level of the fixture and rolls back with the test`, async () => {
          const { database, db, orchid, testTransaction } = context
          // The second run finds what the fixtures created without the changes of the first one.
          for (let run = 0; run < 2; run++) {
            const result = await testTransaction(() =>
              transaction(async () => {
                await db.item.insert({ id: 2, name: "test" })
                return {
                  isolation:
                    await database.query`SELECT current_setting('transaction_isolation')`.get(
                      t.text,
                    ),
                  names: await orchid.item.order("id").pluck("name"),
                }
              }, fixtureIsolation),
            )

            expect(result).toEqual({ isolation: fixtureIsolation, names: ["fixture", "test"] })
          }
        })

        test.each(isolationLevels.filter(level => level !== fixtureIsolation))(
          `${name} rejects at %s without calling its callback`,
          async isolation => {
            let called = false
            await context.testTransaction(async () => {
              const started = transaction(async () => {
                called = true
              }, isolation)
              await expect(started).rejects.toThrow(`its transaction runs at ${fixtureIsolation}`)
            })

            expect(called).toBe(false)
          },
        )
      }
    })
  },
)

/** Connects a database created with `test: true`, with a `Db` and an Orchid instance over it. */
async function connect() {
  const { database, createOrchid } = await createOrchidInterop({
    connection: { databaseURL: DATABASE_URL },
    codecs: postgresJsCodecs(),
    database: { test: true },
  })
  return {
    database,
    db: bindSchema(schema, database),
    orchid: createOrchid({ item: ItemTable }),
    ...createTestHelpers(database, { before() {}, after() {} }),
  }
}
