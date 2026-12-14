import { expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { bindSchema, createDatabase, declareTable, defineSchema, many } from "kern-orm"
import * as t from "kern-orm/types"

import type { CursorPage } from "./cursor"
import { paginateByCursor } from "./cursor"

const list = declareTable("list", {
  id: t.integer,
})
const item = declareTable("item", {
  id: t.integer,
  listId: t.integer,
})
const schema = defineSchema({ list, item }).$relations({
  list: { items: many(item, { from: "id", to: "listId" }) },
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))
const config = { limit: 1 }

test("preserves mapped items, nested records, binding and required relations", () => {
  const query = db.item.orderBy("id").select("id")
  const pageQuery = paginateByCursor(query.map(row => row.id).map(String), config)
  expectTypeOf<Awaited<typeof pageQuery>>().toEqualTypeOf<CursorPage<string>>()
  const unboundQuery = paginateByCursor(
    schema.list.orderBy("id").select(row => ({
      items: row.items.pluck("id"),
    })),
    config,
  )
  expectTypeOf(unboundQuery.then).toBeUndefined()
  expectTypeOf(db.$execute(unboundQuery)).toEqualTypeOf<Promise<CursorPage<{ items: number[] }>>>()
  const nestedQuery = db.$select({ page: pageQuery })
  expectTypeOf<Awaited<typeof nestedQuery>>().toEqualTypeOf<{ page: CursorPage<string> }>()
  const other = bindSchema(defineSchema({ list, item }), db.$database)
  // @ts-expect-error The schema must have the selected relation.
  other.$execute(unboundQuery)
  const transformedQuery = query.transform(rows => rows)
  // @ts-expect-error No rows to paginate after a whole-result transform.
  paginateByCursor(transformedQuery, config)
  // @ts-expect-error Single-row queries cannot be paginated.
  paginateByCursor(query.take(), config)
  // @ts-expect-error A page size is required.
  paginateByCursor(query, {})
})
