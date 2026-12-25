import { expect, test } from "bun:test"
import { Buffer } from "node:buffer"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { describePostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { bindSchema, createDatabase, declareTable, defineSchema, desc, many } from "kern-orm"
import { explainStatement } from "kern-orm/testing"
import * as t from "kern-orm/types"

import { paginateByCursor } from "./cursor"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
})
const submission = declareTable("form_submission", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  note: t.text,
  createdAt: t.timestamptz.columnName("created_at"),
  score: t.integer.nullable(),
})
const schema = defineSchema({ form, submission }).$relations({
  form: {
    submissions: many(submission, { from: "id", to: "formId" }),
  },
})
const order = { createdAt: "desc", id: "desc" } as const
const config = { limit: 2, maxLimit: 5 }

test("uses a single native seek and limit, without putting the note in the cursor", async () => {
  const time = "2026-03-01 01:02:03.123456+00"
  const { driver, statements } = createRecordingDriver({
    respond: () => ({
      rows: [
        ["3", "private", time],
        ["2", "private", time],
        ["1", "private", time],
      ],
    }),
  })
  const db = bindSchema(schema, createDatabase({ driver }))
  const query = db.submission.where({ formId: 7 }).orderBy(order).select("id", "note")
  const original = query.toSQL()
  const firstQuery = paginateByCursor(query, config)
  expect(statements).toHaveLength(0)
  const { nextCursor, prevCursor } = await firstQuery
  expect(prevCursor).toBeUndefined()
  expect(nextCursor).toMatch(/^[a-zA-Z0-9_-]+$/)
  expect(JSON.parse(Buffer.from(nextCursor!, "base64url").toString())).toEqual([
    1,
    false,
    { id: "2", createdAt: time },
  ])
  const nextQuery = paginateByCursor(query, config, { cursor: nextCursor })
  expect(nextQuery.toSQL()).toEqual({
    text: 'SELECT "form_submission"."id" AS "id", "form_submission"."note" AS "note", "form_submission"."created_at" AS "$sort1" FROM "form_submission" AS "form_submission" WHERE "form_submission"."form_id" = $1 AND ("form_submission"."created_at", "form_submission"."id") < (($2::timestamptz), ($3::integer)) ORDER BY 3 DESC, 1 DESC LIMIT $4',
    parameters: ["7", time, "2", "3"],
  })
  await nextQuery
  expect(statements).toHaveLength(2)
  expect(query.toSQL()).toEqual(original)
})

test("keeps the cursor of each concurrent execution with its own items", async () => {
  let id = 0
  const { driver } = createRecordingDriver({
    respond: () => ({ rows: [[String(++id)], [String(++id)]] }),
  })
  const db = bindSchema(schema, createDatabase({ driver }))
  const query = db.submission.orderBy("id").pluck("id")
  const pageQuery = paginateByCursor(query, { limit: 1 })
  const pages = await Promise.all([pageQuery, pageQuery])
  expect(pages[0].items).not.toEqual(pages[1].items)
  for (const page of pages) {
    const nextQuery = paginateByCursor(query, { limit: 1 }, { cursor: page.nextCursor })
    expect(nextQuery.toSQL().parameters).toEqual([String(page.items[0]), "2"])
  }
})

test("rejects malformed, unknown and mismatched cursors instead of restarting", () => {
  const query = schema.submission.orderBy("id")
  const token = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  for (const cursor of [
    "",
    "a",
    "!",
    "YQ",
    "_w",
    token(null),
    token([2, false, { id: "1" }]),
    token([1, 0, { id: "1" }]),
    token([1, false, { id: "1" }]) + "=",
  ]) {
    expect(getThrownError(() => paginateByCursor(query, config, { cursor }))).toEqual(
      new TypeError("Invalid pagination cursor"),
    )
  }
  for (const [values, message] of [
    [[], "Expected the values of exactly the sort columns"],
    [{ id: "1", note: "x" }, "Expected the values of exactly the sort columns"],
    [{ note: "x" }, 'Invalid sort value for column "id"'],
    [{ id: null }, 'Invalid sort value for column "id"'],
    [{ id: { sql: "raw" } }, 'Invalid sort value for column "id"'],
  ] as const) {
    const cursor = token([1, true, values])
    const error = getThrownError(() => paginateByCursor(query, config, { cursor }))
    expect(error).toEqual(
      new TypeError("Invalid pagination cursor", { cause: new TypeError(message) }),
    )
  }
})

