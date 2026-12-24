import { expectTypeOf, test } from "bun:test"

import { declareTable } from "../../table/table"
import * as t from "../../types"
import type { ResultOf } from "../select"
import { from } from "../select"

import { requireOrderedRows } from "./ordered-rows"
import type { RowWithSortKeyValues } from "./sort-key-values"
import { createKeysetAnchor, withSortKeyValues } from "./sort-key-values"

const query = from(
  declareTable("item", {
    id: t.integer,
  }),
)
  .orderBy("id")
  .pluck("id")
  .map(String)

test("keeps mapped values and binding and gives operands of both keyset filters", () => {
  const rowsQuery = withSortKeyValues(query.use(requireOrderedRows))
  expectTypeOf(rowsQuery.then).toBeUndefined()
  type Rows = ResultOf<typeof rowsQuery>
  expectTypeOf<Rows>().toEqualTypeOf<RowWithSortKeyValues<string>[]>()
  const sortKeyValues: Rows[number]["sortKeyValues"] = { id: "1" }
  const anchor = createKeysetAnchor(query, sortKeyValues)
  expectTypeOf(query.after(anchor).before(anchor)).toEqualTypeOf(query)
  // @ts-expect-error Raw PostgreSQL text must go through createKeysetAnchor.
  query.after(sortKeyValues)
  // @ts-expect-error Raw PostgreSQL text must go through createKeysetAnchor.
  query.before(sortKeyValues)
  // @ts-expect-error A query of one row has no list of sort values.
  withSortKeyValues(query.take())
  // @ts-expect-error The selection is closed.
  rowsQuery.select("id")
  // @ts-expect-error Only PostgreSQL text and null are accepted.
  createKeysetAnchor(query, { id: 1 })
})
