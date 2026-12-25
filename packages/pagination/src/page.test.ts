import { expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { describePostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import {
  bindSchema,
  count,
  createDatabase,
  cte,
  declareTable,
  defineSchema,
  from,
  positionIn,
} from "kern-orm"
import * as t from "kern-orm/types"

import { paginateByPage } from "./page"

const item = declareTable("item", {
  id: t.integer,
  category: t.integer,
})
const schema = defineSchema({ item })
const query = schema.item.orderBy("id").pluck("id")
const config = { limit: 2 }
const totals = { limit: 2, total: true } as const

test("reads items and total in a single statement without lookahead or mapping the count", async () => {
  const { driver, statements } = createRecordingDriver({
    respond: () => ({ rows: [['[["3"],["4"]]', "5"]] }),
  })
  const db = bindSchema(schema, createDatabase({ driver }))
  const listQuery = db.item
    .orderBy("id")
    .pluck("id")
    .map(value => value * 10)
  const page = await paginateByPage(listQuery, totals, { page: 2 })
  expect(page).toEqual({
    items: [30, 40],
    limit: 2,
    page: 2,
    offset: 2,
    totalItems: 5,
    totalPages: 3,
    prevPage: 1,
    nextPage: 3,
  })
  expect(statements).toHaveLength(1)
  expect(statements[0]!.text).toContain("count(*)")
  expect(statements[0]!.parameters).toEqual(["2", "2"])
})

test("rejects invalid numbers and existing slices before execution", () => {
  for (const page of [0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(getThrownError(() => paginateByPage(query, config, { page }))).toEqual(
      new RangeError("page must be a positive safe integer"),
    )
  }
  expect(
    getThrownError(() => paginateByPage(query, config, { page: Number.MAX_SAFE_INTEGER })),
  ).toEqual(new RangeError("Page offset exceeds the safe integer range"))
  for (const slicedQuery of [query.offset(0), query.limit(2)]) {
    expect(getThrownError(() => paginateByPage(slicedQuery, config))).toEqual(
      new Error("Expected a query without limit, offset or a row lock"),
    )
  }
})

describePostgres("numbered pages", ({ database, useTestFixture, testTransaction }) => {
  const db = bindSchema(schema, database)
  const listQuery = db.item.orderBy("id").pluck("id")
  useTestFixture(() =>
    database.script(`
    CREATE TABLE item (id integer, category integer);
    INSERT INTO item SELECT i, i % 2 FROM generate_series(1, 5) AS i;
  `),
  )

  test("reads lazy first, middle, last and out-of-range pages without a count", async () => {
    await testTransaction(async () => {
      const firstQuery = paginateByPage(query, config)
      expect(await db.$execute(firstQuery)).toEqual({
        items: [1, 2],
        page: 1,
        limit: 2,
        offset: 0,
        prevPage: undefined,
        nextPage: 2,
      })
      const middleQuery = paginateByPage(listQuery, config, { page: 2 })
      expect(await middleQuery).toEqual({
        items: [3, 4],
        page: 2,
        limit: 2,
        offset: 2,
        prevPage: 1,
        nextPage: 3,
      })
      expect((await db.$select({ middle: middleQuery })).middle).toEqual(await middleQuery)
      expect(await paginateByPage(listQuery, config, { page: 3 })).toEqual({
        items: [5],
        page: 3,
        limit: 2,
        offset: 4,
        prevPage: 2,
        nextPage: undefined,
      })
      expect(await paginateByPage(listQuery, config, { page: 4 })).toEqual({
        items: [],
        page: 4,
        limit: 2,
        offset: 6,
        prevPage: 3,
        nextPage: undefined,
      })
    })
  })

  test("counts the whole filtered query and clamps only on request, including an empty list", async () => {
    await testTransaction(async () => {
      const filteredQuery = listQuery.where({ category: 1 }).map(String)
      expect(await paginateByPage(filteredQuery, totals, { page: 4 })).toEqual({
        items: [],
        limit: 2,
        page: 4,
        offset: 6,
        totalItems: 3,
        totalPages: 2,
        prevPage: 3,
        nextPage: undefined,
      })
      const clamped = { ...totals, clampPage: true }
      expect(await paginateByPage(filteredQuery, clamped, { page: 4 })).toEqual({
        items: ["5"],
        limit: 2,
        page: 2,
        offset: 2,
        totalItems: 3,
        totalPages: 2,
        prevPage: 1,
        nextPage: undefined,
      })
      expect(await paginateByPage(filteredQuery.none(), clamped, { page: 4 })).toEqual({
        items: [],
        limit: 2,
        page: 1,
        offset: 0,
        totalItems: 0,
        totalPages: 1,
        prevPage: undefined,
        nextPage: undefined,
      })
      expect(await filteredQuery).toEqual(["1", "3", "5"])
    })
  })

  test("reads and counts the rows of a common table expression", async () => {
    await testTransaction(async () => {
      const rows = cte(db.item.where({ category: 1 }).select("id"))
      const rowsQuery = from(rows)
        .where(row => row.id.lt(from(rows).max("id")))
        .orderBy("id")
        .pluck("id")
      const page = { items: [1, 3], page: 1, totalItems: 2 }

      expect(await paginateByPage(rowsQuery, totals)).toMatchObject(page)
      expect(
        await paginateByPage(rowsQuery, { ...totals, clampPage: true }, { page: 5 }),
      ).toMatchObject(page)
    })
  })

  test("counts items ordered by their position in a list", async () => {
    await testTransaction(async () => {
      const rankedQuery = db.item
        .orderBy(row => [positionIn(row.id, [4, 2, 5]), row.id])
        .pluck("id")
      const page = await paginateByPage(rankedQuery, totals, { page: 2 })
      expect(page.items).toEqual([5, 1])
      expect(page.totalItems).toBe(5)
    })
  })

  test("returns an aggregate per group and counts the groups for the total", async () => {
    await testTransaction(async () => {
      const groupsQuery = db.item
        .groupBy("category")
        .orderBy("category")
        .select("category", () => ({
          size: count(),
        }))
      const page = await paginateByPage(groupsQuery, { limit: 1, total: true }, { page: 2 })
      expect(page.items).toEqual([{ category: 1, size: 3 }])
      expect(page.totalItems).toBe(2)
      expect(page.totalPages).toBe(2)
    })
  })

  test("counts groups or distinct rows and honors the maximum page size", async () => {
    await testTransaction(async () => {
      const categoriesQuery = db.item.orderBy("category").pluck("category")
      for (const rowsQuery of [categoriesQuery.distinct(), categoriesQuery.groupBy("category")]) {
        expect(await paginateByPage(rowsQuery, { ...totals, maxLimit: 1 }, { limit: 3 })).toEqual({
          items: [0],
          limit: 1,
          page: 1,
          offset: 0,
          totalItems: 2,
          totalPages: 2,
          prevPage: undefined,
          nextPage: 2,
        })
      }
    })
  })

  test("paginates the first row of each category with distinctOn and counts the categories", async () => {
    await testTransaction(async () => {
      const highestIdsQuery = db.item
        .distinctOn("category")
        .orderBy("category", { id: "desc" })
        .pluck("id")
      const first = await paginateByPage(highestIdsQuery, { limit: 1 })
      expect(first.items).toEqual([4])
      expect(first.nextPage).toBe(2)
      const second = await paginateByPage(highestIdsQuery, { limit: 1, total: true }, { page: 2 })
      expect(second.items).toEqual([5])
      expect(second.totalItems).toBe(2)
      expect(second.totalPages).toBe(2)
      expect(second.nextPage).toBeUndefined()
    })
  })
})
