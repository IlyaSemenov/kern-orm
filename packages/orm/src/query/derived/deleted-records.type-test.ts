import { describe, expectTypeOf, test } from "bun:test"

import { many, one } from "../../schema/relation"
import { defineSchema } from "../../schema/schema"
import type { AnyTable } from "../../table/table"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { defineHelper } from "../helper"
import type { ResultOf } from "../select"
import { from } from "../select"

import type { OnlyDeleted } from "./deleted-records"
import { includeDeleted, onlyDeleted } from "./deleted-records"

declare const flag: boolean
declare const anyTable: AnyTable

const columns = {
  id: t.integer.primaryKey(),
  name: t.text,
  deletedAt: t.timestamptz.nullable(),
}
const form = declareTable("form", columns, { softDelete: "deletedAt" })
const field = declareTable("field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
})
const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

describe("includeDeleted and onlyDeleted", () => {
  test("keep the exact type of the query", () => {
    const records = schema.form.select("id")
    const row = schema.form.find(1).optional().select("name")
    const names = schema.form.pluck("name")

    expectTypeOf(records.use(includeDeleted)).toEqualTypeOf(records)
    expectTypeOf(records.use(onlyDeleted)).toEqualTypeOf(records)
    expectTypeOf(includeDeleted(row)).toEqualTypeOf(row)
    expectTypeOf(names.use(onlyDeleted)).toEqualTypeOf(names)
    expectTypeOf(records.use(query => (flag ? includeDeleted(query) : query))).toEqualTypeOf(
      records,
    )
  })

  test("apply to a union of queries of one kind of row", () => {
    const forms = schema.form.select("id")
    const either = flag ? forms.take() : forms.limit(20)

    expectTypeOf(onlyDeleted(either)).toEqualTypeOf(either)
    expectTypeOf(either.use(onlyDeleted)).toEqualTypeOf(either)
    expectTypeOf(either.use(includeDeleted)).toEqualTypeOf(either)
  })

  test("includeDeleted keeps the key for upsert", () => {
    schema.form.find(1).use(includeDeleted).upsert({ name: "Survey" })
    schema.form.use(includeDeleted).find(1).upsert({ name: "Survey", deletedAt: null })
  })

  test("onlyDeleted drops the key of find and findBy", () => {
    // @ts-expect-error The query has a filter besides the key.
    schema.form.find(1).use(onlyDeleted).upsert({ name: "Survey" })
    // @ts-expect-error The query has a filter besides the key.
    onlyDeleted(schema.form.findBy({ id: 1 })).upsert({ name: "Survey" })
    schema.form.find(1).use(onlyDeleted).update({ deletedAt: null })
    schema.form.find(1).use(onlyDeleted).delete({ hard: true })
  })

  test("apply in a helper and to a relation", () => {
    const deleted = defineHelper(form, onlyDeleted)
    const ids = schema.form.use(deleted).pluck("id")
    expectTypeOf<ResultOf<typeof ids>>().toEqualTypeOf<number>()

    schema.field.select(field => ({
      form: field.form.use(includeDeleted).select("name"),
    }))
  })

  test("reject a helper of onlyDeleted on a mutation, as one of where", () => {
    const deletedNames = defineHelper(form, forms => forms.use(onlyDeleted).select("name"))

    schema.form.use(deletedNames)
    // @ts-expect-error A mutation chooses its records before it.
    schema.form.find(1).delete().use(deletedNames)
  })

  test("reject a table without soft delete, or that may be without it", () => {
    const either = declareTable("form", columns, flag ? { softDelete: "deletedAt" } : undefined)

    // @ts-expect-error The table has no soft delete.
    schema.field.use(includeDeleted)
    // @ts-expect-error The table has no soft delete.
    schema.field.use(onlyDeleted)
    // @ts-expect-error The table has no soft delete.
    onlyDeleted(schema.field)
    // @ts-expect-error The table may have no soft delete.
    from(either).use(onlyDeleted)
    // @ts-expect-error The table has no soft delete.
    expectTypeOf<OnlyDeleted<typeof schema.field>>()
  })

  test("reject a table whose type does not tell whether it has soft delete", () => {
    // @ts-expect-error The table may have no soft delete.
    from(anyTable).use(includeDeleted)
    // @ts-expect-error The table may have no soft delete.
    from(anyTable).use(onlyDeleted)
  })

  test("apply to a query of a generic table with soft delete", () => {
    const countDeleted = <T extends typeof form>(table: T) => from(table).use(onlyDeleted).count()
    const countAll = <T extends typeof form>(table: T) => includeDeleted(from(table)).count()

    const deletedCount = countDeleted(form)
    expectTypeOf<ResultOf<typeof deletedCount>>().toEqualTypeOf<number>()
    const totalCount = countAll(form)
    expectTypeOf<ResultOf<typeof totalCount>>().toEqualTypeOf<number>()
  })
})
