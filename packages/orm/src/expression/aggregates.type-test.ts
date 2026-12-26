import { describe, expectTypeOf, test } from "bun:test"

import { desc } from "../query/order"
import type { ResultOf } from "../query/select"
import { from } from "../query/select"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { avg, count, countDistinct, every, max, min, some, stringAgg, sum } from "./aggregates"
import { caseWhen, coalesce } from "./functions"
import { sql } from "./sql"

declare const flag: boolean

const scoreType = t.integer.transform({
  decode: value => ({ value }),
  encode: (score: { value: number }) => score.value,
})

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
})

const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  position: t.integer,
  label: t.text.nullable(),
  required: t.boolean,
  size: t.bigint,
  score: scoreType,
})

const schema = defineSchema({ form, field }).$relations({
  form: { fields: many(field, { from: "id", to: "formId" }) },
})

describe("the value of an aggregate function", () => {
  test("is a number of a count, and the value of the argument or null of another aggregate", () => {
    const query = from(field).select(field => ({
      total: count(),
      labelled: count(field.label),
      labels: countDistinct(field.label),
      first: min(field.position),
      last: max(field.label),
      positions: sum(field.position),
      sizes: sum(field.size),
      average: avg(field.position),
      allRequired: every(field.required),
      anyRequired: some(field.required),
      bestScore: max(field.score),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      total: number
      labelled: number
      labels: number
      first: number | null
      last: string | null
      positions: number | null
      sizes: bigint | null
      average: number | null
      allRequired: boolean | null
      anyRequired: boolean | null
      bestScore: { value: number } | null
    }>()
  })

  test("widens literals for sum, avg, and stringAgg but preserves them for max", () => {
    const task = declareTable("task", {
      level: t.integer.of<1 | 2>(),
      state: t.text.of<"open" | "closed">(),
      weight: t.integer.of<1 | 2>().transformWithNull({ decodeNull: () => "none" as const }),
    })
    const selection = from(task).select(task => ({
      total: sum(task.level),
      filtered: sum(task.level, { filter: task.level.gt(1) }),
      average: avg(task.level),
      states: stringAgg(task.state, ", "),
      weight: sum(task.weight),
      totalWeight: coalesce(sum(task.weight), 0),
      highest: max(task.level),
      isLarge: sum(task.level).gt(10),
    }))

    expectTypeOf<ResultOf<typeof selection>>().toEqualTypeOf<{
      total: number | null
      filtered: number | null
      average: number | null
      states: string | null
      weight: number | "none"
      totalWeight: number
      highest: 1 | 2 | null
      isLarge: boolean | null
    }>()

    const groups = from(task)
      .groupBy("state")
      .select("state", task => ({
        total: sum(task.level),
        weight: sum(task.weight),
        highest: max(task.level),
      }))

    expectTypeOf<ResultOf<typeof groups>>().toEqualTypeOf<{
      state: "open" | "closed"
      total: number
      weight: number
      highest: 1 | 2
    }>()
  })

  test("widens a literal that also stands for NULL", () => {
    const task = declareTable("task", {
      state: t.text,
      weight: t.integer.of<1>().transformWithNull({ decodeNull: () => 1 as const }),
    })
    const selection = from(task).select(task => ({
      total: sum(task.weight),
      filtered: avg(task.weight, { filter: task.state.eq("open") }),
    }))
    const groups = from(task)
      .groupBy("state")
      .select(task => ({
        total: sum(task.weight),
      }))

    expectTypeOf<ResultOf<typeof selection>>().toEqualTypeOf<{ total: number; filtered: number }>()
    expectTypeOf<ResultOf<typeof groups>>().toEqualTypeOf<{ total: number }>()
  })

  test("keeps the value of NULL of each operand that a condition chooses", () => {
    const task = declareTable("task", {
      state: t.text,
      level: t.integer.of<1 | 2>(),
      weight: t.integer
        .nullable()
        .of<1 | 2>()
        .transformWithNull({ decodeNull: () => "none" as const }),
    })

    const selection = from(task).select(task => ({
      total: sum(flag ? task.level : task.weight),
    }))
    from(task).select(task => ({
      total: coalesce(sum(flag ? task.level : task.weight), 0),
    }))
    const before = from(task)
      .groupBy("state")
      .select(task => ({
        total: sum(flag ? task.level : task.weight),
      }))
    const after = selection.groupBy("state")

    expectTypeOf<ResultOf<typeof selection>>().toEqualTypeOf<{ total: number | "none" | null }>()
    expectTypeOf<ResultOf<typeof before>>().toEqualTypeOf<{ total: number | "none" }>()
    expectTypeOf<ResultOf<typeof after>>().toEqualTypeOf<{ total: number | "none" }>()
  })

  test("of a query of one value is the value of the query or null", () => {
    const query = schema.form.select(form => ({
      most: max(form.fields.count()),
      labels: count(form.fields.max("label")),
      longest: max(form.fields.max(field => field.label.length())),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      most: number | null
      labels: number
      longest: number | null
    }>()
  })

  test("removes null with coalesce", () => {
    const query = from(field).select(field => ({
      positions: coalesce(sum(field.position), 0),
      last: coalesce(max(field.label), field.label),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      positions: number
      last: string | null
    }>()
  })
})

describe("the expression of an aggregate function", () => {
  test("has the operators of its type", () => {
    from(field).select(field => ({
      positive: sum(field.position).gt(0),
      several: count().gt(1),
      text: max(field.label).like("a%"),
      missing: max(field.position).isNull(),
    }))

    from(field).select(field => ({
      // @ts-expect-error `integer` has no `like`.
      text: max(field.position).like("a%"),
    }))
    from(field).select(field => ({
      // @ts-expect-error `integer` takes a number.
      positive: sum(field.position).gt("0"),
    }))
    const task = declareTable("task", {
      priority: t.integer.transformWithNull({
        encode: (value: "high" | "low") => (value === "high" ? 2 : 1),
      }),
    })
    from(task).select(task => ({
      // @ts-expect-error The encoder takes only "high" and "low".
      positive: sum(task.priority).gt("medium"),
    }))
    from(field).select(() => ({
      // @ts-expect-error A count takes a number.
      several: count().gt("1"),
    }))
  })

  test("is a selected field, a sort key by its value, and a value of caseWhen and of its condition", () => {
    const query = from(field)
      .select(field => ({
        total: count(),
        size: caseWhen(t.text, [[count().gt(10), "large"]], "small"),
        last: caseWhen(t.integer, [[count().gt(1), max(field.position)]], 0),
      }))
      .orderBy((_field, selected) => selected.total)

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      total: number
      size: string
      last: number | null
    }>()
  })
})

describe("the argument of an aggregate function", () => {
  test("is an expression with a type or a query of one value", () => {
    from(field).select(field => ({
      fragment: max(sql(t.integer)`${field.position} + 1`),
    }))

    // @ts-expect-error A plain value has no type to decode the value.
    max(1)
    // @ts-expect-error A column key is not an expression.
    max("position")
    // @ts-expect-error A fragment without a type does not decode the value.
    max(sql`1`)
    count(sql`1`)
    countDistinct(sql`1`)
    // @ts-expect-error A query of rows `many` has no value.
    max(from(field).pluck("position"))
    // @ts-expect-error A query of records has no value.
    max(from(field).select("position").take())
    // @ts-expect-error `undefined` would count the rows silently.
    count(undefined)
    // @ts-expect-error countDistinct takes a value to compare.
    countDistinct()
    // @ts-expect-error max takes a value.
    max()
  })
})

describe("the options of an aggregate function", () => {
  test("take a Boolean condition, an expression or a query of one value, and the order of stringAgg", () => {
    const query = from(field).select(field => ({
      required: count({ filter: field.required }),
      labels: countDistinct(field.label, { filter: field.required }),
      last: max(field.position, { filter: field.label.isNull() }),
      joined: stringAgg(field.label, ", "),
      ordered: stringAgg(field.label, ", ", {
        orderBy: [desc(field.position), field.id],
        filter: field.required,
      }),
    }))
    schema.form.select(form => ({
      withFields: count({ filter: form.fields.exists() }),
      names: stringAgg(form.name, ", ", { orderBy: form.fields.count() }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      required: number
      labels: number
      last: number | null
      joined: string | null
      ordered: string | null
    }>()
  })

  test("reject a condition that is not Boolean, an object of column values, and an option of another function", () => {
    from(field).select(field => ({
      // @ts-expect-error A condition is Boolean.
      total: count({ filter: field.position }),
    }))
    from(field).select(() => ({
      // @ts-expect-error An object of column values has no table to be checked against here.
      total: count({ filter: { required: true } }),
    }))
    from(field).select(field => ({
      // @ts-expect-error Only stringAgg takes an order.
      last: max(field.position, { orderBy: field.id }),
    }))
    from(field).select(field => ({
      // @ts-expect-error stringAgg takes a delimiter before its options.
      labels: stringAgg(field.label, { orderBy: field.id }),
    }))
    // @ts-expect-error An object of column values is not the options of count.
    count({ required: true })
  })
})
