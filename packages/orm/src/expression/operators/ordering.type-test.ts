import { expectTypeOf, test } from "bun:test"

import { from } from "../../query/select"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import type { Expression } from "../expression"
import { param } from "../sql"

const event = declareTable("event", {
  at: t.timestamptz.nullable(),
  rank: t.integer,
  done: t.boolean,
})

test("ordering operators take operands of the expression type", () => {
  from(event).where(columns => columns.at.gt(new Date()))
  from(event).where(columns => columns.at.gt("2026-01-01T00:00:00Z"))

  // @ts-expect-error Ordering operators take operands of the expression type.
  from(event).where(columns => columns.rank.gt("1"))
})

test("between takes two bounds of the expression type, and its result is nullable when any of the three is", () => {
  const value = param(t.integer, 5)
  const nullable = param(t.integer.nullable(), null)
  expectTypeOf(value.between(1, 10)).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(nullable.between(1, 10)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(value.between(nullable, 10)).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(value.between(1, nullable)).toEqualTypeOf<Expression<boolean | null>>()

  // @ts-expect-error Bounds are of the expression type.
  value.between("1", 10)
  // @ts-expect-error A bound cannot be NULL, which no value is within.
  value.between(1, null)
})

test("ordering operators are absent on boolean columns", () => {
  // @ts-expect-error Boolean columns have no ordering operators.
  from(event).where(columns => columns.done.lt(true))
})
