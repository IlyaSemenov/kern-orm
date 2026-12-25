import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { TRUE } from "../expression/constants"
import { caseWhen } from "../expression/functions"
import { or } from "../expression/predicates"
import { param, sql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { matches } from "./matches"
import { defineExpression } from "./reusable-expression"
import type { ResultOf } from "./select"
import { from } from "./select"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  published: t.boolean,
  hint: t.text.nullable(),
  settings: t.json.nullable(),
})

const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  label: t.text.nullable(),
})

const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
})

const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

describe("result", () => {
  test("is boolean of columns and values that are never NULL", () => {
    const query = db.form.select(form => ({
      value: matches(form, { name: "Survey", published: true }),
      isNull: matches(form, { hint: null }),
      empty: matches(form, {}),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      value: boolean
      isNull: boolean
      empty: boolean
    }>()
  })

  test("includes null of a nullable column, expression, or query", () => {
    const query = db.form.select(form => ({
      column: matches(form, { hint: "Optional" }),
      expression: matches(form, { name: form.hint }),
      query: matches(form, { name: form.fields.take().get("id") }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      column: boolean | null
      expression: boolean | null
      query: boolean | null
    }>()
  })

  test("includes null of a nullable column in one object of a union", () => {
    const values = null! as { hint: string } | { name: string }
    const query = from(form).select(form => ({
      value: matches(form, values),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: boolean | null }>()
  })

  test("includes null of a comparison with one of the columns chosen by a condition", () => {
    const flag = Math.random() > 0.5
    const note = declareTable("note", {
      text: t.text.nullable(),
      mapped: t.text.nullable().transformWithNull({ encodeNull: () => "none" }),
    })
    const query = from(note).select(note => ({
      value: matches({ text: flag ? note.text : note.mapped }, { text: null }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: boolean | null }>()
  })

  test("is the result of a custom eq", () => {
    const custom = declareTable("custom", {
      raw: t.text.withOperators({ eq: (_self, _value: string) => sql`NULL` }),
      nullable: t.text.withOperators({
        eq: (_self, _value: string) => param(t.boolean.nullable(), null),
      }),
      required: t.text.withOperators({
        eq: (_self, _value: string) => param(t.boolean, true),
      }),
    })
    const query = from(custom).select(custom => ({
      raw: matches(custom, { raw: "x" }),
      nullable: matches(custom, { nullable: "x" }),
      required: matches(custom, { required: "x" }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      raw: boolean | null
      nullable: boolean | null
      required: boolean
    }>()
  })

  test("combines with expressions in a reusable expression", () => {
    const isListed = defineExpression(db.form, (form, name: string) =>
      or(matches(form, { published: true }), form.name.eq(name)),
    )
    const query = db.form
      .where(form => isListed(form, "Survey"))
      .select(form => ({
        isListed: isListed(form, "Survey"),
        label: caseWhen(t.text, [[isListed(form, "Survey"), "yes"]], "no"),
      }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ isListed: boolean; label: string }>()
  })
})

describe("object of column values", () => {
  test("takes an object with optional values", () => {
    const filters: { name?: string; published?: boolean } = {}

    expectTypeOf(from(form).where(form => matches(form, filters))).not.toBeNever()
  })

  test("rejects a key that is not a column", () => {
    // @ts-expect-error A misspelled key beside a column.
    db.form.where(form => matches(form, { published: true, nmae: "Survey" }))

    // @ts-expect-error A misspelled key alone.
    db.form.where(form => matches(form, { nmae: "Survey" }))

    // @ts-expect-error A relation is not a column.
    db.form.where(form => matches(form, { fields: true }))
  })

  test("rejects a value that is not an operand of the eq of its column", () => {
    // @ts-expect-error The value of a Boolean column.
    db.form.where(form => matches(form, { published: 42 }))

    // @ts-expect-error `null` of a column that is not nullable.
    db.form.where(form => matches(form, { published: null }))

    // @ts-expect-error A JSON column has no `eq` operator, so it matches only `null`.
    from(form).where(form => matches(form, { settings: { theme: "dark" } }))

    from(form).where(form => matches(form, { settings: null }))
  })

  test("takes null that every column chosen by a condition takes, with its own eq or without", () => {
    const flag = Math.random() > 0.5
    const mapped = t.text.nullable().transformWithNull({ decodeNull: () => "none" })
    const note = declareTable("note", {
      text: t.text.nullable(),
      mapped,
      nullEq: mapped.withOperators({
        eq: (_self, _value: string | null) => param(t.boolean, true),
      }),
      numberEq: mapped.withOperators({
        eq: (_self, _value: number) => param(t.boolean, true),
      }),
    })

    from(note).where(note => matches({ value: flag ? note.mapped : note.nullEq }, { value: null }))
    // @ts-expect-error The own `eq` of the other column takes no `null`.
    from(note).where(note => matches({ value: flag ? note.text : note.numberEq }, { value: null }))
  })

  test("takes a value common to every candidate enum column", () => {
    const pet = declareTable("pet", {
      a: t.enum("a", ["same", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"]),
      b: t.enum("b", ["same", "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8"]),
      c: t.enum("c", ["same", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"]),
      d: t.enum("d", ["same", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"]),
      e: t.enum("e", ["same", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"]),
      f: t.enum("f", ["same", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"]),
      g: t.enum("g", ["same", "g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8"]),
      h: t.enum("h", ["same", "h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8"]),
    })
    const key = "a" as keyof typeof pet.columns

    from(pet).where(pet => matches({ value: pet[key] }, { value: "same" }))
    // @ts-expect-error A value of only one column.
    from(pet).where(pet => matches({ value: pet[key] }, { value: "a1" }))
  })

  test("takes a value that fits every column chosen by a condition", () => {
    const flag = Math.random() > 0.5

    from(form).where(form => matches({ text: flag ? form.name : form.hint }, { text: "Survey" }))
    // @ts-expect-error A value of only the text column.
    from(form).where(form => matches({ value: flag ? form.name : form.published }, { value: "no" }))
    from(form).where(form =>
      // @ts-expect-error A value of only the text column, also of a choice between objects.
      matches(flag ? { value: form.name } : { value: form.published }, { value: "no" }),
    )

    const draft = declareTable("draft", {
      name: t.boolean,
      published: t.boolean,
    })
    const joined = from(field).join({ source: flag ? from(form) : from(draft) }, TRUE)
    joined.where(field => matches(field.$joined.source, { published: true }))
    // @ts-expect-error A value of the column of only one table.
    joined.where(field => matches(field.$joined.source, { name: "Survey" }))
  })
})
