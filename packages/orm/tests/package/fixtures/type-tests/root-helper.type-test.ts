import { expectTypeOf, test } from "bun:test"

import type { Expression, RelatedQueryOf } from "kern-orm"
import { coalesce, declareTable, defineSchema, one, param, sql } from "kern-orm"
import type { ExpressionValue, NonNullUntypedExpression } from "kern-orm/internal"
import * as t from "kern-orm/types"

import {
  addToJobId,
  getIncludes,
  getRelationChange,
  jobIdIn,
  knownEmail,
  matchesJobId,
  matchesLockedBy,
  now,
} from "../declarations/root-helper.js"
import { timestamptzDate } from "../declarations/types-helper.js"

test("keeps the operand and result types of bound comparisons in emitted declarations", () => {
  expectTypeOf(matchesJobId(1)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(matchesJobId(param(t.integer.nullable(), null))).toEqualTypeOf<
    Expression<boolean | null>
  >()
  expectTypeOf(matchesJobId(sql`NULL`)).toEqualTypeOf<Expression<boolean | null>>()
  // @ts-expect-error The job ID is an integer.
  matchesJobId("worker")
  expectTypeOf(matchesLockedBy("worker")).toEqualTypeOf<Expression<boolean | null>>()
  // @ts-expect-error A plain object needs an explicit parameter encoder.
  matchesLockedBy({ worker: "alice" })
})

test("a bound in operator infers nullability from the list elements", () => {
  expectTypeOf(jobIdIn([1, 2])).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(jobIdIn([1, param(t.integer.nullable(), null)])).toEqualTypeOf<
    Expression<boolean | null>
  >()
})

test("a bound arithmetic operator keeps the input type and the operators of its result", () => {
  expectTypeOf(addToJobId(1).mod(2).eq(0)).toEqualTypeOf<Expression<boolean>>()
  // @ts-expect-error Addition to an integer requires a numeric operand.
  addToJobId("1")
})

test("an exported non-null fragment works with either timestamp decoder", () => {
  expectTypeOf(now).toEqualTypeOf<NonNullUntypedExpression>()
  const asString = coalesce(param(t.timestamptz.nullable(), null), now)
  const asDate = coalesce(param(timestamptzDate.nullable(), null), now)
  expectTypeOf<ExpressionValue<typeof asString>>().toEqualTypeOf<string>()
  expectTypeOf<ExpressionValue<typeof asDate>>().toEqualTypeOf<Date>()
})

test("an exported non-null expression keeps null that a value other than NULL is decoded to", () => {
  expectTypeOf<ExpressionValue<typeof knownEmail>>().toEqualTypeOf<string | null>()
  // `optionalEmail` encodes null as an empty email.
  expectTypeOf(knownEmail.eq(null)).toEqualTypeOf<Expression<boolean>>()
})

test("a function that takes names of relations checks them and types the related query by the query of each call", () => {
  const form = declareTable("form", {
    id: t.integer.primaryKey(),
  })
  const field = declareTable("field", {
    id: t.integer.primaryKey(),
    formId: t.integer,
  })
  const schema = defineSchema({ form, field }).$relations({
    field: {
      form: one(form, { from: "formId", to: "id" }),
    },
  })

  expectTypeOf(getIncludes(schema.field, ["form"])).toEqualTypeOf<"form"[]>()
  // @ts-expect-error The table has no such relation.
  getIncludes(schema.field, ["from"])
  // @ts-expect-error The table has no relations.
  getIncludes(schema.form, ["field"])

  getRelationChange(schema.field, "form", form => {
    expectTypeOf(form).toEqualTypeOf<RelatedQueryOf<typeof schema.field, "form">>()
    return form.select("id")
  })
  // @ts-expect-error The related table has no such column.
  getRelationChange(schema.field, "form", form => form.select("missing"))
})
