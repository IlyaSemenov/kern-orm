// A choice between the rows of `cte` with different columns, which stays rejected with `strictNullChecks` alone, where the types of methods and functions hide the difference.

import { cte, declareTable, from, TRUE } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
})
const ids = cte(from(form).select("id"))
const names = cte(from(form).select("id", "name"))

export function chooseRows(withNames: boolean) {
  // @ts-expect-error Only one of them has the column "name".
  return from(withNames ? names : ids)
}

export function joinRows(withNames: boolean) {
  const rows = withNames ? names : ids
  // @ts-expect-error Only one of them has the column "name".
  return from(form).join({ rows }, TRUE)
}

export function joinObject(withNames: boolean) {
  const source = withNames ? { rows: names } : { rows: ids }
  // @ts-expect-error Only one of them has the column "name".
  return from(form).join(source, TRUE)
}
