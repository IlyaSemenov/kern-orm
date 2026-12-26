// A helper in place of one with other joins, which stays rejected with `strictNullChecks` alone, where the types of methods and functions hide the difference.

import { declareTable, defineHelper, from, TRUE } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
})
const field = declareTable("field", {
  id: t.uuid.primaryKey(),
})
const selectId = defineHelper(field, query => query.select("id"))
const joinForm = defineHelper(field, query => query.join({ form: from(form) }, TRUE).select("id"))

// @ts-expect-error The helper joins a source, so it does not apply to a query of one row.
export const joining: typeof selectId = joinForm

// @ts-expect-error The helper joins no source.
export const selecting: typeof joinForm = selectId
