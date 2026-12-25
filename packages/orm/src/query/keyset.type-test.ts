import { expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { TRUE } from "../expression/constants"
import { sql } from "../expression/sql"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { cte } from "./cte"
import { fixed } from "./fixed"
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

test("after and before take the values of selected fields, with null, and a record of the query", () => {
  const sorted = from(field)
    .join({ form: from(form) }, row => row.$joined.form.id.eq(row.formId))
    .select("id", row => ({
      formName: row.$joined.form.name,
      lowerName: row.$joined.form.name.lower(),
      forms: from(form).select("id"),
      fixed: fixed(true),
    }))
    .orderBy("formName", "id")

  expectTypeOf(sorted.after({ formName: "Survey", id: 1 })).toEqualTypeOf(sorted)
  sorted.before({ lowerName: null, formName: sql`'Survey'`, id: 1 })
  sorted.after({} as Executed<typeof sorted>[number])
  sorted.map(row => row.id).after({ formName: "Survey", id: 1 })
  // @ts-expect-error The field is text.
  sorted.after({ formName: 1, id: 1 })
  // @ts-expect-error The query has no such column or field.
  sorted.after({ formTitle: "Survey", id: 1 })
  // @ts-expect-error The type of a column applies to its key also where a field has it.
  sorted.select(row => ({ id: row.$joined.form.name })).after({ id: "Survey" })
})

test("after and before check the values of selected fields as those of columns", () => {
  const code = declareTable("code", {
    id: t.integer.primaryKey(),
    value: t.text.transformWithNull({
      decode: (value: string) => value.toUpperCase(),
      encode: (value: string) => value.toLowerCase(),
    }),
  })
  const sorted = from(field)
    .leftJoin({ code: from(code) }, row => row.$joined.code.id.eq(row.formId))
    .select("id", row => ({
      codeId: row.$joined.code.id,
      codeValue: row.$joined.code.value,
      toString: row.position,
    }))
    .orderBy("codeValue", "id")

  sorted.after({ codeValue: null, id: 1 })
  sorted.before({} as Executed<typeof sorted>[number])
  const byCodeId = sorted.orderBy("codeId")
  byCodeId.after({ codeId: from(form).take().get("id"), codeValue: "a", id: 1 })
  // @ts-expect-error The field is an integer.
  byCodeId.after({ codeId: sql(t.text)`'a'`, id: 1 })
  // @ts-expect-error The field is an integer.
  byCodeId.after({ codeId: from(form).take().get("name"), id: 1 })

  const isSorted: boolean = true
  const optional = from(field)
    .select("id", row => ({ ...(isSorted ? { sortId: row.formId } : undefined) }))
    .orderBy("id")
  optional.after({ id: 1, sortId: 2 })
  // @ts-expect-error The field is an integer.
  optional.after({ id: 1, sortId: "a" })

  const key: string = "label"
  const dynamic = from(form)
    .select(row => ({ [key]: row.name }))
    .orderBy("id")
  dynamic.after({ id: 1 })
  // @ts-expect-error The column is an integer.
  dynamic.after({ id: "1" })
})

test("after and before take a value that fits every column or field chosen by a condition", () => {
  const flag = Math.random() > 0.5
  const draft = declareTable("draft", {
    id: t.integer.primaryKey(),
    name: t.boolean,
  })
  const chosen = flag ? from(form) : from(draft)
  chosen.orderBy("id").after({ id: 1 })
  // @ts-expect-error A value of the column of only one table.
  chosen.orderBy("name", "id").after({ name: "Survey", id: 1 })

  const selected = from(form).select(row => ({
    text: flag ? row.name : row.name.lower(),
    mixed: flag ? row.name : row.id,
  }))
  selected.orderBy("text").after({ text: "Survey" })
  // @ts-expect-error A value of only the text field.
  selected.orderBy("mixed").after({ mixed: "Survey" })
  // @ts-expect-error A value of only the integer field.
  selected.orderBy("mixed").before({ mixed: 1 })

  const ids = cte(from(form).select("id"))
  const named = from(from(form).select("id", "name"))
  const replaced = from(field)
    .leftJoin({ rows: flag ? ids : named }, TRUE)
    .select(row => ({ name: row.position, ...row.$joined.rows }))
    .orderBy("name")
  // @ts-expect-error A value of the field of only one of the joined sources.
  replaced.after({ name: "Survey" })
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
