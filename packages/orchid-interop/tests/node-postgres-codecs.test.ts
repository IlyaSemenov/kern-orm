// Orchid queries of createOrchidInterop with nodePostgresCodecs, compared with a native instance of Orchid over node-postgres.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import type { OrchidInterop, OrchidInteropOptions } from "@kern-orm/orchid-interop"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { nodePostgresCodecs } from "@kern-orm/orchid-interop/codecs/node-postgres"
import type { StatementEvent } from "kern-db"
import { postgresJsConnection } from "kern-db/postgres-js"
import { createTestHelpers } from "kern-db/testing"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import type { OrchidORM } from "orchid-orm"
import { createBaseTable } from "orchid-orm"
import { nodePostgresSchemaConfig, orchidORM } from "orchid-orm/node-postgres"
import postgres from "postgres"

const BaseTable = createBaseTable({ schemaConfig: nodePostgresSchemaConfig })
class EntryTable extends BaseTable {
  override readonly table = "kern_orchid_entry"
  override columns = this.setColumns(t => ({
    id: t.integer().primaryKey(),
    data: t.json<unknown>().nullable(),
    day: t.date().nullable(),
    stamp: t.timestamp().nullable(),
    amount: t.decimal().nullable(),
    big: t.bigint().nullable(),
    tags: t.array(t.text()).nullable(),
    bytes: t.bytea().nullable(),
  }))
}
const tables = { entry: EntryTable }
type Orchid = OrchidORM<typeof tables>

const schema = defineSchema({
  entry: declareTable("kern_orchid_entry", {
    id: t.integer.primaryKey(),
    data: t.jsonb.nullable(),
    stamp: t.timestamptz.nullable(),
  }),
})

const createTable = `CREATE TABLE kern_orchid_entry (
  id integer PRIMARY KEY, data jsonb, day date, stamp timestamptz,
  amount numeric, big int8, tags text[], bytes bytea
)`
const createTemporaryTable = `${createTable.replace("CREATE", "CREATE TEMP")} ON COMMIT DROP`

const { DATABASE_URL } = process.env

type Connected = OrchidInterop & { orchid: Orchid }

async function connect(options?: Partial<OrchidInteropOptions>): Promise<Connected> {
  const interop = await createOrchidInterop({
    connection: { databaseURL: DATABASE_URL },
    codecs: nodePostgresCodecs(),
    ...options,
  })
  return { ...interop, orchid: interop.createOrchid(tables) }
}

