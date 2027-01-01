import { isSqlFragment, SqlQuery } from "kern-db/builder"

import { combineNodes, negateNode } from "../ast/boolean"
import type { ExpressionNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { ScalarQuery } from "../query/operand"
import { isPlainObject } from "../utils/plain-object"

import type { AnyExpression, Expression, SqlValueSource, UntypedExpression } from "./expression"
import {
  isOperandSource,
  operandNode,
  rejectSqlQueryOperand,
  toBooleanExpression,
} from "./expression"
import type { BooleanResult } from "./operators/comparison"

declare const conditionValues: unique symbol

/** Predicate accepted by `where`, `and`, `or`, and `not`; SQL treats a `NULL` predicate as not satisfied. */
export type Predicate =
  | (AnyExpression<boolean | null> & Partial<SqlValueSource<never>>)
  | (AnyExpression & SqlValueSource<boolean | null>)
  | UntypedExpression

/** Scalar query that supplies a Boolean condition in SQL. */
export type PredicateQuery =
  | (ScalarQuery<boolean | null> & Partial<SqlValueSource<never>>)
  | (ScalarQuery & SqlValueSource<boolean | null>)

/**
 * Condition combining expressions with objects of values of columns and relations, such as `or({ published: true }, form.id.in(ids))`.
 *
 * `where` matches the objects against the columns and the relations of its query.
 */
export interface Condition<V> {
  readonly [conditionValues]?: V
}

/**
 * Operand of `and`, `or`, and `not`: a predicate, a query of one Boolean value, such as of `exists`, a condition, or an object of values of columns and relations.
 *
 * `Predicate` accepts a Boolean expression or raw SQL, and `T` carries its value type for nullability.
 * Values `V` are never inferred from an object, so that object keys are checked against the query instead of determining `V`.
 */
export type ConditionOperand<V, T = unknown> =
  | ((Predicate | PredicateQuery) & SqlValueSource<T>)
  | ((AnyExpression<T & (boolean | null)> | ScalarQuery<T & (boolean | null)>) &
      Partial<SqlValueSource<never>>)
  | Condition<V>
  | NoInfer<V>

/** Converts a condition operand into a node: a query nests in it, and an object of column values stays unresolved until `where`; it rejects any other value. */
export function toConditionNode(operand: unknown): ExpressionNode {
  if (isOperandSource(operand)) {
    const node = operand[operandNode]()
    // Constants of a condition are simplified, such as to reject an update of every row, so the expression of a computed column takes part in it.
    return node.kind === "computed" ? node.expression : node
  }
  // A query of SQL text has keys, which would read as the keys of column values.
  if (operand instanceof SqlQuery) {
    rejectSqlQueryOperand()
  }
  if (!isColumnValues(operand)) {
    throw new TypeError(
      "A condition must be an expression, such as TRUE or FALSE, a query of one Boolean value, or an object of column values",
    )
  }
  return createNode({ kind: "values", values: operand as Record<string, unknown> })
}

// A value without keys reads as an empty object, which is `TRUE`, such as `where(false)` selecting every row, so only an empty plain object may lack them.
// An instance of a class with fields is an object of column values, as types take it, since `where` resolves its keys against the columns and the relations of its source.
// The properties of an `SqlFragment` or an `SqlQuery` can have the names of columns.
/** Tells whether `value` can be an object of column values: a plain object, of this or another realm, or an object that has keys, other than an instance of `SqlFragment` or `SqlQuery`. */
export function isColumnValues(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  return (
    isPlainObject(value) ||
    (Object.keys(value).length > 0 && !isSqlFragment(value) && !(value instanceof SqlQuery))
  )
}

// TypeScript takes the column values `V` from condition operands, or from the table of the enclosing `where` or annotated variable.
// Without them, `V` is `never`: object operands are rejected, and the result is a Boolean expression.
// Each function has a single signature: TypeScript checks a nested call once against the first overload of the enclosing call and keeps the result, so a nested call would lose the table.

/**
 * Result of `and`, `or`, and `not`: a condition checked against the table inside `where`, a Boolean expression without a table.
 */
export type CombinedCondition<V, T = unknown> = [V] extends [never]
  ? Expression<BooleanResult<T>>
  : Condition<V>

/** Combines predicates with `AND`; no operands yield `TRUE`. */
export function and<V = never, T = [V] extends [never] ? boolean : unknown>(
  ...operands: ConditionOperand<V, T>[]
): CombinedCondition<V, T>
export function and(...operands: unknown[]): unknown {
  return combineConditions("and", operands)
}

/** Combines predicates with `OR`; no operands yield `FALSE`. */
export function or<V = never, T = [V] extends [never] ? boolean : unknown>(
  ...operands: ConditionOperand<V, T>[]
): CombinedCondition<V, T>
export function or(...operands: unknown[]): unknown {
  return combineConditions("or", operands)
}

/** Negates a predicate. */
export function not<V = never, T = [V] extends [never] ? boolean : unknown>(
  operand: ConditionOperand<V, T>,
): CombinedCondition<V, T>
export function not(operand: unknown): unknown {
  return toBooleanExpression(negateNode(toConditionNode(operand)))
}

function combineConditions(kind: "and" | "or", operands: unknown[]): Expression<boolean | null> {
  const nodes: ExpressionNode[] = []
  for (const operand of operands) {
    nodes.push(toConditionNode(operand))
  }
  return toBooleanExpression(combineNodes(kind, nodes))
}
