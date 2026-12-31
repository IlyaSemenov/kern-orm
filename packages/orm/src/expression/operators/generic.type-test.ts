import { expectTypeOf, test } from "bun:test"

import { from } from "../../query/select"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import type { Expression } from "../expression"
import { param, sql } from "../sql"

import type { BooleanResult, OperandOf, SqlValueOf } from "./comparison"
import type { OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"

interface BetweenSymmetric extends OperatorSignature {
  readonly method: <Low extends OperandOf<this>, High extends OperandOf<this>>(
    low: Low,
    high: High,
  ) => Expression<BooleanResult<SqlValueOf<this, Low | High>>>
}
const betweenSymmetric = defineGenericOperator<BetweenSymmetric>(
  (self, low, high) =>
    sql(t.boolean)`${self} BETWEEN SYMMETRIC ${param(self, low)} AND ${param(self, high)}`,
)
interface Same extends OperatorSignature {
  readonly method: () => Expression<this["T"], this["O"], this["I"]>
}
const same = defineGenericOperator<Same>(self => self as never)
const score = t.integer.withOperators({ betweenSymmetric, same })
const event = declareTable("event", {
  rank: score,
  day: t.date.withOperators({ betweenSymmetric }),
  level: score.transform({
    decode: String,
    encode: (value: string) => Number(value),
  }),
})

test("generic operators enforce the result types of their signatures", () => {
  defineGenericOperator<BetweenSymmetric>(
    (self, low, high) =>
      // @ts-expect-error BetweenSymmetric requires a result with a type.
      sql`${self} BETWEEN SYMMETRIC ${param(self, low)} AND ${param(self, high)}`,
  )
})

test("generic operators take operands of the expression type", () => {
  from(event).where(columns => columns.rank.betweenSymmetric(1, 10))
  from(event).where(columns => columns.day.betweenSymmetric("2026-01-01", "2026-02-01"))

  // @ts-expect-error Operands are typed by the expression.
  from(event).where(columns => columns.rank.betweenSymmetric("1", 10))
})

test("generic operators take operands of a type derived after they were added", () => {
  from(event).where(columns => columns.level.betweenSymmetric("1", columns.level))

  // @ts-expect-error Operands are typed by the derived type.
  from(event).where(columns => columns.level.betweenSymmetric(1, 10))
})

test("generic operators infer Boolean nullability from self and both bounds", () => {
  const value = param(score, 5)
  const nullable = param(score.nullable(), null)
  expectTypeOf(value.betweenSymmetric(1, 10)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(nullable.betweenSymmetric(1, 10)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(value.betweenSymmetric(nullable, 10)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(value.betweenSymmetric(1, nullable)).toEqualTypeOf<Expression<boolean | null>>()
})

test("a result with the operators of the expression has them and the base operators", () => {
  from(event).where(columns => columns.rank.same().betweenSymmetric(1, 10))
  from(event).where(columns => columns.rank.same().same().isNull())
  from(event).where(columns => columns.rank.same().isNotNull())

  // @ts-expect-error The type has no such operator.
  from(event).where(columns => columns.rank.same().like("1"))
})
