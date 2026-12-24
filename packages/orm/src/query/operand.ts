// Scalar operands of expressions and queries of values for `in`.

import type { AnyExpression, OperandSource, TypedExpression } from "../expression/expression"
import { isExpression } from "../expression/expression"
import type { DecodedNull, NotNull, SqlValue, WithSqlNullability } from "../type/type"

import { SelectQuery } from "./select"
import type { queryState, QueryValueType, SelectQueryState, StateOf } from "./state"

/** Expression or query of one value that supplies a scalar SQL operand, including a fragment without a type. */
export type ScalarOperand = AnyExpression | ScalarQuery

/** Scalar operand with a runtime type that supplies its decoder and operators. */
export type TypedOperand = TypedExpression | TypedScalarQuery

/** Key of the value of a query in an expression, for types only. */
export declare const scalarValue: unique symbol

/** Value mapping of the selected query value. */
export type QueryMapping<S extends SelectQueryState> = S["valueType"] extends { mapping: infer M }
  ? M
  : undefined

/** Value mapping in a scalar subquery, including SQL NULL when the row can be missing. */
export type ScalarMapping<S extends SelectQueryState> = [S["aggregate"], S["guaranteed"]] extends
  | [true, boolean]
  | [boolean, true]
  ? QueryMapping<S>
  : WithSqlNullability<QueryMapping<S>, SqlValue<QueryMapping<S>, S["result"]> | null>

// An aggregate query and a query of `exists` always have their row, and a required relation guarantees the row of a query that keeps the guarantee, such as of `field.form`.
/** Value of a query of state `S` in an expression: its value, or `NULL` without its row unless the query always has it. */
export type ScalarValue<S extends SelectQueryState> = S["aggregate"] extends true
  ? S["result"]
  : S["guaranteed"] extends true
    ? S["result"]
    : S["result"] | DecodedNull<QueryMapping<S>>

// A spread copy that adds back `exists` still lacks the method of `OperandSource` that converts the query to an operand.
/** Query of one value, regardless of its value in an expression. */
interface OperandQuery extends OperandSource {
  readonly [queryState]: ScalarQueryState
  // A method of `SelectQuery`, which a query of a mutation lacks, and which TypeScript drops from the type of a spread copy of a query of the class.
  readonly exists: unknown
}

/**
 * Query of one value of a table, such as of `get`, of an aggregate, or of `exists`, which an expression takes as a scalar subquery of its value, or as `EXISTS` of the rows of a query of `exists`.
 *
 * `T` is its value there: without its row, a query of `get` is `NULL`, unless a required relation guarantees the row, such as of `field.form`.
 */
// An interface rather than an intersection with `QueryOf`, which TypeScript would compare with every method of the query.
export interface ScalarQuery<T = unknown> extends OperandQuery {
  /** Value of the query in an expression, from which an expression infers `T`. */
  readonly [scalarValue]: T
}

/** Value of query `Q` of one value in an expression. */
export type ScalarQueryValue<Q extends ScalarQuery> = Q[typeof scalarValue]

/** Relations whose records `E`, an expression or a query of one value that a callback returns, selects: those of a query, as an expression does not carry the relations of its queries. */
export type OperandUses<E> = E extends OperandQuery ? StateOf<E>["uses"] : never

// Distributes over a union of objects first, as `SelectionUses` does.
/** Relations read by queries returned as update values, across every branch of `V`. */
export type UpdateUses<V> = V extends unknown ? OperandUses<V[keyof V]> : never

/** State of a query of one value, which an expression takes. */
export interface ScalarQueryState extends SelectQueryState {
  readonly rows: "one" | "optional"
  readonly value: true
}

/** State of a query of one value with the type of its value, whose expression `expr` gives. */
export interface ExpressionQueryState extends ScalarQueryState {
  readonly valueType: QueryValueType
}

/** Query of one value of a table with the type of its value, such as of `get` or of an aggregate, which gives the expression of a function the decoding and the operators of its value. */
// An interface rather than an intersection with `QueryOf`, as `ScalarQuery` is.
export interface TypedScalarQuery extends ScalarQuery {
  readonly [queryState]: ExpressionQueryState
}

/**
 * Query of one value with conversions of `transformWithNull` that decode a stored value other than `NULL` to `T` or `null`, which a nullable column takes whatever its `NULL` is decoded to.
 *
 * `T` is the value of the column other than of its `NULL`.
 */
// An `OperandQuery` rather than a `ScalarQuery`, whose value in an expression, which a column does not read, would cost instantiations in mutations.
export interface ConvertedScalarQuery<T = unknown> extends OperandQuery {
  readonly [queryState]: ConvertedScalarQueryState<T>
}

// PostgreSQL assigns the stored value, so its `NULL` is `NULL` of the column, and the conversions may decode another value to `null`.
/** State of a query of a value whose conversions of `transformWithNull` decode a stored value other than `NULL` to `T` or `null`. */
interface ConvertedScalarQueryState<T> extends ScalarQueryState {
  readonly valueType: { readonly mapping: { readonly nonNull: T | null } }
}

/**
 * Query of one value that a column that is not nullable takes: it requires its row, such as one of `get` without `optional`, and the value of the row is never `NULL`.
 *
 * `T` is the value of the column.
 */
// An `OperandQuery`, as `ConvertedScalarQuery` is.
export interface RequiredScalarQuery<T = unknown> extends OperandQuery {
  readonly [queryState]: RequiredScalarQueryStateWithMapping<T> | RequiredScalarQueryState<T>
}

// PostgreSQL assigns the stored value, so only its `NULL` counts, and the conversions may decode another value to `null`.
/** State of a query that requires its row, of a value whose conversions of `transformWithNull` decode a stored value, which is never `NULL`, to `T` or `null`. */
interface RequiredScalarQueryStateWithMapping<T> extends ScalarQueryState {
  readonly rows: "one"
  readonly valueType: {
    readonly mapping: { readonly nonNull: T | null; readonly sqlValue: NotNull }
  }
}

/** State of a query that requires its row, whose result is assignable to `T` and excludes `null`, and whose value is never `NULL`, also where the conversions of its type read `NULL` as another value. */
interface RequiredScalarQueryState<T> extends ScalarQueryState {
  readonly rows: "one"
  // `T` includes `null` when the conversions of the column decode a stored value to it, but a query of nullable values without conversions must not match it.
  readonly result: T & NotNull
  readonly valueType: {
    // The type of every value has it, so that a type without `mapping`, such as of a count, shares a property with this one.
    readonly input: unknown
    readonly mapping?: { readonly sqlValue: NotNull } | undefined
  }
}

/** Query of values of a table of any rows, such as of `pluck`, whose value is `T`, which `in` takes as a subquery of its values. */
// An interface rather than an intersection with `QueryOf`, as `ScalarQuery` is.
export interface ValuesQuery<T = unknown> {
  readonly [queryState]: ValuesQueryState<T>
  // A method of a query, which TypeScript drops from the type of a spread copy of a query, so that such a copy is rejected.
  readonly exists: unknown
}

/** Value of query `Q` of values, of each of its rows. */
export type ValuesQueryValue<Q extends ValuesQuery> = StateOf<Q>["result"]

/** State of a query of values whose value is `T`. */
interface ValuesQueryState<T> extends SelectQueryState {
  readonly result: T
  readonly value: true
}

/** Reads the scalar expression of a query or an expression, returning undefined for another value and rejecting a query with no scalar value. */
export function getScalarExpression(value: unknown): AnyExpression | undefined {
  if (value instanceof SelectQuery) {
    return value.expr()
  }
  return isExpression(value) ? value : undefined
}
