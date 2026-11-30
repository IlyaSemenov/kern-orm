import { describe, expectTypeOf, test } from "bun:test"

import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { fixed } from "./fixed"
import type { ResultOf } from "./select"
import { from } from "./select"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  status: t.text.of<"draft" | "published">(),
})

const field = declareTable("field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
})

const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
})

const flag = Boolean(process.env.FLAG)

describe("value", () => {
  test("keeps a literal type of a primitive and leaves objects and arrays mutable", () => {
    expectTypeOf(fixed("none").value).toEqualTypeOf<"none">()
    expectTypeOf(fixed(1).value).toEqualTypeOf<1>()
    expectTypeOf(fixed(null).value).toEqualTypeOf<null>()
    expectTypeOf(fixed(undefined).value).toEqualTypeOf<undefined>()
    expectTypeOf(fixed({ a: 1 }).value).toEqualTypeOf<{ a: number }>()
    expectTypeOf(fixed([1, 2]).value).toEqualTypeOf<number[]>()
  })

  test("takes a value of any type", () => {
    const value = {} as unknown
    const anything = {} as any

    expectTypeOf(fixed(value).value).toEqualTypeOf<unknown>()
    expectTypeOf(fixed(anything).value).toBeAny()
  })
})

describe("selection", () => {
  test("types a field by the value", () => {
    const query = from(form).select(() => ({
      note: fixed("none"),
      map: fixed(new Map<string, number>()),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      note: "none"
      map: Map<string, number>
    }>()
  })

  test("types a field of a branch by the union of its values", () => {
    const query = from(form).select(columns => ({
      status: flag ? columns.status : fixed("unknown"),
      id: flag ? columns.id : fixed(null),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      status: "draft" | "published" | "unknown"
      id: number | null
    }>()
  })

  test("types a branch of a nested query", () => {
    const query = schema.form.select(columns => ({
      fields: flag ? columns.fields.select("id") : fixed([]),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ fields: { id: number }[] | never[] }>()
  })

  test("keeps fields when a later selection replaces them", () => {
    const query = from(form)
      .select(() => ({
        id: fixed("none"),
      }))
      .select("id")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: number }>()
  })
})

describe("beyond a selection", () => {
  test("rejects a fixed field where an expression is taken", () => {
    // @ts-expect-error A fixed field is not a value of a column.
    from(form).where({ id: fixed(1) })
    // @ts-expect-error A fixed field is not an operand.
    from(form).where(columns => columns.id.eq(fixed(1)))
    // @ts-expect-error A fixed field is not the value of a query.
    from(form).get(() => fixed(1))
    // @ts-expect-error A fixed field is not the value of a query.
    from(form).pluck(() => fixed(1))
    // @ts-expect-error A fixed field is not a condition.
    from(form).where(() => fixed(true))
    // @ts-expect-error A fixed field is not a sort key.
    from(form).orderBy(() => fixed(1))
  })
})
