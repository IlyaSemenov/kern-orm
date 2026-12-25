import { expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../../testing/postgres"
import { bindSchema } from "../../execution/db"
import { count, max } from "../../expression/aggregates"
import { sql } from "../../expression/sql"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import { defineType } from "../../type/type"
import * as t from "../../types"
import { cte } from "../cte"
import { fixed } from "../fixed"
import { from } from "../select"

import { createKeysetAnchor, withSortKeyValues } from "./sort-key-values"

const item = declareTable("item", {
  id: t.integer.primaryKey(),
  score: t.integer.nullable().transformWithNull({
    decodeNull: () => 0,
    encodeNull: () => 42,
  }),
  label: defineType({ sqlType: "text", read: value => `lower(${value})` }),
})
const schema = defineSchema({ item })

test("reuses selected columns by position, skipping fixed fields and avoiding alias collisions", async () => {
  const { driver } = createRecordingDriver({ respond: () => ({ rows: [["5", "a", "A", null]] }) })
  const db = bindSchema(schema, createDatabase({ driver }))
  const query = db.item
    .select(row => ({
      first: fixed(true),
      $sort1: row.id,
      label: row.label,
      last: fixed(false),
    }))
    .orderBy((row, selected) => [row.label, row.score.isNull(), row.score, selected.$sort1, row.id])
  const original = query.toSQL()
  const rowsQuery = withSortKeyValues(
    query
      .map(record => {
        expect(Object.keys(record)).toEqual(["first", "$sort1", "label", "last"])
        return record
      })
      .map(record => record.label),
  )
  expect(rowsQuery.toSQL().text).toBe(
    'SELECT "item"."id" AS "$sort1", lower("item"."label") AS "label", "item"."label" AS "$sort2", "item"."score" AS "$sort3" FROM "item" AS "item" ORDER BY 3, "item"."score" IS NULL, 4, 1, 1',
  )
  expect(await rowsQuery).toEqual([
    { item: "a", sortKeyValues: { label: "A", score: null, id: "5" } },
  ])
  expect(query.toSQL()).toEqual(original)
})

test("takes a SQL fragment of a nested query that reads only the columns of that query", () => {
  const query = schema.item.orderBy("id").select(() => ({
    score: schema.item.take().get(other => sql(t.integer)`abs(${other.id})`),
  }))

  expect(() => withSortKeyValues(query)).not.toThrow()
})

test("takes an aggregate of a query in the rows of cte, which see no row of the outer query", () => {
  const peaks = cte(
    schema.item.select(() => ({
      peak: max(schema.item.count().expr()),
    })),
  )
  const query = schema.item.orderBy("id").select(() => ({
    peak: from(peaks).max("peak"),
  }))

  expect(() => withSortKeyValues(query)).not.toThrow()
})

test("accepts SQL in the join condition of a nested query that reads only its own columns, and rejects SQL that reads a joined column of the outer query", () => {
  const query = schema.item
    .leftJoin({ other: schema.item }, row => row.$joined.other.id.gt(row.id))
    .orderBy("id")
  const localQuery = query.select(() => ({
    exists: schema.item
      .join({ match: schema.item }, row => sql(t.boolean)`${row.$joined.match.id} = ${row.id}`)
      .exists(),
  }))
  const outerQuery = query.select(row => ({
    exists: schema.item
      .join({ match: schema.item }, () => sql(t.boolean)`max(${row.$joined.other.id}) > 0`)
      .exists(),
  }))

  expect(() => withSortKeyValues(localQuery)).not.toThrow()
  expect(getThrownError(() => withSortKeyValues(outerQuery))).toEqual(
    new Error(
      "withSortKeyValues requires many rows without distinct, distinctOn, grouping or possible aggregates",
    ),
  )
})

test("passes text as parameters with casts from the columns and keeps NULL visible to after", () => {
  const query = schema.item.orderBy(row => [row.score.isNull(), row.score, row.id])
  const anchor = createKeysetAnchor(query, { score: null, id: "1'::text" })
  expect(query.after(anchor).toSQL()).toEqual({
    text: 'SELECT FROM "item" AS "item" WHERE "item"."score" IS NULL AND "item"."id" > $1::integer ORDER BY "item"."score" IS NULL, "item"."score", "item"."id"',
    parameters: ["1'::text"],
  })
  expect(query.before(anchor).toSQL().parameters).toEqual(["1'::text"])
})

test("takes a joined column by the key of its field, with NULL only after leftJoin, and rejects another expression", () => {
  const query = schema.item
    .leftJoin({ parent: schema.item }, row => row.$joined.parent.id.eq(row.score))
    .select(row => ({
      parentId: row.$joined.parent.id,
      next: row.id.add(1),
    }))
    .orderBy("parentId", "id")
  const innerQuery = schema.item
    .join({ parent: schema.item }, row => row.$joined.parent.id.eq(row.score))
    .select(row => ({
      parentId: row.$joined.parent.id,
    }))
    .orderBy("parentId", "id")

  expect(withSortKeyValues(query).toSQL().text).toStartWith(
    'SELECT "item_2"."id" AS "parentId", "item"."id" + $1 AS "next", "item"."id" AS "$sort1" FROM',
  )
  expect(
    query.after(createKeysetAnchor(query, { parentId: null, id: "2" })).toSQL().text,
  ).toContain(' WHERE "item_2"."id" IS NULL AND "item"."id" > $2::integer ORDER BY')
  expect(getThrownError(() => createKeysetAnchor(innerQuery, { parentId: null, id: "2" }))).toEqual(
    new TypeError('Invalid sort value for column "parentId"'),
  )
  expect(getThrownError(() => withSortKeyValues(query.orderBy("next")))).toEqual(
    new Error(
      "withSortKeyValues sorts only by columns of tables, and by columns and counts that queries passed to from or unionAll select; sort key 3 of the query is another expression",
    ),
  )
})

test("selects a joined column once for the keys of two fields that the order names", () => {
  const query = schema.item
    .join({ parent: schema.item }, row => row.$joined.parent.id.eq(row.score))
    .select("id", row => ({
      parentId1: row.$joined.parent.id,
      parentId2: row.$joined.parent.id,
    }))
    .orderBy("parentId1", "parentId2", "id")

  expect(withSortKeyValues(query).toSQL().text).toBe(query.toSQL().text)
  expect(
    query.after(createKeysetAnchor(query, { parentId1: "1", parentId2: "2", id: "3" })).toSQL()
      .parameters,
  ).toEqual(["1", "2", "3"])
})

test("rejects malformed or mismatched values before compiling", () => {
  const query = schema.item.orderBy("id")
  const mismatched: Record<string, string | null>[] = [{}, { id: "1", other: null }]
  for (const values of mismatched) {
    expect(getThrownError(() => createKeysetAnchor(query, values))).toEqual(
      new TypeError("Expected the values of exactly the sort columns"),
    )
  }
  const invalid: Record<string, string | null>[] = [{ label: "1" }, { id: null }, { id: "a\0" }]
  for (const values of invalid) {
    expect(getThrownError(() => createKeysetAnchor(query, values))).toEqual(
      new TypeError('Invalid sort value for column "id"'),
    )
  }
})

test("rejects orders outside the keyset contract and projections that could change cardinality", () => {
  const sortedQuery = schema.item.orderBy("id")
  expect(getThrownError(() => withSortKeyValues(schema.item))).toEqual(
    new Error("withSortKeyValues requires an order of the query"),
  )
  for (const query of [
    schema.item.orderBy(row => row.score.isNull()),
    schema.item.orderBy(row => row.id.gt(1)),
  ]) {
    expect(getThrownError(() => withSortKeyValues(query))).toEqual(
      new Error(
        "withSortKeyValues sorts only by columns of tables, and by columns and counts that queries passed to from or unionAll select; sort key 1 of the query is another expression",
      ),
    )
  }
  for (const query of [
    sortedQuery.distinct(),
    sortedQuery.distinctOn("id"),
    sortedQuery.groupBy("id"),
    sortedQuery.select(() => ({
      n: count(),
    })),
  ]) {
    expect(getThrownError(() => withSortKeyValues(query))).toEqual(
      new Error(
        "withSortKeyValues requires many rows without distinct, distinctOn, grouping or possible aggregates",
      ),
    )
  }
})

describePostgres("PostgreSQL sort columns", ({ database, testTransaction }) => {
  const db = bindSchema(schema, database)
  test("keeps the original SQL values beside a custom read expression, a mapped NULL and an empty selection", async () => {
    await testTransaction(async () => {
      await database.script(
        "CREATE TABLE item (id integer, score integer, label text); INSERT INTO item VALUES (1, NULL, 'A'), (2, 0, 'B')",
      )
      const query = db.item.orderBy("label", "score", "id")
      const rowsQuery = withSortKeyValues(query.select("label", "score"))
      const expected = [
        { item: { label: "a", score: 0 }, sortKeyValues: { label: "A", score: null, id: "1" } },
        { item: { label: "b", score: 0 }, sortKeyValues: { label: "B", score: "0", id: "2" } },
      ]
      expect(await rowsQuery).toEqual(expected)
      expect(await db.$select({ rows: rowsQuery })).toEqual({ rows: expected })
      expect(
        await withSortKeyValues(query.after(createKeysetAnchor(query, expected[0]!.sortKeyValues))),
      ).toEqual([{ item: {}, sortKeyValues: expected[1]!.sortKeyValues }])
    })
  })
})
