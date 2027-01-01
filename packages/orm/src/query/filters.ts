import { combineNodes } from "../ast/boolean"
import type { ExpressionNode, QueryFilters, TableSourceNode } from "../ast/nodes"
import { isOperandSource } from "../expression/expression"
import type { EqualityOperators } from "../expression/operators/equality"
import type { ConditionOperand, Predicate } from "../expression/predicates"
import { isColumnValues, toConditionNode } from "../expression/predicates"
import type { NoRelations, SchemaContext, TableContext } from "../schema/relation"
import type { AnyRowSource, ReadableColumn, ReadableColumns, ReadableKey } from "../table/table"
import { isComputedKey, requireColumn } from "../table/table"
import type { ColumnTypesOf, TypeInput, TypeOperators } from "../type/type"
import type { ArgumentOfEach, IsAny, noKey } from "../utils/type-helpers"

import type { ColumnRefs, QueryContext, RelationRefs } from "./column-refs"
import { createSelectionRefs } from "./column-refs"
import { resolveValues } from "./resolve-values"
import type { SelectQueryState } from "./state"

/**
 * Filter by column values, testing for `NULL` when an input encodes SQL NULL and using the column’s `eq` operator otherwise.
 *
 * For a mapped type with a custom `eq`, the operator receives its own operand including any null it accepts.
 */
export type WhereValues<T extends AnyRowSource> = {
  [K in keyof ReadableColumns<T>]?: ArgumentOfEach<MatchedByColumn<T, K>>
}

/** Function of the value of column `K` in an object passed to `where`, one for each table of a union `T`. */
type MatchedByColumn<T extends AnyRowSource, K> = T extends unknown
  ? (
      value: ReadableEqValue<T, K> | ColumnTypesOf<ReadableColumn<T, K>["type"]>["nullInput"],
    ) => void
  : never

/** Object condition of `where` over table `T` with schema context `C`: values of the columns, and object conditions on the related tables under the names of the relations. */
export type WhereObject<T extends AnyRowSource, C extends SchemaContext = NoRelations> = ([
  keyof ReadableColumns<T>,
] extends [never]
  ? NoValues
  : WhereValues<T>) &
  RelationValues<C>

// `unknown` rather than `EmptyRecord`, whose intersection with the values of columns would take a value such as `false`.
/**
 * Object conditions on the records of the relations of the table of schema context `C`, by relation name.
 *
 * As in `RelationRefs`, a context whose table key is not known has no relations.
 */
export type RelationValues<C extends SchemaContext> = string extends C["key"]
  ? unknown
  : C["key"] extends keyof C["relations"]
    ? RelationObjects<C["relations"], C["key"]>
    : unknown

// Mapped from the relations and the key rather than from the context, which would add instantiations also to a filter without relations.
/** Object conditions on the records of the relations of the table under key `K` of a schema of relations `R`. */
type RelationObjects<R extends SchemaContext["relations"], K extends keyof R & string> = {
  [N in keyof R[K]]?:
    | WhereObject<R[K][N]["target"], TableContext<R, R[K][N]["targetKey"]>>
    // A relation can be named as a member of `Object`, such as `toString`, which an object inherits.
    // oxlint-disable-next-line typescript/no-wrapper-object-types -- Unlike `Object`, `object` has no keys.
    | (N extends keyof Object ? Object[N] : never)
}

/** Argument of `whereDefined` of a query over table `T`: an object of column values, as `where` takes, any of which can be `undefined`, also with `exactOptionalPropertyTypes`. */
export type WhereDefinedValues<T extends AnyRowSource> = [keyof ReadableColumns<T>] extends [never]
  ? NoValues
  : { [K in keyof WhereValues<T>]: WhereValues<T>[K] | undefined }

/** Object of column values of a source without columns, such as a union of queries without a common column. */
interface NoValues {
  readonly [noKey]?: never
}

/** Operand of the `eq` operator of column `K` of table `T` in an object passed to `where`, such as an expression. */
export type EqValue<T extends AnyRowSource, K extends ReadableKey<T>> = ReadableEqValue<T, K>

/** `EqValue` of a key `K` that a union of tables `T` has, for one of them. */
type ReadableEqValue<T extends AnyRowSource, K> =
  // Operators of a table of any columns are `any`, and its values accept any value, so that a query over a specific table is a query over any table.
  IsAny<TypeOperators<ReadableColumn<T, K>["type"]>> extends true
    ? TypeInput<ReadableColumn<T, K>["type"]>
    : // The operand of the `eq` of `equalityOperators` is read from the type of the column, which costs less than inferring it from the method with the check of `EqOperand`, since that evaluates the result type of the operator.
      TypeOperators<ReadableColumn<T, K>["type"]> extends { readonly eq: EqualityOperators["eq"] }
      ? ColumnTypesOf<ReadableColumn<T, K>["type"]>["operand"]
      : EqOperand<ColumnTypesOf<ReadableColumn<T, K>["type"]>["expression"]>

