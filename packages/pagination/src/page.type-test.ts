import { expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { bindSchema, createDatabase, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"

import type { NumberedPage, NumberedPageWithTotal } from "./page"
import { paginateByPage } from "./page"

const schema = defineSchema({
  item: declareTable("item", {
    id: t.integer,
  }),
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))
const idsQuery = db.item.orderBy("id").pluck("id").map(String)

test("totals require a bound query and clamping requires totals", () => {
  const plainQuery = paginateByPage(idsQuery, { limit: 2 })
  expectTypeOf<Awaited<typeof plainQuery>>().toEqualTypeOf<NumberedPage<string>>()
  const counted = paginateByPage(idsQuery, { limit: 2, total: true })
  expectTypeOf<Awaited<typeof counted>>().toEqualTypeOf<NumberedPageWithTotal<string>>()
  const unboundQuery = paginateByPage(schema.item.orderBy("id").select("id"), { limit: 1 })
  expectTypeOf(unboundQuery.then).toBeUndefined()
  expectTypeOf(db.$execute(unboundQuery)).toEqualTypeOf<Promise<NumberedPage<{ id: number }>>>()
  // @ts-expect-error Clamping requires totals.
  paginateByPage(idsQuery, { limit: 1, clampPage: true })
  // @ts-expect-error Totals require a bound query.
  paginateByPage(schema.item, { limit: 1, total: true })
  // @ts-expect-error A query of one row cannot be paginated.
  paginateByPage(idsQuery.take(), { limit: 1 })
})