test("keeps an invalid sort expression distinct from an invalid cursor", () => {
  const query = schema.submission.orderBy(row => row.note.length())
  const cursor = Buffer.from(JSON.stringify([1, false, { id: "1" }])).toString("base64url")
  for (const [params, method] of [
    [{}, "withSortKeyValues"],
    [{ cursor }, "createKeysetAnchor"],
  ] as const) {
    expect(getThrownError(() => paginateByCursor(query, config, params))).toEqual(
      new Error(
        `${method} sorts only by columns of tables, and by columns and counts that queries passed to from or unionAll select; sort key 1 of the query is another expression`,
      ),
    )
  }
})

test("checks query shape on the first request too", () => {
  const sortedQuery = schema.submission.orderBy("id")
  expect(getThrownError(() => paginateByCursor(schema.submission, config))).toEqual(
    new Error("Expected an ordered query of many rows"),
  )
  for (const query of [sortedQuery.limit(1), sortedQuery.offset(0), sortedQuery.forUpdate()]) {
    expect(getThrownError(() => paginateByCursor(query, config))).toEqual(
      new Error("Expected a query without limit, offset or a row lock"),
    )
  }
  for (const query of [
    sortedQuery.distinct(),
    sortedQuery.distinctOn("id"),
    sortedQuery.groupBy("id"),
  ]) {
    expect(getThrownError(() => paginateByCursor(query, config))).toEqual(
      new Error(
        "withSortKeyValues requires many rows without distinct, distinctOn, grouping or possible aggregates",
      ),
    )
  }
})

