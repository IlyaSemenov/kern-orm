import { expectTypeOf, test } from "bun:test"

import type { WhereCallback, WhereCondition } from "../query/filters"
import { from } from "../query/select"
import { declareTable } from "../table/table"
import * as t from "../types"

import { count } from "./aggregates"
import type { Expression } from "./expression"
import { caseWhen } from "./functions"
import type { Predicate } from "./predicates"
import { and, not, or } from "./predicates"
import { param, sql } from "./sql"

const form = declareTable("form", {
  name: t.text,
  published: t.boolean,
  hint: t.text.nullable(),
})

test("and, or, and not combine objects of column values and expressions", () => {
  from(form).where(columns => or({ published: true }, columns.name.in(["Survey"])))
  from(form).where(or({ published: true }, and({ hint: null }, not({ name: "Draft" }))))
  from(form).where(not(and({ published: true }, or({ hint: null }, { name: "Draft" }))))
})

test("conditions take stored Booleans in expressions and scalar queries", () => {
  const forms = from(
    declareTable("form", {
      label: t.text.transformWithNull({ decode: text => text === "yes" }),
      published: t.boolean.transformWithNull({ decode: value => (value ? "yes" : "no") }),
    }),
  )
  forms.where(f => f.published)
  forms.where(forms.get("published"))
  forms.get(f => caseWhen(t.integer, [[f.published, 1]], 0))
  forms.get(() => count({ filter: forms.get("published") }))

  // @ts-expect-error PostgreSQL receives text in WHERE.
  forms.where(f => f.label)
  // @ts-expect-error The scalar query supplies text to WHERE.
  forms.where(forms.get("label"))
  // @ts-expect-error A Boolean decoder cannot turn SQL text into a CASE condition.
  forms.get(() => caseWhen(t.integer, [[forms.get("label"), 1]], 0))
  // @ts-expect-error An aggregate filter needs a SQL Boolean.
  forms.get(f => count({ filter: f.label }))
  // @ts-expect-error NOT takes a SQL Boolean.
  forms.get(f => not(f.label))
})

test("a final conversion keeps predicate eligibility when the base encoder takes another type", () => {
  const flag = t.boolean
    .transform({ decode: value => value, encode: (input: "yes" | "no") => input === "yes" })
    .transformWithNull({ decodeNull: () => false })
  const label = t.text
    .transform({ decode: value => value, encode: (input: boolean) => (input ? "yes" : "no") })
    .transformWithNull({ decodeNull: () => false })

  expectTypeOf(flag.encode).parameter(0).toEqualTypeOf<"yes" | "no">()
  expectTypeOf(label.encode).parameter(0).toEqualTypeOf<boolean>()
  not(param(flag, "yes"))
  // @ts-expect-error The Boolean input encodes a text parameter.
  not(param(label, true))
  const forms = from(
    declareTable("form", {
      flag,
      label,
    }),
  )
  forms.where(forms.get("flag"))
  // @ts-expect-error The scalar query supplies text to WHERE.
  forms.where(forms.get("label"))
})

test("objects of column values are checked against the table", () => {
  // @ts-expect-error Object keys are columns of the table.
  from(form).where(columns => or({ publshed: true }, columns.name.eq("Survey")))

  // @ts-expect-error Object values are typed by the column.
  from(form).where(or({ published: "yes" }, { name: "Survey" }))

  // @ts-expect-error Object keys of nested combinations are columns of the table.
  from(form).where(not(and({ published: true }, { nmae: "Draft" })))
})

test("and, or, and not are Boolean expressions without objects outside `where`", () => {
  const prebuilt = or(and(), not(and()))
  const predicate: Predicate = prebuilt
  from(form).where(predicate)
  from(form).where(sql`${prebuilt} OR TRUE`)
})

test("an instance of a class is an object of column values by its fields", () => {
  class PublishedFilter {
    published = true
  }

  from(form).where(new PublishedFilter())
  // @ts-expect-error A date has none of the columns of the table.
  from(form).where(new Date())
})

test("objects of column values need a table", () => {
  // @ts-expect-error An object of column values outside `where` needs the table.
  or({ anything: 1 })
})

test("annotated conditions compose", () => {
  const condition: WhereCondition<typeof form> = or({ published: true }, { hint: null })
  const filter: WhereCallback<typeof form> = columns => columns.name.eq("Draft")
  const negated = not(condition)
  const combined = and(condition, { name: "Draft" })
  from(form)
    .where(negated)
    .where(combined)
    .where(columns => or(filter(columns), condition))

  // @ts-expect-error Object keys combined with a condition are columns of its table.
  and(condition, { nmae: "Draft" })
})

test("and, or, and not are nullable when any operand is", () => {
  const value = param(t.integer, 1)
  const nullable = param(t.integer.nullable(), null)
  const required = value.eq(1)
  const optional = nullable.eq(1)
  expectTypeOf(and()).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(or()).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(and(required, required)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(or(required, required)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(not(required)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(and(required, optional)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(or(optional, required)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(not(optional)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(not(or(required, and(required, optional)))).toEqualTypeOf<
    Expression<boolean | null>
  >()
  expectTypeOf(and(optional, or())).toEqualTypeOf<Expression<boolean | null>>()
  const raw = sql`NULL`
  expectTypeOf(not(raw)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(and(required, raw)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(or(raw, required)).toEqualTypeOf<Expression<boolean | null>>()
  const nonNull = sql`TRUE`.assumeNotNull()
  expectTypeOf(not(nonNull)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(and(nonNull, optional)).toEqualTypeOf<Expression<boolean | null>>()
  const predicates: Predicate[] = []
  expectTypeOf(and(...predicates)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(or(...predicates)).toEqualTypeOf<Expression<boolean | null>>()
  // @ts-expect-error A nullable predicate does not become non-nullable from the expected result type.
  const result: Expression<boolean> = and(optional)
  void result
})

test("and, or, and not take a query of one Boolean value, nullable as its value or without its row", () => {
  const exists = from(form).exists()
  const some = from(form).some("published")
  expectTypeOf(not(exists)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(and(exists, some)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(or(from(form).get("published"))).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(not(from(form).get("published").optional())).toEqualTypeOf<
    Expression<boolean | null>
  >()
  from(form).where(exists)
  from(form).where(columns => or({ published: true }, not(exists), columns.name.eq("Survey")))
  from(form).where(and(exists, { hint: null }))

  // @ts-expect-error A query of records is not a condition.
  not(from(form))
  // @ts-expect-error A query of an array of values is not a condition.
  from(form).where(from(form).pluck("published"))
  // @ts-expect-error A query of a value other than a Boolean is not a condition.
  or(from(form).get("name"))
  // @ts-expect-error A copy of a query is not a query.
  and({ ...exists })
  // @ts-expect-error A copy of a query is not a query.
  from(form).where({ ...exists })
})

test("nullable predicates remain valid with an explicit table condition type", () => {
  const nullable = param(t.integer.nullable(), null)
  and<{ id?: number }>({ id: 1 }, nullable.eq(1))
  or<{ id?: number }>(nullable.eq(1), { id: 1 })
  not<{ id?: number }>(nullable.eq(1))
})
