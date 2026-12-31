import { describe, expectTypeOf, test } from "bun:test"

import type { JsonNull } from "kern-db"
import { createDatabase, jsonNull } from "kern-db"
import * as dbTypes from "kern-db/types"

import { bindSchema } from "../execution/db"
import type { ResultOf } from "../query/select"
import { from } from "../query/select"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import { min } from "./aggregates"
import { assumeNotNull, caseWhen, cast, coalesce, greatest, least, positionIn } from "./functions"
import { orderingOperators } from "./operators/ordering"
import { and, or } from "./predicates"
import { param, sql } from "./sql"

const scoreType = t.integer.transform({
  decode: value => ({ value }),
  encode: (score: { value: number }) => score.value,
})

const kindType = t.enum("kind", ["a", "b"])

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  hint: t.text.nullable(),
  position: t.integer,
  limit: t.integer.nullable(),
  size: t.bigint,
  score: scoreType.nullable(),
  publishedAt: t.timestamptz.nullable(),
  settings: t.jsonb,
  kind: kindType.nullable(),
  tags: t.array(t.text).nullable(),
})

const field = declareTable("field", {
  formId: t.uuid,
  label: t.text.nullable(),
  position: t.integer,
})

const schema = defineSchema({ form, field }).$relations({
  form: { fields: many(field, { from: "id", to: "formId" }) },
  field: { form: one(form, { from: "formId", to: "id", required: true }) },
})

