import { expectTypeOf, test } from "bun:test"

import type { Expression } from "kern-orm"
import { param, sql } from "kern-orm"
import * as t from "kern-orm/types"

import { addToJobId, jobIdIn, matchesJobId, matchesLockedBy } from "../declarations/root-helper.js"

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
