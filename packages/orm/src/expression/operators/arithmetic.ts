import type { AnyExpression, Expression } from "../expression"
import { getType } from "../expression"

import { applyBinaryOperator } from "./binary"
import type { Operand, SqlOperandValue } from "./comparison"
import type { GenericOperator, OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"

/**
 * Value of the result of arithmetic on values `T`: the number, bigint, or string that a literal of `T` widens to, and `T` itself otherwise, such as a value of `transform`.
 *
 * A result is not one of the literals that `of` narrowed the values to, so it widens them, which also drops a brand of a primitive.
 */
export type ArithmeticValue<T> = T extends number
  ? number
  : T extends bigint
    ? bigint
    : T extends string
      ? string
      : T

/** Result of arithmetic on values `T` with an operand of values `V`: the widened values of `T`, with `undefined` that a decoder of `transform` returns, and `NULL` when either can be. */
export type ArithmeticResult<T, V> =
  | ArithmeticValue<Exclude<T, null>>
  | (null extends T | V ? null : never)

type ArithmeticResultOf<S extends OperatorSignature, V> = S["mapping"] extends {
  nonNull: infer N
  null: infer Z
}
  ? ArithmeticValue<N> | (null extends S["sqlValue"] | SqlOperandValue<V, S["mapping"]> ? Z : never)
  : ArithmeticResult<S["T"], SqlOperandValue<V>>

// Later expressions such as coalesce read the mapping to recover the result of a non-NULL value.
type ArithmeticMapping<M, V> = M extends { nonNull: infer N; sqlValue: infer S }
  ? Omit<M, "nonNull" | "sqlValue"> & {
      readonly nonNull: ArithmeticValue<N>
      readonly sqlValue: ArithmeticResult<S, V>
    }
  : undefined

/** Generic signature of a binary arithmetic operator, with the result decoded by its receiver. */
export interface ArithmeticSignature extends OperatorSignature {
  readonly method: <
    V extends Operand<ArithmeticValue<this["T"]>, ArithmeticValue<this["I"]>, this["mapping"]>,
  >(
    value: V,
  ) => Expression<
    ArithmeticResultOf<this, V>,
    this["O"],
    ArithmeticValue<this["I"]>,
    ArithmeticMapping<this["mapping"], SqlOperandValue<V, this["mapping"]>>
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
