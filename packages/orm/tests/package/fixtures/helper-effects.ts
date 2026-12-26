// A helper in place of one with a different effect, which stays rejected with `strictNullChecks` alone, where the types of methods and functions hide the difference.

import { declareTable, defineHelper, from, sum, TRUE } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
})
const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  score: t.integer,
})
const selectId = defineHelper(field, query => query.select("id"))
const joinForm = defineHelper(field, query => query.join({ form: from(form) }, TRUE).select("id"))

// @ts-expect-error The helper joins a source, so it does not apply to a query of one row.
export const joining: typeof selectId = joinForm

// @ts-expect-error The helper joins no source.
export const selecting: typeof joinForm = selectId

const keep = defineHelper(field, query => query)
const maybeSelectId = defineHelper(field, (query, select: boolean) =>
  select ? query.select("id") : query,
)
const keepWithFlag = defineHelper(field, (query, _select: boolean) => query)

// @ts-expect-error The helper selects no field.
export const keeping: typeof selectId = keep

// @ts-expect-error The helper selects a field, so an insert returns a record with it.
export const returning: typeof keep = selectId

// @ts-expect-error A branch of the helper selects a field.
export const branching: typeof keepWithFlag = maybeSelectId

const pluckTotal = defineHelper(field, query => query.pluck(row => sum(row.score)))
const pluckPartial = defineHelper(field, query =>
  query.pluck(row => sum(row.score, { filter: row.score.gt(0) })),
)

// @ts-expect-error A group without rows that pass the filter has no value.
export const totaling: typeof pluckTotal = pluckPartial
