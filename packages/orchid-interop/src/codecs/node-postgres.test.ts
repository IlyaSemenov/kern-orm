import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import type { Database } from "kern-db"
import { createDatabase } from "kern-db"
import { Adapter as NodePostgresAdapter } from "orchid-orm/node-postgres"
import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"
import pg from "pg"
import type { Sql } from "postgres"

import type { OrchidCodecs } from "../codecs"
import { readCodecs } from "../codecs"
import type { OrchidExecutor, OrchidResult } from "../executor"
import { createExecutor } from "../executor"
import { createOrchidPostgresJsDriver } from "../postgres-js"

import { nodePostgresCodecs } from "./node-postgres"

const { DATABASE_URL } = process.env

/** OIDs of the types whose parsers the tests replace. */
const [int8, date] = [20, 1082]

describe.skipIf(!DATABASE_URL)("nodePostgresCodecs", () => {
  /** Native Orchid driver of node-postgres, to compare with. */
  let native: pg.Pool
  let client: Sql
  let database: Database
  let executor: OrchidExecutor

  beforeAll(() => {
    native = NodePostgresAdapter.configure({ databaseURL: DATABASE_URL } as never) as pg.Pool
    client = PostgresJsAdapter.configure({ databaseURL: DATABASE_URL } as never) as Sql
    database = createDatabase({ driver: createOrchidPostgresJsDriver(client) })
    executor = createCodecsExecutor(nodePostgresCodecs())
  })
  afterAll(async () => {
    await database?.close()
    await native?.end()
  })

  function createCodecsExecutor(codecs: OrchidCodecs): OrchidExecutor {
    return createExecutor(readCodecs(codecs).createRunner(database, client))
  }

  /** Runs a query natively and through the executor, and returns the result after checking that both are equal. */
  async function compare(text: string, values: unknown[] = [], arrays = false) {
    const expected = await NodePostgresAdapter.queryClient(native, text, values, arrays)
    const actual = await executor[arrays ? "arrays" : "query"](text, values)
    expect(actual).toEqual(pickResult(expected as OrchidResult))
    return actual
  }

  describe.each([
    ["query", false],
    ["arrays", true],
  ])("%s", (_, arrays) => {
    test("parses results as Orchid over node-postgres", async () => {
      const { rows } = await compare(
        `SELECT
          true AS flag, 42::int2 AS small, 9223372036854775807::int8 AS big, 1.25::float8 AS double,
          123456789.123456789::numeric AS decimal, 'hello'::text AS text,
          '2026-01-02'::date AS day,
          '2026-01-02 03:04:05.123456'::timestamp AS stamp,
          '2026-01-02 03:04:05.123456+00'::timestamptz AS zoned,
          '1 day 02:03:04'::interval AS duration,
          '(1,2)'::point AS point, '<(1,2),3>'::circle AS circle,
          '{"nested":[1,null]}'::jsonb AS document, '"text"'::json AS string, 'null'::jsonb AS json_null,
          decode('00ff5c', 'hex') AS bytes,
          ARRAY[1,NULL] AS integers, ARRAY['a,b','NULL',NULL] AS strings,
          ARRAY[9223372036854775807::int8] AS bigs, ARRAY[1.5::numeric] AS decimals,
          ARRAY['2026-01-02'::date] AS days, ARRAY['2026-01-02 03:04:05+00'::timestamptz] AS stamps,
          ARRAY['{"x":1}'::jsonb,NULL] AS documents, ARRAY[decode('00ff', 'hex')] AS buffers,
          NULL::int AS missing, NULL::jsonb AS missing_document`,
        [],
        arrays,
      )
      if (!arrays) {
        expect(rows[0]).toMatchObject({
          big: "9223372036854775807",
          day: "2026-01-02",
          stamp: "2026-01-02 03:04:05.123456",
          point: "(1,2)",
          string: "text",
          json_null: null,
          bytes: Buffer.from([0, 255, 92]),
        })
      }
    })

    test("serializes parameters as Orchid over node-postgres", () =>
      compare(
        `SELECT $1::jsonb AS json, $2::jsonb AS json_text, $3::json AS json_string,
          $4::int[] AS integers, $5::text[][] AS strings, $6::jsonb[] AS documents,
          $7::timestamptz AS stamp, $8::date AS day, $9::numeric AS decimal, $10::int8 AS big,
          $11::bytea AS bytes, $12::bytea AS view, $13::bytea[] AS buffers,
          $14::bool AS flag, $15::text AS empty, $16::text AS missing, $17::text AS absent,
          $18::text AS custom, ($19::jsonb IS NULL) AS omitted`,
        [
          { x: [1, null] },
          '{"x":1}',
          '"text"',
          [1, null],
          [
            ["NULL", null],
            ["a,b", 'a"\\b'],
          ],
          [{ x: 1 }, null],
          new Date("2026-01-02T03:04:05.123Z"),
          "2026-01-02",
          "1.50",
          9223372036854775807n,
          Buffer.from([0, 255, 92]),
          new Uint8Array([1, 2, 3]).subarray(1),
          [Buffer.from([1, 2]), null],
          true,
          "",
          null,
          undefined,
          { toPostgres: () => "custom" },
          { toJSON: () => undefined },
        ],
        arrays,
      ))

    test("keeps the fields of an empty result and repeated names", async () => {
      await compare("SELECT 1 AS repeated, 'text' AS repeated WHERE false", [], arrays)
      await compare("SELECT 1 AS repeated, 'text' AS repeated", [], arrays)
    })
  })

  test("gives the row counts of node-postgres", async () => {
    await compare("")
    await compare("SET statement_timeout TO DEFAULT")
    await compare("SELECT WHERE false")
    await compare("CREATE TEMP TABLE codec_count AS SELECT 1 AS id")
    await compare("SELECT pg_sleep(0)")
  })

  test("applies the parsers of pg.types.setTypeParser, except to the types that Orchid keeps as text", async () => {
    const parseInt8 = pg.types.getTypeParser(int8)
    const parseDate = pg.types.getTypeParser(date)
    try {
      pg.types.setTypeParser(int8, BigInt)
      pg.types.setTypeParser(date, value => new Date(value))
      const { rows } = await compare("SELECT 1::int8 AS big, '2026-01-02'::date AS day")
      expect(rows).toEqual([{ big: 1n, day: "2026-01-02" }])
    } finally {
      pg.types.setTypeParser(int8, parseInt8 as never)
      pg.types.setTypeParser(date, parseDate as never)
    }
  })

  test("applies the parsers of the types option instead of those of pg", async () => {
    const types = new pg.TypeOverrides()
    types.setTypeParser(int8, BigInt)
    types.setTypeParser(date, value => new Date(value))
    const custom = createCodecsExecutor(nodePostgresCodecs({ types }))
    const text = "SELECT 1::int8 AS big, '2026-01-02'::date AS day, NULL::int8 AS missing"
    expect((await custom.query(text)).rows).toEqual([{ big: 1n, day: "2026-01-02", missing: null }])
    expect((await executor.query(text)).rows).toEqual([
      { big: "1", day: "2026-01-02", missing: null },
    ])
  })

  test("rejects a value that pg fails to serialize, before the query is sent", async () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    await database.transaction(async () => {
      await expect(executor.query("SELECT $1::jsonb", [circular])).rejects.toThrow(TypeError)
      expect((await executor.query("SELECT 1 AS id")).rows).toEqual([{ id: 1 }])
    })
  })
})

/** Takes from a result of `pg` what the contract of Orchid has. */
function pickResult({ rowCount, rows, fields }: OrchidResult): OrchidResult {
  return { rowCount, rows, fields: fields.map(({ name }) => ({ name })) }
}