describe("the value of a function", () => {
  test("is NULL only when every operand can be", () => {
    const query = from(form).select(form => ({
      value: coalesce(form.limit, 0),
      nullableBeforeColumn: greatest(form.limit, form.position),
      columnBeforeNullable: least(form.position, form.limit),
      rawFallback: coalesce(form.limit, sql`NULL`),
      nonNullRawFallback: coalesce(form.publishedAt, sql`now()`.assumeNotNull()),
      rawAfterRequired: coalesce(form.position, sql`NULL`),
      nullableColumns: coalesce(form.limit, form.limit),
      nullableColumnAlone: coalesce(form.limit),
      columnAlone: coalesce(form.position),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      value: number
      nullableBeforeColumn: number
      columnBeforeNullable: number
      rawFallback: number | null
      nonNullRawFallback: string
      rawAfterRequired: number
      nullableColumns: number | null
      nullableColumnAlone: number | null
      columnAlone: number
    }>()
  })

  test("takes the values that the type of the first operand encodes", () => {
    const query = from(form).select(form => ({
      score: coalesce(form.score, { value: 0 }),
      publishedAt: coalesce(form.publishedAt, new Date()),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      score: { value: number }
      publishedAt: string
    }>()
  })

  test("is not NULL after a plain value of a union of literals", () => {
    const query = from(form).select(form => ({
      kind: coalesce(form.kind, "a"),
      largest: greatest(form.kind, "b", "a"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      kind: "a" | "b"
      largest: "a" | "b"
    }>()
  })

  test("may be NULL after a plain array, which a `const` operand cannot be", () => {
    const query = from(form).select(form => ({
      tags: coalesce(form.tags, ["a"]),
      typed: coalesce(form.tags, param(t.array(t.text), ["a"])),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      tags: string[] | null
      typed: string[]
    }>()
  })

  test("may be NULL when the following operands are an array, which may be empty", () => {
    const fallbacks: number[] = []
    const query = from(form).select(form => ({
      value: coalesce(form.limit, ...fallbacks),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number | null }>()
  })
})

describe("queries as operands", () => {
  test("an aggregate gives the type of the result, and is NULL without values", () => {
    const query = schema.form.select(form => ({
      value: coalesce(form.fields.max("position"), 0),
      nullable: coalesce(form.fields.max("position")),
      count: greatest(form.fields.count(), form.position),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      value: number
      nullable: number | null
      count: number
    }>()
  })

  test("a query is NULL without its row, unless a required relation guarantees it", () => {
    const query = schema.field.select(field => ({
      missing: coalesce(from(form).where({ name: "x" }).take().get("name")),
      guaranteed: coalesce(field.form.get("name")),
      fallback: coalesce(from(form).where({ name: "x" }).take().get("name"), field.label, ""),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      missing: string | null
      guaranteed: string
      fallback: string
    }>()
  })

  test("a later query of the values of the first operand is an operand", () => {
    const query = schema.form.select(form => ({
      value: greatest(form.position, form.fields.max("position")),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number }>()
  })
})

describe("the result of a function", () => {
  test("has the operators of the type of the first operand", () => {
    from(form).where(form => coalesce(form.name, "x").like("a%"))
    from(form).where(form => greatest(form.position, form.limit).gt(3))
    schema.form.where(form => coalesce(form.fields.max("position"), 0).gt(3))
    schema.form.where(form => coalesce(form.fields.count(), 0).gt(3))

    // @ts-expect-error `uuid` has no `like`.
    from(form).where(form => coalesce(form.id, "x").like("a%"))
  })

  test("compares with the values that the type of the first operand encodes", () => {
    from(form).where(form => coalesce(form.publishedAt, new Date()).lt(new Date()))

    // @ts-expect-error The type of the first operand takes a number.
    from(form).where(form => coalesce(form.position, 0).gt("3"))
  })

  test("is a condition when its value is Boolean", () => {
    schema.form.where(form =>
      coalesce(
        form.fields.some(field => field.position.gt(1)),
        false,
      ),
    )
  })

  test("sorts and aggregates", () => {
    from(form).orderBy(form => coalesce(form.limit, 0))
    const query = from(form).max(form => coalesce(form.limit, 0))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<number | null>()
  })

  test("nests in another function", () => {
    const query = schema.form.select(form => ({
      value: greatest(coalesce(form.fields.max("position"), 0), coalesce(form.limit, 0)),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number }>()
  })

  test("is the value of a column of an update", () => {
    const db = bindSchema(
      schema,
      createDatabase({
        driver: {
          execute: () => Promise.reject(new Error("unused")),
          executeScript: () => Promise.reject(new Error("unused")),
          acquire: () => Promise.reject(new Error("unused")),
          close: () => Promise.resolve(),
          listen() {
            throw new Error("unused")
          },
        },
      }),
    )

    db.form.where({ name: "x" }).update(form => ({
      position: coalesce(form.limit, 0),
    }))
  })
})

describe("rejected operands", () => {
  test("the first operand has a type", () => {
    // @ts-expect-error A plain value has no type to decode the result.
    coalesce(0, 1)
    // @ts-expect-error A fragment without a type does not decode the result.
    coalesce(sql`1`, 1)

    coalesce(sql(t.integer)`1`, sql`1`)
  })

  test("the following operands have the values of the first operand", () => {
    // @ts-expect-error The type of the first operand takes a number.
    from(form).select(form => ({ value: coalesce(form.limit, "0") }))
    // @ts-expect-error The first operand has number values.
    from(form).select(form => ({ value: greatest(form.position, form.name) }))
    // @ts-expect-error A `bigint` has other values than a `number`.
    from(form).select(form => ({ value: greatest(form.position, form.size) }))
    // @ts-expect-error A plain `null` has no effect.
    from(form).select(form => ({ value: coalesce(form.limit, null) }))
    // @ts-expect-error A plain `undefined` has no value.
    from(form).select(form => ({ value: coalesce(form.limit, undefined) }))
  })

  test("a value fits every first operand chosen by a condition", () => {
    const flag = Math.random() > 0.5

    from(form).select(form => ({ value: coalesce(flag ? form.hint : form.name, "") }))
    // @ts-expect-error A value of only the text column.
    from(form).select(form => ({ value: coalesce(flag ? form.hint : form.limit, "") }))
    // @ts-expect-error A value of only the text column.
    from(form).orderBy(form => positionIn(flag ? form.name : form.position, ["a"]))
    const chosen = from(form).get(form => (flag ? form.name : form.position))
    // @ts-expect-error A value of only the text column, also of a query of one value.
    coalesce(chosen, "")
    // @ts-expect-error A value of only the text column, also of a query of a key chosen by a condition.
    coalesce(from(form).get(flag ? "name" : "position"), "")
    const mapped = sql(t.text.nullable().transformWithNull({ encodeNull: () => "none" }))`NULL`
    // @ts-expect-error A plain `null` has no effect on the column without a conversion of it.
    from(form).select(form => ({ value: coalesce(flag ? mapped : form.hint, null) }))
    // @ts-expect-error A value of only the text column, also of the result of a function.
    from(form).where(form => assumeNotNull(flag ? form.name : form.position).eq("a"))
  })

  test("a query is of one value", () => {
    // @ts-expect-error A query of rows `many` has no value.
    coalesce(from(form).pluck("position"), 0)
    // @ts-expect-error A query of records has no value.
    coalesce(from(form).select("position").take(), 0)
    // @ts-expect-error A query of rows `many` has no value.
    from(form).select(form => ({ value: coalesce(form.limit, from(form).pluck("position")) }))
  })
})

describe("positionIn", () => {
  test("is an integer, which may be NULL", () => {
    const query = from(form).select(form => ({
      position: positionIn(form.position, [2, 1]),
      next: positionIn(form.id, ["a"]).add(1),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      position: number | null
      next: number | null
    }>()
  })

  test("takes a list of the values that the type of the first operand encodes", () => {
    const kinds = ["b", "a"] as const

    from(form).orderBy(form => positionIn(form.kind, kinds))
    from(form).orderBy(form => positionIn(form.kind, ["b", null]))
    from(form).orderBy(form => positionIn(form.score, [{ value: 1 }]))
    from(form).orderBy(form => positionIn(form.publishedAt, [new Date(), "2026-01-01"]))
    schema.form.orderBy(form => positionIn(form.fields.max("position"), [2, 1]))

    // @ts-expect-error The enum has no such value.
    from(form).orderBy(form => positionIn(form.kind, ["c"]))
    // @ts-expect-error The column is never NULL.
    from(form).orderBy(form => positionIn(form.name, ["a", null]))
    // @ts-expect-error An expression is not a value.
    from(form).orderBy(form => positionIn(form.name, [form.hint]))
    // @ts-expect-error A query is not an array.
    from(form).orderBy(form => positionIn(form.name, from(form).pluck("name")))
  })

  test("takes a value of a type with SQL =", () => {
    // @ts-expect-error A fragment without a type does not encode the values.
    positionIn(sql`1`, [1])
    // @ts-expect-error PostgreSQL has no `=` of `json`.
    positionIn(sql(t.json)`'1'`, [1])
  })
})

describe("assumeNotNull", () => {
  test("leaves null out of the values of select, pluck, and get", () => {
    const base = from(form).where(form => form.hint.isNotNull())
    const selected = base.select(form => ({
      hint: assumeNotNull(form.hint),
      name: assumeNotNull(form.name),
      kind: assumeNotNull(form.kind),
      tags: assumeNotNull(form.tags),
      score: assumeNotNull(form.score),
    }))
    const values = base.pluck(form => assumeNotNull(form.hint))
    const value = base.get(form => assumeNotNull(form.hint))

    expectTypeOf<ResultOf<typeof selected>>().toEqualTypeOf<{
      hint: string
      name: string
      kind: "a" | "b"
      tags: string[]
      score: { value: number }
    }>()
    expectTypeOf<ResultOf<typeof values>>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof value>>().toEqualTypeOf<string>()
  })

  test("keeps the operators of the type, whose results are NULL only when another operand can be", () => {
    const query = from(form).select(form => ({
      equal: assumeNotNull(form.limit).eq(1),
      sum: assumeNotNull(form.limit).add(1),
      comparison: assumeNotNull(form.limit.gt(1)),
      nullableOperand: assumeNotNull(form.limit).eq(form.limit),
      fallback: coalesce(form.hint, assumeNotNull(form.hint)),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      equal: boolean
      sum: number
      comparison: boolean
      nullableOperand: boolean | null
      fallback: string
    }>()
    // @ts-expect-error `integer` takes a number.
    from(form).where(form => assumeNotNull(form.limit).eq("1"))
  })

  test("takes the expression of a query of one value", () => {
    const query = schema.form.select(form => ({
      value: assumeNotNull(form.fields.max("position").expr()),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number }>()
  })

  test("takes an aggregate of a group", () => {
    const base = from(form).where(form => form.limit.isNotNull())
    const before = base.groupBy("name").pluck(form => assumeNotNull(min(form.limit)))
    const after = base.pluck(form => assumeNotNull(min(form.limit))).groupBy("name")

    expectTypeOf<ResultOf<typeof before>>().toEqualTypeOf<number>()
    expectTypeOf<ResultOf<typeof after>>().toEqualTypeOf<number>()
  })

  test("sets a column that is not nullable", () => {
    const hints = from(form).take().get("hint")

    // @ts-expect-error The column is nullable.
    from(form).update(form => ({ name: form.hint }))
    from(form).update(form => ({ name: assumeNotNull(form.hint) }))
    from(form).update({ name: assumeNotNull(hints.expr()) })
  })

  test("takes only an expression with a type", () => {
    // @ts-expect-error A fragment without a type has a method instead.
    assumeNotNull(sql`1`)
    // @ts-expect-error A query of one value gives its expression by `expr`.
    assumeNotNull(from(form).get("hint"))
    // @ts-expect-error A plain value is not an expression.
    assumeNotNull("a")
  })
})

describe("cast", () => {
  test("has the values of its type, and is NULL when a value of an ordered type can be", () => {
    const query = schema.form.select(form => ({
      number: cast(form.position, t.bigint),
      nullableNumber: cast(form.limit, t.bigint),
      text: cast(form.name, scoreType),
      date: cast(form.publishedAt, t.date),
      enum: cast(form.kind, t.text),
      count: cast(form.fields.count(), t.text),
      aggregate: cast(form.fields.max("position"), t.text),
      ofNullable: cast(form.position, t.text.nullable()),
      mapped: cast(
        form.limit,
        t.text.nullable().transformWithNull({ decodeNull: () => undefined }),
      ),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      number: bigint
      nullableNumber: bigint | null
      text: { value: number }
      date: string | null
      enum: string | null
      count: string
      aggregate: string | null
      ofNullable: string
      mapped: string | undefined
    }>()
  })

  test("may be NULL for other values, which may hold a JSON null value", () => {
    const payload = t.jsonbWithJsonNull.of<number | JsonNull>()
    const job = from(
      declareTable("job", {
        payload,
        converted: payload.transform({ decode: value => (value === jsonNull ? 0 : value) }),
        bare: defineType(payload),
        ordered: payload
          .withOperators(orderingOperators)
          .transform({ decode: value => (value === jsonNull ? 0 : value) }),
        orderedDbType: defineType(dbTypes.jsonbWithJsonNull)
          .of<number | JsonNull>()
          .withOperators(orderingOperators),
        attempts: t.integer,
        settings: t.jsonb.of<{ limit: number }>(),
        done: t.boolean,
      }),
    )
    const query = job.select(row => ({
      payload: cast(row.payload, t.integer),
      converted: cast(row.converted, t.integer),
      query: cast(job.take().get("converted"), t.integer),
      bare: cast(row.bare, t.integer),
      ordered: cast(row.ordered, t.integer),
      orderedDbType: cast(row.orderedDbType, t.integer),
      property: cast(row.settings.get("limit"), t.integer),
      text: cast(row.settings.getText("limit"), t.integer),
      boolean: cast(row.done, t.integer),
      fragment: cast(sql`'null'::jsonb`.assumeNotNull(), t.integer),
      chosenOrdered: cast(Math.random() > 0.5 ? row.ordered : row.attempts, t.integer),
      chosen: cast(Math.random() > 0.5 ? row.converted : sql(t.integer)`1`, t.integer),
      assumed: assumeNotNull(cast(row.done, t.integer)),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      payload: number | null
      converted: number | null
      query: number | null
      bare: number | null
      ordered: number | null
      orderedDbType: number | null
      property: number | null
      text: number | null
      boolean: number | null
      fragment: number | null
      chosenOrdered: number | null
      chosen: number | null
      assumed: number
    }>()
  })

  test("has the operators of its type and takes the values that it encodes", () => {
    from(form).where(form => cast(form.name, t.integer).gt(3))
    from(form).where(form => cast(form.position, t.text).like("1%"))
    from(form).where(form => cast(form.name, t.timestamptz).lt(new Date()))
    from(form).select(form => ({
      total: form.size.add(cast(form.position, t.bigint)),
    }))

    // @ts-expect-error `integer` has no `like`.
    from(form).where(form => cast(form.name, t.integer).like("1%"))
  })

  test("rejects a plain value, a query of many rows, and a value other than a type", () => {
    // @ts-expect-error `param` takes a plain value.
    cast("5", t.integer)
    // @ts-expect-error A query of many rows is not a value.
    cast(from(field).pluck("position"), t.text)
    // @ts-expect-error A column is not a type.
    from(form).select(form => ({ value: cast(form.position, form.name) }))
  })
})

describe("caseWhen", () => {
  test("is NULL when no branch holds, unless it has a fallback", () => {
    const query = from(form).select(form => ({
      fallback: caseWhen(t.integer, [[form.name.eq("x"), 1]], 0),
      noFallback: caseWhen(t.integer, [[form.name.eq("x"), 1]]),
      noBranches: caseWhen(t.integer, []),
      onlyFallback: caseWhen(t.integer, [], 0),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      fallback: number
      noFallback: number | null
      noBranches: number | null
      onlyFallback: number
    }>()
  })

  test("is NULL when the value of a branch or of the fallback can be", () => {
    const query = from(form).select(form => ({
      nullBranch: caseWhen(t.integer, [[form.name.eq("x"), null]], 0),
      nullFallback: caseWhen(t.integer, [[form.name.eq("x"), 1]], null),
      rawBranch: caseWhen(t.integer, [[form.position.eq(0), sql`NULL`]], 1),
      nullableBranch: caseWhen(t.integer, [[form.name.eq("x"), form.limit]], 0),
      nullableFallback: caseWhen(t.integer, [[form.name.eq("x"), 1]], form.limit),
      nullableQuery: caseWhen(t.integer, [[form.name.eq("x"), from(field).max("position")]], 0),
      everyValue: caseWhen(
        t.integer,
        [
          [form.name.eq("x"), 1],
          [form.name.eq("y"), form.position],
        ],
        form.position,
      ),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      nullBranch: number | null
      nullFallback: number | null
      rawBranch: number | null
      nullableBranch: number | null
      nullableFallback: number | null
      nullableQuery: number | null
      everyValue: number
    }>()
  })

  test("reads the values of its branches rather than whether the type is nullable", () => {
    const query = from(form).select(form => ({
      value: caseWhen(t.integer.nullable(), [[form.name.eq("x"), 1]], 0),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number }>()
  })

  test("takes the values that its type encodes and decodes", () => {
    const query = from(form).select(form => ({
      score: caseWhen(scoreType, [[form.name.eq("x"), { value: 1 }]], form.score),
      date: caseWhen(t.timestamptz, [[form.name.eq("x"), new Date()]], "2026-01-01T00:00:00Z"),
      kind: caseWhen(kindType, [[form.name.eq("x"), "a"]], "b"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      score: { value: number } | null
      date: string
      kind: "a" | "b"
    }>()
  })

  test("takes branches built in code", () => {
    const weights = [{ name: "x", weight: 1 }]
    from(form).select(form => ({
      value: caseWhen(
        t.integer,
        weights.map(({ name, weight }) => [form.name.eq(name), weight] as const),
        0,
      ),
    }))
  })

  test("has the operators of its type", () => {
    from(form).where(form => caseWhen(t.integer, [[form.name.eq("x"), 1]], 0).gt(0))
    from(form).where(form => caseWhen(t.text, [[form.name.eq("x"), "a"]], "b").like("a%"))

    // @ts-expect-error `integer` has no `like`.
    from(form).where(form => caseWhen(t.integer, [[form.name.eq("x"), 1]], 0).like("a%"))
    // @ts-expect-error `integer` takes a number.
    from(form).where(form => caseWhen(t.integer, [[form.name.eq("x"), 1]], 0).gt("0"))
  })

  test("takes a Boolean expression and a query of one Boolean value as a condition", () => {
    schema.form.select(form => ({
      exists: caseWhen(t.integer, [[form.fields.exists(), 1]], 0),
      aggregate: caseWhen(t.integer, [[form.fields.some(field => field.position.gt(1)), 1]], 0),
      value: caseWhen(t.integer, [[from(field).take().get("position").expr().gt(1), 1]], 0),
      combined: caseWhen(t.integer, [[and(form.name.eq("x"), or(form.name.eq("y"))), 1]], 0),
      fragment: caseWhen(t.integer, [[sql`TRUE`, 1]], 0),
    }))
  })

  test("is a condition, a sort key, an aggregate argument, and an operand of a function", () => {
    from(form).where(form => caseWhen(t.boolean, [[form.name.eq("x"), true]], false))
    from(form).orderBy(form => caseWhen(t.integer, [[form.name.eq("x"), 1]], 0))
    const aggregated = from(form).max(form => caseWhen(t.integer, [[form.name.eq("x"), 1]], 0))
    const query = schema.form.select(form => ({
      value: greatest(
        coalesce(
          form.fields.max(field =>
            caseWhen(
              t.integer,
              [
                [field.label.eq("owner"), 100],
                [field.label.eq("editor"), 50],
              ],
              0,
            ),
          ),
          0,
        ),
        coalesce(form.limit, 0),
      ),
    }))

    expectTypeOf<ResultOf<typeof aggregated>>().toEqualTypeOf<number | null>()
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ value: number }>()
  })

  test("rejects arguments outside its contract", () => {
    // @ts-expect-error A column is not a type.
    from(form).select(form => ({ value: caseWhen(form.position, [], 0) }))
    // @ts-expect-error The value of a branch has the values of the type.
    from(form).select(form => ({ value: caseWhen(t.integer, [[form.name.eq("x"), "1"]], 0) }))
    // @ts-expect-error The fallback has the values of the type.
    from(form).select(form => ({ value: caseWhen(t.integer, [[form.name.eq("x"), 1]], "0") }))
    // @ts-expect-error An expression has the values of the type.
    from(form).select(form => ({ value: caseWhen(t.integer, [[form.name.eq("x"), form.name]]) }))
    // @ts-expect-error A condition is Boolean.
    from(form).select(form => ({ value: caseWhen(t.integer, [[form.name, 1]], 0) }))
    // @ts-expect-error A plain Boolean value is not a condition.
    from(form).select(() => ({ value: caseWhen(t.integer, [[true, 1]], 0) }))
    // @ts-expect-error An object of column values has no table here.
    from(form).select(() => ({ value: caseWhen(t.integer, [[{ name: "x" }, 1]], 0) }))
    const positions = from(field).pluck("position")
    // @ts-expect-error A query of many rows is not a value.
    from(form).select(() => ({ value: caseWhen(t.integer, [[and(), positions]]) }))

    const maybe = undefined as number | undefined
    // @ts-expect-error A fallback that may be missing would make the result NULL silently.
    from(form).select(form => ({ value: caseWhen(t.integer, [[form.name.eq("x"), 1]], maybe) }))
  })
})