describePostgres("cursor traversal", ({ database, useTestFixture, testTransaction }) => {
  const db = bindSchema(schema, database)
  const submissionsQuery = db.submission.where({ formId: 1 })
  const sortedQuery = submissionsQuery.orderBy(order)
  useTestFixture(() =>
    database.script(`
    CREATE TABLE form (id integer PRIMARY KEY);
    INSERT INTO form VALUES (1), (2), (3);
    CREATE TABLE form_submission (id integer PRIMARY KEY, form_id integer, note text, created_at timestamptz, score integer);
    INSERT INTO form_submission VALUES
      (1, 1, 'a', '2026-01-01 00:00:00.000003+00', NULL),
      (2, 1, 'b', '2026-01-01 00:00:00.000002+00', 1),
      (3, 1, 'c', '2026-01-01 00:00:00.000002+00', 2),
      (4, 1, 'd', '2026-01-01 00:00:00.000001+00', NULL),
      (5, 1, 'e', '2026-01-01 00:00:00.000004+00', 1),
      (6, 2, 'f', '2026-01-01 00:00:00.000005+00', 1);
    CREATE INDEX ON form_submission (form_id, created_at DESC, id DESC);
  `),
  )

  test("matches the fully sorted result through every next and previous link", async () => {
    await testTransaction(async () => {
      for (const listQuery of [
        sortedQuery,
        submissionsQuery.orderBy({ score: "desc", id: "asc" }),
        submissionsQuery.orderBy({ score: "asc nulls first", id: "desc" }),
        submissionsQuery.orderBy({ score: "desc nulls last", id: "desc" }),
        submissionsQuery.orderBy(row => [row.score.isNull(), row.score, row.id]),
        submissionsQuery.orderBy(row => [row.score.isNotNull(), desc(row.score), row.id]),
      ]) {
        const query = listQuery.select("id", "note")
        const reference = await query
        for (const limit of [1, 2, 5]) {
          let page = await paginateByCursor(query, config, { limit })
          expect(page.prevCursor).toBeUndefined()
          const forward = [...page.items]
          while (page.nextCursor) {
            expect(forward.length).toBeLessThan(reference.length)
            page = await paginateByCursor(query, config, { limit, cursor: page.nextCursor })
            expect(page.prevCursor).toBeTypeOf("string")
            forward.push(...page.items)
          }
          expect(forward).toEqual(reference)
          const backward = [...page.items]
          while (page.prevCursor) {
            expect(backward.length).toBeLessThan(reference.length)
            page = await paginateByCursor(query, config, { limit, cursor: page.prevCursor })
            expect(page.nextCursor).toBeTypeOf("string")
            // The final page may be shorter. Earlier pages end at its first row.
            backward.unshift(...page.items)
          }
          expect(backward).toEqual(reference)
        }
      }
    })
  })

  test("pages in the order of a joined column that the query selects", async () => {
    await testTransaction(async () => {
      const query = db.submission
        .leftJoin({ other: db.submission }, row => row.$joined.other.id.eq(row.score))
        .orderBy(row => [row.$joined.other.createdAt, row.id])
        .select("id", row => ({
          otherCreatedAt: row.$joined.other.createdAt,
        }))
      const reference = await query
      expect(new Set(reference.map(row => row.otherCreatedAt)).size).toBe(3)
      const items = []
      let cursor: string | undefined
      do {
        const page = await paginateByCursor(query, config, { cursor })
        items.push(...page.items)
        cursor = page.nextCursor
      } while (cursor !== undefined)
      expect(items).toEqual(reference)
    })
  })

  test("bounds the index of submissions of a form by the timestamp and ID in both directions", async () => {
    await testTransaction(async () => {
      await database.script(`
        INSERT INTO form_submission
        SELECT n, 1, n::text, '2026-03-01'::timestamptz + (n / 3) * interval '1 microsecond', NULL
        FROM generate_series(7, 20006) AS n;
        ANALYZE form_submission;
      `)
      const listQuery = sortedQuery.select("id", "note")
      const size = { limit: 20 }
      // Start near the middle so either direction has more than a page to scan.
      const first = await paginateByCursor(
        listQuery.where(row => row.id.lte(10000)),
        size,
      )
      const nextQuery = paginateByCursor(listQuery, size, { cursor: first.nextCursor })
      const prevQuery = paginateByCursor(listQuery, size, { cursor: (await nextQuery).prevCursor })
      for (const pageQuery of [nextQuery, prevQuery]) {
        const explained = await explainStatement(database, pageQuery.toSQL(), { plan: "custom" })
        const scans = explained.findNodes(node => node["Relation Name"] === "form_submission")
        expect(scans).toHaveLength(1)
        const scan = scans[0]!
        expect(scan["Node Type"]).toBe("Index Scan")
        expect(scan["Actual Rows"]).toBe(21)
        expect(scan["Rows Removed by Filter"] ?? 0).toBe(0)
        expect(scan["Actual Loops"]).toBe(1)
      }
    })
  })

  test("uses the original values after deleting or moving the anchor and emits no links on an empty page", async () => {
    await testTransaction(async () => {
      const query = sortedQuery.pluck("note")
      const first = await paginateByCursor(query, config)
      expect(first.items).toEqual(["e", "a"])
      const secondQuery = paginateByCursor(query, config, { cursor: first.nextCursor })
      await db.submission.find(1).update({ createdAt: "2026-01-01T00:00:01.000000Z" })
      expect((await secondQuery).items).toEqual(["c", "b"])
      await db.submission.find(1).delete()
      const page = await secondQuery
      expect(page.items).toEqual(["c", "b"])
      expect((await paginateByCursor(query, config, { cursor: page.prevCursor })).items).toEqual([
        "e",
      ])
      await submissionsQuery.delete()
      for (const cursor of [undefined, first.nextCursor, page.prevCursor]) {
        expect(await paginateByCursor(query, config, { cursor })).toEqual({
          items: [],
          limit: 2,
          prevCursor: undefined,
          nextCursor: undefined,
        })
      }
    })
  })

  test("keeps computed fields when the sort columns are omitted", async () => {
    await testTransaction(async () => {
      const query = sortedQuery.select(row => ({
        note: row.note.trim().upper(),
      }))
      const page = await paginateByCursor(query, config)
      expect(page.items).toEqual([{ note: "E" }, { note: "A" }])
      const next = await paginateByCursor(query, config, { cursor: page.nextCursor })
      expect(next.items).toEqual([{ note: "C" }, { note: "B" }])
    })
  })

  test("executes a mapped unbound query repeatedly and nests pages with related rows", async () => {
    await testTransaction(async () => {
      const query = schema.submission
        .where({ formId: 1 })
        .orderBy(order)
        .select("note")
        .map(row => Object.keys(row).join() + ":" + row.note)
        .map(value => value.toUpperCase())
      const firstQuery = paginateByCursor(query, config)
      const [a, b] = await Promise.all([db.$execute(firstQuery), db.$execute(firstQuery)])
      expect(a).toEqual(b)
      expect(a.items).toEqual(["NOTE:E", "NOTE:A"])
      const secondQuery = paginateByCursor(query, config, { cursor: a.nextCursor })
      expect((await db.$select({ second: secondQuery })).second.items).toEqual(["NOTE:C", "NOTE:B"])
      const nestedQuery = paginateByCursor(
        db.form.orderBy("id").select("id", row => ({
          submissions: paginateByCursor(row.submissions.orderBy(order).pluck("note"), config),
        })),
        config,
      )
      expect((await nestedQuery).items.map(row => row.submissions.items)).toEqual([
        ["e", "a"],
        ["f"],
      ])
    })
  })
})

