// Objection and Knex on the database that `createOrchidInterop` creates, in one transaction with Orchid ORM and kern-orm.
// The test belongs to this package, since its adapter takes a database, while the adapter of Orchid creates its own.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"

import { createKnexInterop } from "@kern-orm/knex-interop"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { postgresJsCodecs } from "@kern-orm/orchid-interop/codecs/postgres-js"
import { getRejection } from "@kern-orm/test-harness/errors"
import { isOutcomeUnknown, TransactionConnectionError } from "kern-db"
import { createTestHelpers } from "kern-db/testing"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import { Model } from "objection"
import { createBaseTable } from "orchid-orm"
import { createMigrationChangeFn, migrate } from "orchid-orm/migrations"
import pg from "pg"
import postgres from "postgres"

/** Table that outlives the transactions of the tests, so that another connection reads what they committed. */
const tableName = `kern_shared_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`

const BaseTable = createBaseTable()
class OrchidItemTable extends BaseTable {
  override readonly table = tableName
  override columns = this.setColumns(t => ({
    name: t.text().primaryKey(),
  }))
}
class ObjectionItem extends Model {
  static override tableName = tableName
  static override idColumn = "name"
  declare name: string
}
const schema = defineSchema({
  item: declareTable(tableName, {
    name: t.text.primaryKey(),
  }),
})

const { DATABASE_URL } = process.env

/** Connects every library to one pool, whose statements fail rather than wait for a lock of a transaction that they should have run in. */
async function connect({ test }: { test: boolean }) {
  const { database, createOrchid } = await createOrchidInterop({
    connection: { databaseURL: DATABASE_URL, connection: { lock_timeout: 2000 } },
    codecs: postgresJsCodecs(),
    database: { test },
  })
  const orchid = createOrchid({ item: OrchidItemTable })
  const knex = createKnexInterop(database, { types: pg.types })
  return { database, orchid, knex, db: bindSchema(schema, database) }
}
type Connected = Awaited<ReturnType<typeof connect>>

/** Names that `insertWithAll` inserts, in their order. */
const names = ["kern", "knex", "objection", "orchid"]

/** Inserts a row with each library, and reads the rows of all with each, in the transaction of the context. */
async function insertWithAll({ db, orchid, knex }: Connected) {
  await orchid.item.create({ name: "orchid" })
  await ObjectionItem.query(knex).insert({ name: "objection" })
  await knex(tableName).insert({ name: "knex" })
  await db.item.insert({ name: "kern" })

  expect(await orchid.item.order("name").pluck("name")).toEqual(names)
  expect((await ObjectionItem.query(knex).orderBy("name")).map(({ name }) => name)).toEqual(names)
  expect(await knex(tableName).orderBy("name").pluck("name")).toEqual(names)
  expect(await db.item.orderBy("name").pluck("name")).toEqual(names)
}

