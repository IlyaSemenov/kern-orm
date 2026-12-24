import { expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { sql } from "../expression/sql"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { defineHelper } from "./helper"
import type { SortKeyValues } from "./keyset"
import type { QueryResult } from "./rows"
import type { AnySelectQuery } from "./select"
import { from } from "./select"
import type { StateOf } from "./state"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
  publishedAt: t.timestamptz.nullable(),
})

const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
  position: t.integer,
})

const schema = defineSchema({ form, field }).$relations({
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

/** Result of executing query `Q`. */
type Executed<Q extends AnySelectQuery> = QueryResult<StateOf<Q>>

test("after and before take the values of columns, null of a nullable column, expressions, and queries of one value, and keep the type of the query", () => {
  const sorted = from(form).select("id", "name").orderBy("name", "id")

  expectTypeOf(sorted.after({ name: "Survey", id: 1 })).toEqualTypeOf(sorted)
  expectTypeOf(sorted.before({ name: "Survey", id: 1 })).toEqualTypeOf(sorted)
  sorted.after({ publishedAt: null, name: "Survey" })
  sorted.before({
    publishedAt: new Date(0),
    name: sql`'Survey'`,
    id: from(form).where({ name: "Survey" }).get("id"),
  })
  const values: SortKeyValues<typeof form> = { name: "Survey" }
  sorted.after(values)
})

test("after and before take a record among other properties, and the columns of the row of a parent query", () => {
  const record = { id: 1, name: "Survey", fields: [{ id: 2 }], total: 3n }
  from(form).orderBy("name", "id").after(record).before(record)

  const fields = schema.field.select("id", current => ({
    next: schema.field
      .where({ formId: current.formId })
      .orderBy("position", "id")
      .after(current)
      .take()
      .optional()
      .get("id"),
  }))
  expectTypeOf<Executed<typeof fields>>().toEqualTypeOf<
    { id: number; next: number | undefined }[]
  >()
})

test("after and before reject a value that the column does not take, null of a column that is not nullable, and values without a column", () => {
  const sorted = from(form).orderBy("name", "id")

  // @ts-expect-error The column takes text.
  sorted.after({ name: 1, id: 1 })
  // @ts-expect-error The column is not nullable.
  sorted.after({ name: null, id: 1 })
  // @ts-expect-error The table has no such column.
  sorted.before({ title: "Survey" })
  const other = { title: "Survey", count: 1 }
  // @ts-expect-error The values have no column of the table.
  sorted.before(other)
  // @ts-expect-error The values are an object.
  sorted.after("Survey")
  const name = from(form).orderBy("name").get("name")
  // @ts-expect-error A query of a value of another type is no value of the column.
  from(field).orderBy("position").after({ position: name })
})

test("after and before keep the binding of the query and the result of map", async () => {
  const names = db.form
    .select("id", "name")
    .orderBy("id")
    .map(row => row.name)
    .after({ id: 1 })
  expectTypeOf(await names).toEqualTypeOf<string[]>()

  const unbound = from(form).orderBy("id").before({ id: 1 })
  expectTypeOf(unbound.then).toEqualTypeOf<undefined>()

  const count = db.form.orderBy("id").before({ id: 1 }).count()
  expectTypeOf(await count).toEqualTypeOf<number>()
})

test("after and before make the record of a required relation nullable, as a filter does", () => {
  const fields = schema.field.select(row => ({
    form: row.form.select("name"),
    later: row.form.orderBy("id").after({ id: row.formId }).select("name"),
    name: row.form.orderBy("id").before({ id: 1 }).get("name"),
  }))

  expectTypeOf<Executed<typeof fields>>().toEqualTypeOf<
    {
      form: { name: string }
      later: { name: string } | null
      name: string | undefined
    }[]
  >()
})

test("after and before apply to a query of any table and in a helper, whose record of a required relation they make nullable", () => {
  const any: AnySelectQuery = from(form)
  any.orderBy("id").after({ id: 1 }).before({ name: "Survey" })

  const later = defineHelper(form, (query, id: number) => query.orderBy("id").after({ id }))
  const fields = schema.field.select(row => ({
    form: row.form.use(later, 1).select("name"),
  }))
  expectTypeOf<Executed<typeof fields>>().toEqualTypeOf<{ form: { name: string } | null }[]>()
})
