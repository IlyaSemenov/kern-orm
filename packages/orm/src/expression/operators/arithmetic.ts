import type { ComputedMapping, ComputedResult, ComputedValue } from "../../type/computed-value"
import type { AnyExpression, Expression } from "../expression"
import { getType } from "../expression"

import { applyBinaryOperator } from "./binary"
import type { Operand, SqlOperandValue } from "./comparison"
import type { GenericOperator, OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"

type ArithmeticResultOf<S extends OperatorSignature, V> = S["mapping"] extends {
  nonNull: infer N
  null: infer Z
}
  ? ComputedValue<N> | (null extends S["sqlValue"] | SqlOperandValue<V, S["mapping"]> ? Z : never)
  : ComputedResult<S["T"], SqlOperandValue<V>>

/** Generic signature of a binary arithmetic operator, with the result decoded by its receiver. */
export interface ArithmeticSignature extends OperatorSignature {
  readonly method: <
    V extends Operand<ComputedValue<this["T"]>, ComputedValue<this["I"]>, this["mapping"]>,
  >(
    value: V,
  ) => Expression<
    ArithmeticResultOf<this, V>,
    this["O"],
    ComputedValue<this["I"]>,
    ComputedMapping<this["mapping"], SqlOperandValue<V, this["mapping"]>>
  >
}

/** Values of the types that arithmetic operators can be added to: numbers, bigints, and decimal strings, such as of `numeric`. */
type ArithmeticExpression = AnyExpression<number | bigint | string | null>

/** Operator of `arithmeticOperators` and `exactArithmeticOperators`. */
export type ArithmeticOperator = GenericOperator<ArithmeticSignature, ArithmeticExpression>

/** Operators of `arithmeticOperators`. */
export type ArithmeticOperators = {
  add: ArithmeticOperator
  sub: ArithmeticOperator
  mul: ArithmeticOperator
  div: ArithmeticOperator
}

/** Operators of `exactArithmeticOperators`. */
export type ExactArithmeticOperators = ArithmeticOperators & {
  mod: ArithmeticOperator
}

/**
 * Operators of number types: `add`, `sub`, `mul`, and `div`, the SQL `+`, `-`, `*`, and `/` of the expression with an operand of its type.
 *
 * The result has the type of the expression they are called on, which decodes it and gives it its operators; PostgreSQL computes it in the type of its operands, so dividing integers truncates the quotient.
 */
export const arithmeticOperators: ArithmeticOperators = {
  add: /* @__PURE__ */ createArithmetic("+"),
  sub: /* @__PURE__ */ createArithmetic("-"),
  mul: /* @__PURE__ */ createArithmetic("*"),
  div: /* @__PURE__ */ createArithmetic("/"),
}

/** Operators of integer types and `numeric`: those of `arithmeticOperators`, and `mod`, the SQL `%` remainder, which PostgreSQL lacks for floating-point types. */
export const exactArithmeticOperators: ExactArithmeticOperators = {
  ...arithmeticOperators,
  mod: /* @__PURE__ */ createArithmetic("%"),
}

function createArithmetic(operator: string) {
  return defineGenericOperator<ArithmeticSignature, ArithmeticExpression>(
    (self, value) => applyBinaryOperator(self, operator, value, getType(self)) as never,
  )
}