/** Operand of the `eq` operator of an expression, if it has one taking a single operand and returning a predicate. */
export type EqOperand<E> = E extends { eq: (value: infer V) => Predicate } ? V : never

/** Filter of `where` over table `T` with schema context `C`: a Boolean expression, a query of one Boolean value, such as of `exists`, an object condition, or their combination with `and`, `or`, and `not`. */
export type WhereCondition<
  T extends AnyRowSource,
  C extends SchemaContext = NoRelations,
> = ConditionOperand<WhereObject<T, C>>

// An intersection rather than one alias of both, as for the callback of `select`.
/** Callback of `where` over table `T` with schema context `C`: it receives the columns and the queries of the relations of the table and returns a condition. */
export type WhereCallback<T extends AnyRowSource, C extends SchemaContext = NoRelations> = (
  columns: ColumnRefs<T> & RelationRefs<C>,
) => WhereCondition<T, C>

/** Argument of `where` of a query over table `T` with schema context `C`: a condition, or a callback that receives the columns and the relations of the query and returns one. */
export type WhereFilter<T extends AnyRowSource, C extends SchemaContext = NoRelations> =
  | WhereCondition<T, C>
  | WhereCallback<T, C>

/**
 * Argument of `where` of a query of state `S`: a `WhereFilter` of its table and schema, which TypeScript resolves with what it has inferred for `S` before it checks a callback in it.
 *
 * TypeScript types the body of a callback once, for every overload, and a plain `WhereFilter` leaves `S` unresolved there, so the body would widen a literal, such as of an enum column, to `string`.
 * It reads the filter only in its branch, since a general alias that takes the filter as an argument resolves it on every call.
 */
export type QueryWhereFilter<S extends SelectQueryState> = [S] extends [unknown]
  ? WhereFilter<S["table"], S["schema"]>
  : never

/**
 * Returns the filter of `whereDefined` with `values` over `table`: the object of its column values without the columns of `undefined`.
 *
 * It rejects a key of `undefined` that is neither a column nor a computed column, as a filter without relations rejects the other keys.
 */
export function omitUndefinedValues(table: AnyRowSource, values: unknown): Record<string, unknown> {
  // An expression or a query would read as an object of column values, whose keys are its properties.
  if (isOperandSource(values) || !isColumnValues(values)) {
    throw new TypeError(
      "whereDefined takes an object of column values; pass any other condition to where",
    )
  }
  const given = values as Record<string, unknown>
  // Without a prototype, a key such as `__proto__` is an own property, which the filter rejects.
  const defined = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(given)) {
    const value = given[key]
    if (value === undefined) {
      // The function of a computed column is not called for a condition that is left out.
      if (!isComputedKey(table, key)) {
        requireColumn(table, key)
      }
    } else {
      defined[key] = value
    }
  }
  return defined
}

/** Creates query filters with the filter of `where` over `source` with the relations of `context` combined with `AND` with the user filters of `filters`. */
export function addUserFilter(
  filters: QueryFilters,
  filter: WhereFilter<AnyRowSource>,
  source: TableSourceNode,
  context: QueryContext,
): QueryFilters {
  return addUserCondition(filters, toFilterNode(filter, source, context))
}

/** Creates query filters with `condition`, the node of a condition without object conditions, combined with `AND` with the user filters of `filters`. */
export function addUserCondition(filters: QueryFilters, condition: ExpressionNode): QueryFilters {
  const { user } = filters
  return Object.freeze({
    ...filters,
    user: user ? combineNodes("and", [user, condition]) : condition,
  })
}

/**
 * Converts a filter of `where` or `having` over `source` with the relations of `context` into the node of its condition, whose object conditions it resolves.
 *
 * A callback receives the columns with the relations, and what `readSelected` returns, such as the selected fields for `having`.
 */
export function toFilterNode(
  filter: WhereFilter<AnyRowSource>,
  source: TableSourceNode,
  context: QueryContext,
  readSelected?: () => unknown,
): ExpressionNode {
  const condition =
    typeof filter === "function"
      ? (filter as (refs: unknown, selected: unknown) => unknown)(
          createSelectionRefs(source, context),
          readSelected?.(),
        )
      : filter
  return resolveValues(toConditionNode(condition), source, context)
}