describe.skipIf(!DATABASE_URL)("Orchid ORM, Objection, Knex, and kern-orm", () => {
  let connected: Connected
  /** Connection outside the pool of the libraries. */
  const observer = postgres(DATABASE_URL!, { max: 1, connection: { lock_timeout: 2000 } })
  /** Returns the committed names, so that a query that ran outside its transaction shows. */
  const readCommitted = async () =>
    (await observer`SELECT name FROM ${observer(tableName)} ORDER BY name`).map(({ name }) => name)
  beforeAll(async () => {
    await observer`CREATE TABLE ${observer(tableName)} (name text UNIQUE DEFERRABLE INITIALLY DEFERRED)`
    connected = await connect({ test: false })
    ObjectionItem.knex(connected.knex)
  })
  afterEach(async () => {
    await observer`TRUNCATE ${observer(tableName)}`
  })
  afterAll(async () => {
    await connected?.database.close()
    await observer`DROP TABLE IF EXISTS ${observer(tableName)}`
    await observer.end()
  })

  const failure = new Error("rollback")

  type Transaction = (callback: () => Promise<void>) => PromiseLike<void>
  const owners: [name: string, transaction: Transaction][] = [
    ["Orchid", callback => connected.orchid.$transaction(callback)],
    ["Objection", callback => ObjectionItem.transaction(callback)],
    ["Knex", callback => connected.knex.transaction(callback)],
    ["kern-orm", callback => connected.db.$transaction(callback)],
  ]

  describe.each(owners)("in a transaction of %s", (_, transaction) => {
    test("commit together", async () => {
      await transaction(async () => {
        await insertWithAll(connected)
        expect(await readCommitted()).toEqual([])
      })

      expect(await readCommitted()).toEqual(names)
    })

    test("roll back together", async () => {
      const result = transaction(async () => {
        await insertWithAll(connected)
        throw failure
      })

      expect(await getRejection(result)).toBe(failure)
      expect(await readCommitted()).toEqual([])
    })

    test("roll back a schema change of Knex", async () => {
      const { db, knex } = connected
      const result = transaction(async () => {
        await db.item.insert({ name: "kern" })
        await knex.schema.alterTable(tableName, table => table.text("extra"))
        expect(await knex.schema.hasColumn(tableName, "extra")).toBe(true)
        throw failure
      })

      expect(await getRejection(result)).toBe(failure)
      expect(await knex.schema.hasColumn(tableName, "extra")).toBe(false)
    })

    test("run a query built before the transaction, and those that an async function returns after an await", async () => {
      const { db, orchid, knex } = connected
      async function defer<T>(build: () => T): Promise<Awaited<T>> {
        await Promise.resolve()
        return build() as Awaited<T>
      }
      const built = orchid.item.create({ name: "orchid" })

      await transaction(async () => {
        await defer(() => built)
        await defer(() => ObjectionItem.query().insert({ name: "objection" }))
        await defer(() => knex(tableName).insert({ name: "knex" }))
        await defer(() => db.item.insert({ name: "kern" }))
        expect(await readCommitted()).toEqual([])
      })

      expect(await readCommitted()).toEqual(names)
    })

    test("continue after a nested transaction that rolls back, without its callbacks of afterCommit", async () => {
      const { database, db, orchid, knex } = connected
      const calls: string[] = []
      await transaction(async () => {
        await db.item.insert({ name: "before" })
        const nested = knex.transaction(async trx => {
          await ObjectionItem.query(trx).insert({ name: "nested" })
          database.afterCommit(() => void calls.push("nested"))
          await orchid.$query`SELECT 1 / 0`
        })
        expect(await getRejection(nested)).toMatchObject({ code: "22012" })
        await ObjectionItem.query().insert({ name: "after" })
        database.afterCommit(() => void calls.push("outer"))
        expect(calls).toEqual([])
      })

      expect(calls).toEqual(["outer"])
      expect(await readCommitted()).toEqual(["after", "before"])
    })

    describe("reject without the callbacks of afterCommit", () => {
      /** Runs a transaction that adds a callback of `afterCommit` before `body`, and returns its error after checking that it committed nothing. */
      async function getFailure(body: () => Promise<void>): Promise<unknown> {
        const { database } = connected
        let called = false
        const error = await getRejection(
          transaction(async () => {
            database.afterCommit(() => {
              called = true
            })
            await body()
          }),
        )
        expect(called).toBe(false)
        expect(await readCommitted()).toEqual([])
        return error
      }

      test("when a deferred constraint fails at COMMIT", async () => {
        const { db } = connected
        const error = await getFailure(async () => {
          await db.item.insert({ name: "same" })
          await ObjectionItem.query().insert({ name: "same" })
        })

        expect(error).toMatchObject({ code: "23505" })
      })

      test("when the callback caught the error of a statement", async () => {
        const { orchid, knex } = connected
        const error = await getFailure(async () => {
          await orchid.item.create({ name: "orchid" })
          expect(await getRejection(knex.raw("SELECT 1 / 0"))).toMatchObject({ code: "22012" })
        })

        expect(String(error)).toContain("Transaction was rolled back")
      })

      test("when the connection is lost at COMMIT, whose outcome is unknown", async () => {
        const { database, orchid } = connected
        const error = await getFailure(async () => {
          await orchid.item.create({ name: "orchid" })
          // A deferred trigger ends the connection of the transaction while COMMIT runs.
          await database.script(`
            CREATE TEMP TABLE kern_shared_lost (id integer);
            CREATE FUNCTION pg_temp.lose_connection() RETURNS trigger LANGUAGE plpgsql
              AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NULL; END $$;
            CREATE CONSTRAINT TRIGGER lose_connection AFTER INSERT ON kern_shared_lost
              DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pg_temp.lose_connection();
            INSERT INTO kern_shared_lost VALUES (1);
          `)
        })

        expect(error).toBeInstanceOf(TransactionConnectionError)
        expect(error).toMatchObject({ phase: "commit" })
        expect(isOutcomeUnknown(error)).toBe(true)
      })
    })

    test("reject queries that start after the transaction ended", async () => {
      const { db, orchid, knex } = connected
      const ended = Promise.withResolvers<void>()
      let late!: Promise<unknown[]>
      await transaction(async () => {
        await db.item.insert({ name: "kern" })
        const queries = [
          () => orchid.item.create({ name: "late orchid" }),
          () => ObjectionItem.query().insert({ name: "late objection" }),
          () => knex(tableName).insert({ name: "late knex" }),
          () => db.item.insert({ name: "late kern" }),
        ]
        late = Promise.all(
          queries.map(async run => {
            await ended.promise
            return getRejection(Promise.resolve<unknown>(run()))
          }),
        )
      })
      ended.resolve()

      for (const error of await late) {
        expect(String(error)).toMatch(/its transaction (is already finished|has been ended)/)
      }
      expect(await readCommitted()).toEqual(["kern"])
    })
  })

  test("run in the automatic transaction of a hook of Orchid", async () => {
    const { database, db, orchid, knex } = connected
    const create = async (error?: Error) => {
      await orchid.item
        .afterCreate(["name"], async () => {
          expect(database.isInTransaction()).toBe(true)
          await ObjectionItem.query().insert({ name: "objection" })
          await knex(tableName).insert({ name: "knex" })
          await db.item.insert({ name: "kern" })
          expect(await readCommitted()).toEqual([])
          if (error) throw error
        })
        .create({ name: "orchid" })
    }

    expect(await getRejection(create(failure))).toBe(failure)
    expect(await readCommitted()).toEqual([])

    await create()
    expect(await readCommitted()).toEqual(names)
  })

  test("concurrent transactions of each library run on connections of their own", async () => {
    const { db, orchid, knex } = connected
    const failed = Promise.withResolvers<never>()
    // Keeps the rejection handled when no side waits for the others.
    failed.promise.catch(() => {})
    /** Creates a function that resolves when every side has called it, and rejects when a side fails. */
    const createBarrier = () => {
      const reached = Promise.withResolvers<void>()
      let count = 0
      return () => {
        if (++count === owners.length) reached.resolve()
        return Promise.race([reached.promise, failed.promise])
      }
    }
    const waitForInserts = createBarrier()
    const waitForReads = createBarrier()
    const pids = await Promise.all(
      owners.map(async ([name, transaction]) => {
        let pid: number | undefined
        try {
          await transaction(async () => {
            await ObjectionItem.query().insert({ name })
            // All hold their connections at once, or the pool could give one the connection of another.
            await waitForInserts()
            pid = (await knex.raw("SELECT pg_backend_pid() AS pid")).rows[0].pid
            expect(await orchid.$query`SELECT pg_backend_pid() AS pid`).toMatchObject({
              rows: [{ pid }],
            })
            expect(await db.item.pluck("name")).toEqual([name])
            expect(await orchid.item.pluck("name")).toEqual([name])
            // None commits before all have read, or the others would see its row.
            await waitForReads()
          })
        } catch (error) {
          failed.reject(error)
          throw error
        }
        return pid
      }),
    )

    expect(new Set(pids).size).toBe(owners.length)
    expect((await readCommitted()).sort()).toEqual(owners.map(([name]) => name).sort())
  })
})

describe.skipIf(!DATABASE_URL)("a test transaction of Kern", () => {
  let connected: Connected
  beforeAll(async () => {
    connected = await connect({ test: true })
  })
  afterAll(() => connected?.database.close())

  test("rolls back a migration of Orchid with the queries of every library on its table", async () => {
    const { orchid, knex } = connected
    const { testTransaction } = createTestHelpers(connected.database, { before() {}, after() {} })
    const change = createMigrationChangeFn({ columnTypes: BaseTable.columnTypes })
    const migrationsTable = `${tableName}_migration`

    await testTransaction(async () => {
      await migrate(orchid.$qb, {
        baseTable: BaseTable,
        migrationsTable,
        migrations: {
          "0001_create_item.ts": async () => {
            change(async db => {
              await db.createTable(tableName, t => ({ name: t.text().primaryKey() }))
            })
          },
        },
        log: false,
      })
      expect(await knex.schema.hasTable(migrationsTable)).toBe(true)
      await insertWithAll(connected)
    })

    await testTransaction(async () => {
      expect(await knex.schema.hasTable(tableName)).toBe(false)
      expect(await knex.schema.hasTable(migrationsTable)).toBe(false)
    })
  })
})