describePostgres("sort value transport", ({ database, testTransaction }) => {
  const sample = declareTable("sample", {
    id: t.integer,
    time: t.timestamptz.transform({
      decode: value => new Date(value),
      encode: (value: Date) => value,
    }),
    amount: t.numeric,
    serial: t.bigint,
    bytes: t.bytea,
    measure: t.doublePrecision,
    score: t.integer.nullable().transformWithNull({ decodeNull: () => 0, encodeNull: () => 1 }),
  })
  const db = bindSchema(defineSchema({ sample }), database)
  test("preserves microseconds, decimals, bigints, bytes, special floats and SQL NULL across lossy codecs", async () => {
    await testTransaction(async () => {
      await database.script(`
        CREATE TABLE sample (id integer, time timestamptz, amount numeric, serial bigint, bytes bytea, measure double precision, score integer);
        INSERT INTO sample VALUES
          (1, '2026-01-01 00:00:00.000002+00', 9007199254740993.0000001, 9007199254740993, decode('ff00','hex'), 'NaN', NULL),
          (2, '2026-01-01 00:00:00.000001+00', 9007199254740993.0000002, 9007199254740994, decode('0000','hex'), '-Infinity', 0),
          (3, '2026-01-01 00:00:00.000003+00', 9007199254740993.0000003, 9007199254740995, decode('0001','hex'), 'Infinity', NULL),
          (4, '2026-01-01 00:00:00.000004+00', 9007199254740993.0000004, 9007199254740996, decode('ff01','hex'), '1.0000000000000002', 1)
      `)
      for (const key of ["time", "amount", "serial", "bytes", "measure", "score"] as const) {
        const query = db.sample
          .orderBy(key, "id")
          .select("*")
          .map(row => row.id)
        const reference = await query
        let page = await paginateByCursor(query, { limit: 1 })
        for (const id of reference) {
          expect(page.items).toEqual([id])
          if (page.nextCursor)
            page = await paginateByCursor(query, { limit: 1 }, { cursor: page.nextCursor })
        }
        expect(page.nextCursor).toBeUndefined()
      }
    })
  })
})