describe.skipIf(!DATABASE_URL)("createOrchidInterop with nodePostgresCodecs", () => {
  let interop: Connected
  let native: Orchid
  const events: StatementEvent[] = []
  beforeAll(async () => {
    interop = await connect({ database: { onStatement: event => void events.push(event) } })
    native = orchidORM({ databaseURL: DATABASE_URL }, tables)
  })
  afterAll(async () => {
    await interop?.database.close()
    await native?.$close()
  })

  /** Runs `scenario` in a transaction with a table of its own on the native instance and on that of the adapter, and returns its result after checking that both are equal. */
  async function compare<T>(scenario: (orchid: Orchid) => Promise<T>): Promise<T> {
    const run = (orchid: Orchid) =>
      orchid.$transaction(async () => {
        await orchid.$getAdapter().query(createTemporaryTable)
        return scenario(orchid)
      })
    const expected = await run(native)
    const actual = await run(interop.orchid)
    expect(actual).toEqual(expected)
    return actual
  }

  /** Reads the stored JSON as text, which tells an object from a string of its JSON. */
  async function readStored(orchid: Orchid): Promise<(string | null)[]> {
    const { rows } = await orchid.$queryArrays<
      [string | null]
    >`SELECT data::text FROM kern_orchid_entry ORDER BY id`
    return rows.map(([data]) => data)
  }

  describe("JSON", () => {
    test("JSON text in SQL text is encoded once, in a cast, a condition, and jsonb_set", async () => {
      const manager = JSON.stringify({ manager: true })
      const result = await compare(async orchid => {
        await orchid.entry.create({ id: 1, data: { manager: true } })
        await orchid.entry.create({ id: 2, data: { manager: false } })
        const { rows } = await orchid.$query<{
          value: unknown
        }>`SELECT ${manager}::jsonb AS value`
        const matched = await orchid.entry.whereSql`data @> ${manager}::jsonb`.pluck("id")
        const excluded = await orchid.entry.whereSql`NOT data @> ${manager}::jsonb`.pluck("id")
        const notes = JSON.stringify(["note"])
        await orchid.$query`UPDATE kern_orchid_entry SET data = jsonb_set(data, '{notes}', ${notes})`
        return { value: rows[0]!.value, matched, excluded, stored: await readStored(orchid) }
      })
      expect(result).toEqual({
        value: { manager: true },
        matched: [1],
        excluded: [2],
        stored: ['{"notes": ["note"], "manager": true}', '{"notes": ["note"], "manager": false}'],
      })
    })

    test("jsonSet and jsonSupersetOf encode objects, arrays, strings, and numbers as JSON", async () => {
      const result = await compare(async orchid => {
        await orchid.entry.create({ id: 1, data: {} })
        const values = {
          object: { x: 1 },
          array: ["a", 1],
          text: "text",
          json: '{"x":1}',
          count: 2,
        }
        for (const [key, value] of Object.entries(values)) {
          await orchid.entry.find(1).update({ data: q => q.get("data").jsonSet(key, value) })
        }
        return {
          stored: await readStored(orchid),
          contained: await orchid.entry
            .where({ data: { jsonSupersetOf: { object: { x: 1 } } } })
            .pluck("id"),
        }
      })
      expect(result).toEqual({
        stored: [
          '{"json": "{\\"x\\":1}", "text": "text", "array": ["a", 1], "count": 2, "object": {"x": 1}}',
        ],
        contained: [1],
      })
    })

    test("a column stores objects, arrays, strings, and null", async () => {
      const values = [{ x: [1, null] }, [1, "two"], [], "text", '{"x":1}', 1, false, null]
      const { stored, read } = await compare(async orchid => {
        for (const [index, data] of values.entries()) {
          await orchid.entry.create({ id: index, data })
        }
        return {
          stored: await readStored(orchid),
          read: await orchid.entry.order("id").pluck("data"),
        }
      })
      expect(read).toEqual(values)
      expect(stored).toEqual([
        '{"x": [1, null]}',
        '[1, "two"]',
        "[]",
        '"text"',
        '"{\\"x\\":1}"',
        "1",
        "false",
        null,
      ])
    })
  })

  test("columns of other types, SQL null, and positional rows have the values of node-postgres", async () => {
    const values = {
      data: { x: 1 },
      day: "2026-01-02",
      stamp: "2026-01-02 03:04:05.123456+00",
      amount: "123456789.123456789",
      big: "9223372036854775807",
      tags: ["a,b", "NULL"],
      bytes: Buffer.from([0, 255, 92]),
    }
    const { rows } = await compare(async orchid => {
      await orchid.entry.create({ id: 1, ...values })
      await orchid.entry.create({ id: 2, stamp: new Date("2026-01-02T03:04:05.123Z") })
      const { rows } = await orchid.$query`SELECT * FROM kern_orchid_entry ORDER BY id`
      const arrays = await orchid.$queryArrays`SELECT * FROM kern_orchid_entry ORDER BY id`
      return { rows, arrays: arrays.rows, records: await orchid.entry.order("id") }
    })
    expect(rows[0]).toMatchObject({
      day: values.day,
      amount: values.amount,
      big: values.big,
      tags: values.tags,
      bytes: values.bytes,
    })
    expect(typeof rows[0]!.stamp).toBe("string")
  })

  test("onStatement receives the parameters as text", async () => {
    events.length = 0
    await interop.orchid.$query`SELECT ${{ x: 1 }}::jsonb, ${2}::int`
    expect(events.map(({ parameters }) => parameters)).toEqual([['{"x":1}', "2"]])
  })

  test("queries of kern-orm in the same transaction keep the values of their types", async () => {
    const db = bindSchema(schema, interop.database)
    await db.$transaction(async () => {
      await interop.database.script(createTemporaryTable)
      const stamp = "2026-01-02T03:04:05.123000Z"
      await db.entry.insert({ id: 1, data: '{"x":1}', stamp })
      expect(await db.entry.select("data", "stamp")).toEqual([{ data: '{"x":1}', stamp }])
      expect(await interop.orchid.entry.find(1).get("data")).toBe('{"x":1}')
    })
  })

  test("a nested transaction keeps the codecs and rolls back", async () => {
    const { database, orchid } = interop
    await database.transaction(async () => {
      await database.script(createTemporaryTable)
      await orchid.entry.create({ id: 1, data: [1] })
      const rollback = new Error("rollback")
      await expect(
        orchid.$transaction(async () => {
          await orchid.$query`UPDATE kern_orchid_entry SET data = ${'{"x":1}'}::jsonb`
          expect(await orchid.entry.find(1).get("data")).toEqual({ x: 1 })
          throw rollback
        }),
      ).rejects.toBe(rollback)
      expect(await orchid.entry.find(1).get("data")).toEqual([1])
    })
  })

  test("queries with values run in an external transaction", async () => {
    const sql = postgres(DATABASE_URL!)
    try {
      await sql.begin(client =>
        interop.database.externalTransaction(postgresJsConnection(client), async () => {
          const [session] = await client`SELECT pg_backend_pid() AS pid`
          const { rows } = await interop.orchid
            .$query`SELECT ${'{"x":1}'}::jsonb AS value, pg_backend_pid() AS pid`
          expect(rows).toEqual([{ value: { x: 1 }, pid: session!.pid }])
        }),
      )
    } finally {
      await sql.end()
    }
  })

  test("queries run in a test transaction and in tests that commit", async () => {
    const tested = await connect({ database: { test: true } })
    const { database, orchid, connectToDatabase } = tested
    /** Writes and reads a string of JSON in a transaction of the tested code. */
    async function useJson(): Promise<void> {
      await orchid.$transaction(async () => {
        await orchid.entry.create({ id: 1, data: {} })
        await orchid.$query`UPDATE kern_orchid_entry SET data = ${'{"x":1}'}::jsonb`
      })
      expect(await orchid.entry.whereSql`data @> ${'{"x":1}'}::jsonb`.pluck("data")).toEqual([
        { x: 1 },
      ])
    }
    try {
      const { testTransaction, wrapTestWithCommits } = createTestHelpers(database, {
        before() {},
        after() {},
      })
      await testTransaction(async () => {
        await database.script(createTemporaryTable)
        await useJson()
      })
      const runTest = wrapTestWithCommits((callback: () => Promise<void>) => callback(), {
        connect: connectToDatabase,
        prepare: () => database.script(createTable),
      })
      await runTest(useJson)
    } finally {
      await database.close()
    }
  })

  test("a unique violation has the code, table, constraint, and detail of PostgreSQL", async () => {
    /** Returns the fields of the error that a duplicate key gives. */
    async function readError(orchid: Orchid) {
      const error: unknown = await orchid
        .$transaction(async () => {
          await orchid.$getAdapter().query(createTemporaryTable)
          await orchid.entry.create({ id: 1 })
          await orchid.entry.create({ id: 1 })
        })
        .catch((error: unknown) => error)
      const { code, table, constraint, detail } = error as Record<string, unknown>
      return { code, table, constraint, detail }
    }
    const expected = await readError(native)
    expect(expected).toMatchObject({ code: "23505", constraint: "kern_orchid_entry_pkey" })
    expect(await readError(interop.orchid)).toEqual(expected)
  })
})
