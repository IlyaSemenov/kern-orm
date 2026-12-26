import { expectTypeOf, test } from "bun:test"

import { declareTable } from "../../table/table"
import * as t from "../../types"
import type { ResultOf } from "../select"
import { from } from "../select"

import { requireOrderedRows } from "./ordered-rows"
import type { RowWithSortKeyText } from "./sort-key-text"
import { toSortKeyValues, withSortKeyText } from "./sort-key-text"

const query = from(
  declareTable("item", {
    id: t.integer,
  }),
)
  .orderBy("id")
  .pluck("id")
  .map(String)

test("keeps mapped values and binding and gives operands of both keyset filters", () => {
  const rowsQuery = withSortKeyText(query.use(requireOrderedRows))
  expectTypeOf(rowsQuery.then).toBeUndefined()
  type Rows = ResultOf<typeof rowsQuery>
  expectTypeOf<Rows>().toEqualTypeOf<RowWithSortKeyText<string>[]>()
  const sortKeyText: Rows[number]["sortKeyText"] = { id: "1" }
  const values = toSortKeyValues(query, sortKeyText)
  expectTypeOf(query.after(values).before(values)).toEqualTypeOf(query)
  // @ts-expect-error Raw PostgreSQL text must go through toSortKeyValues.
  query.after(sortKeyText)
  // @ts-expect-error Raw PostgreSQL text must go through toSortKeyValues.
  query.before(sortKeyText)
  const item = declareTable("item", {
    id: t.integer,
  })
  const selected = from(item)
    .join({ parent: from(item) }, row => row.$joined.parent.id.eq(row.id))
    .select(row => ({
      parentId: row.$joined.parent.id,
    }))
    .orderBy("parentId")
  selected.after(toSortKeyValues(selected, { parentId: "1" }))
  // @ts-expect-error Raw PostgreSQL text must go through toSortKeyValues.
  selected.after(sortKeyText)
  // @ts-expect-error A query of one row has no list of sort values.
  withSortKeyText(query.take())
  // @ts-expect-error The selection is closed.
  rowsQuery.select("id")
  // @ts-expect-error Only PostgreSQL text and null are accepted.
  toSortKeyValues(query, { id: 1 })
})
