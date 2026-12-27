import { combineNodes } from "../ast/boolean"
import type { ExpressionNode } from "../ast/nodes"
import type {
  AnyExpression,
  Expression,
  ExpressionOperators,
  TypedExpression,
} from "../expression/expression"
import { isExpression, toBooleanExpression, toNode } from "../expression/expression"
import type { Operand, OperandMapping, SqlOperandValue } from "../expression/operators/comparison"
import type { EqualityOperators } from "../expression/operators/equality"
import { isColumnValues } from "../expression/predicates"
import { requireColumn } from "../table/table"
import type { ArgumentOfEach, IsAny } from "../utils/type-helpers"

import type { EqOperand } from "./filters"
import { matchColumn } from "./resolve-values"
import type { ExpressionInput, ExpressionValue } from "./selection"

/** Keys of the columns among references `R`, without the queries of relations. */
export type ColumnRefKey<R> = { [K in keyof R]: R[K] extends AnyExpression ? K : never }[keyof R]

/** Type that a key of the object of `matches` is checked against when it is not a column of its references, naming the columns. */
export interface NotAColumn<Keys> {
  readonly "keys must be columns of the references": Keys
}

type FilterNull<E> = null extends ExpressionInput<E> ? null : never

// The operand of the `eq` of `equalityOperators` is read from the expression, as `EqValue` reads it from a column.
// Expressions with this `eq` share one operand of the values that all of them encode, since TypeScript fails to intersect the operands of many columns of literals, such as of enums.
/** Value that `matches` takes for expression `E`, which fits every expression of a union. */
type MatchValue<E> =
  // References of a table of any columns are `any`, and match any values.
  IsAny<E> extends true
    ? unknown
    : [E] extends [TypedExpression]
      ? ExpressionOperators<E> extends { readonly eq: EqualityOperators["eq"] }
        ? EqualityValue<E>
        : ArgumentOfEach<MatchedBy<E>>
      : ArgumentOfEach<MatchedBy<E>>

/** Value for an expression with the `eq` of `equalityOperators`. */
type EqualityValue<E> =
  | Operand<ExpressionValue<E>, ExpressionInput<E>, OperandMapping<E>>
  | FilterNull<E>

/** Function of the value that `matches` takes for expression `E`, an operand accepted by the column’s equality operator or a value known to encode SQL NULL, one for each expression of a union. */
type MatchedBy<E> = E extends TypedExpression
  ? ExpressionOperators<E> extends { readonly eq: EqualityOperators["eq"] }
    ? (value: EqualityValue<E>) => void
    : (value: EqOperand<E> | NullValue<E>) => void
  : (value: EqOperand<E> | NullValue<E>) => void

/** Value that matches `NULL` of expression `E` without calling its `eq`. */
type NullValue<E> =
  OperandMapping<E> extends { nullInput: infer N }
    ? "eq" extends keyof E
      ? never
      : N
    : FilterNull<E>

/**
 * Check of object `V` of `matches` against references `R`, which gives each of its keys the value of its column.
 *
 * It maps the keys of the object rather than those of the references, so that a call reads the operands of only the columns it matches.
 */
export type MatchCheck<R, V> = {
  readonly [K in keyof V]: K extends ColumnRefKey<R>
    ? MatchValue<R[K]>
    : NotAColumn<ColumnRefKey<R>>
}

/** `null` that matching expression `E` with value `V` adds to the result, excluding values whose types tell that they give a test for `NULL`. */
type MatchNull<E, V> = E extends unknown
  ? V extends (
      OperandMapping<E> extends { nullInput: infer N }
        ? E extends TypedExpression
          ? ExpressionOperators<E> extends { readonly eq: EqualityOperators["eq"] }
            ? N & null
            : never
          : never
        : FilterNull<E>
    )
    ? never
    : E extends TypedExpression
      ? ExpressionOperators<E> extends { readonly eq: EqualityOperators["eq"] }
        ? null extends SqlOperandValue<E> | SqlOperandValue<V, OperandMapping<E>>
          ? null
          : never
        : CustomEqNull<E>
      : CustomEqNull<E>
  : never

/** `null` of the result of a custom `eq` of expression `E`. */
type CustomEqNull<E> = E extends { eq: (...args: never[]) => AnyExpression<infer O> }
  ? null extends O
    ? null
    : never
  : never

/** Value of `matches` of object `V` over references `R`: `boolean`, or also `null` when a comparison of a column can be `NULL`. */
export type MatchResult<R, V> =
  | boolean
  // Distributes over the objects of a union, whose common keys can leave out a nullable column.
  | (V extends unknown
      ? { [K in keyof V]-?: K extends keyof R ? MatchNull<R[K], V[K]> : never }[keyof V]
      : never)

/**
 * Creates a Boolean expression of an object of column values over the columns that a callback of a query receives, such as `matches(form, { published: true })`.
 *
 * Each value matches its column as in an object passed to `where`. All columns must match, and an empty object is `TRUE`.
 * Unlike such an object in `and`, `or`, and `not`, the expression refers to the columns it receives whichever query it is used in, and applies wherever an expression does, such as in `select`.
 */
export function matches<
  R extends object,
  const V extends { readonly [K in ColumnRefKey<R>]?: unknown },
>(columns: R, values: V & MatchCheck<R, V>): Expression<MatchResult<R, V>>
export function matches(
  columns: Record<string, unknown>,
  values: Record<string, unknown>,
): Expression<boolean | null> {
  // Without keys, a value such as `false` would read as an empty object, which is `TRUE`, as in `where`.
  if (!isColumnValues(values)) {
    throw new TypeError("The values of matches must be an object of column values")
  }
  const conditions: ExpressionNode[] = []
  for (const key of Object.keys(values)) {
    const reference = columns[key]
    const column = isExpression(reference) ? toNode(reference) : undefined
    // Types also take computed expressions among the references and values of `any`, which may have no column to match.
    if (column?.kind !== "column" || column.source.kind !== "table") {
      throw new TypeError(`The references of matches have no column "${key}"`)
    }
    const { type } = requireColumn(column.source.table, column.key)
    conditions.push(matchColumn(column.source, column.key, type, values[key]))
  }
  return toBooleanExpression(combineNodes("and", conditions))
}
