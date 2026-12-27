import type { ComparisonNode, ExpressionNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import type {
  ScalarMapping,
  ScalarOperand,
  ScalarQuery,
  ScalarQueryValue,
} from "../../query/operand"
import type { StateOf } from "../../query/state"
import type { AnyType, SqlValue } from "../../type/type"
import type {
  AnyExpression,
  Expression,
  expressionMapping,
  SqlValueSource,
  UntypedExpression,
} from "../expression"
import { getType, toBooleanExpression, toComparedNode, toNode } from "../expression"

import type { OperatorSignature } from "./generic"

/** A SQL expression or scalar query usable as a typed operand. */
export type SqlOperand<T> = UntypedExpression | AnyExpression<T | null> | ScalarQuery<T | null>

/** An operand accepted by the expression, including the accepted JS null of a type with a value mapping. */
export type Operand<T, I = T, M = undefined> =
  | SqlOperand<T>
  // Not distributive, so that `null` fits every expression of a union.
  | ([M] extends [{ nullInput: {} }] ? I & ({} | null) : NonNullable<I>)

// The value of a query is read rather than inferred from `ScalarQuery<infer T>`, which would instantiate it for each operand.
/** Value of an operand, unwrapping the decoded value of an expression or scalar query. */
export type OperandValue<V> =
  V extends AnyExpression<infer T> ? T : V extends ScalarQuery ? ScalarQueryValue<V> : V

/** Value mapping carried by an expression or the result of a scalar query. */
export type OperandMapping<V> = V extends { readonly [expressionMapping]: infer M }
  ? M
  : V extends ScalarQuery
    ? ScalarMapping<StateOf<V>>
    : undefined

/** SQL value of an operand for nullability inference, after applying the parameter mapping to plain values. */
export type SqlOperandValue<V, M = undefined> = V extends object
  ? V extends SqlValueSource<infer S>
    ? S
    : V extends ScalarOperand
      ? // Infer V from the operand once instead of inferring it again from the result of the comparison.
        NoInfer<WidenedOperandSqlValue<V>>
      : M extends { nullInput: infer N }
        ? {} | ([V & N] extends [never] ? never : null)
        : V
  : M extends { nullInput: infer N }
    ? {} | ([V & N] extends [never] ? never : null)
    : V

// SQL operands bypass the receiver's encoder, even when their SQL value type has been erased.
type WidenedOperandSqlValue<V> =
  V extends AnyExpression<infer T, unknown, infer M> ? ExpressionSqlValue<T, M> : unknown

// Only an explicitly unmapped expression guarantees that its decoded type tracks SQL NULL.
type ExpressionSqlValue<T, M> = M extends undefined ? T : SqlValue<M, unknown>

// The signatures of the built-in operators spell out `OperandOf` and `SqlValueOf`, whose extra aliases cost up to a tenth more instantiations per comparison.
/** Operand of a generic operator of signature `S`, such as `OperandOf<this>`: a value accepted by the expression it is called on, another expression, or a query of one value. */
export type OperandOf<S extends OperatorSignature> = Operand<S["T"], S["I"], S["mapping"]>

/** Values that the expression of a generic operator of signature `S` and its operands `V` store, whose `null` tells that one of them can be `NULL`, such as `BooleanResult<SqlValueOf<this, V>>`. */
export type SqlValueOf<S extends OperatorSignature, V = never> =
  | S["sqlValue"]
  | SqlOperandValue<V, S["mapping"]>

/** Boolean result that can be NULL when an input value can be NULL. */
export type BooleanResult<T> = boolean | (null extends T ? null : never)

/** Signature of a generic operator comparing an expression with an operand of its type, such as `lt`. */
export interface ComparisonSignature extends OperatorSignature {
  readonly method: <V extends Operand<this["T"], this["I"], this["mapping"]>>(
    value: V,
  ) => Expression<BooleanResult<this["sqlValue"] | SqlOperandValue<V, this["mapping"]>>>
}

/** Signature of `between`: whether an expression is within two bounds of its type, both included. */
export interface BetweenSignature extends OperatorSignature {
  readonly method: <
    Low extends Operand<this["T"], this["I"], this["mapping"]>,
    High extends Operand<this["T"], this["I"], this["mapping"]>,
  >(
    low: Low,
    high: High,
  ) => Expression<BooleanResult<this["sqlValue"] | SqlOperandValue<Low | High, this["mapping"]>>>
}

/** Compares an expression with a value, another expression, or a query of one value, encoding a plain value with the type of the expression. */
export function compare<T, I, M, V>(
  self: AnyExpression<T, I, M>,
  operator: ComparisonNode["operator"],
  value: V,
): Expression<BooleanResult<ExpressionSqlValue<T, M> | SqlOperandValue<V, M>>>
export function compare(
  self: AnyExpression,
  operator: ComparisonNode["operator"],
  value: unknown,
): Expression<boolean | null> {
  return toBooleanExpression(compareNodes(operator, toNode(self), value, getType(self)))
}

/** Creates a comparison node, encoding a plain `right` value with `type`, as `toComparedNode` describes; a query of one value becomes its node in an expression. */
export function compareNodes(
  operator: ComparisonNode["operator"],
  left: ExpressionNode,
  right: unknown,
  type: AnyType | undefined,
): ExpressionNode {
  return createNode({ kind: "comparison", operator, left, right: toComparedNode(right, type) })
}
