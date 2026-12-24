import type { ColumnRefNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import { isSameValue } from "../../ast/projections"
import { toExpression, toValueNode } from "../../expression/expression"
import type { ResultConversion } from "../../result/result"
import { requireColumn } from "../../table/table"
import { text } from "../../type/builtins/text"
import type { QueryBinding } from "../binding"
import type { TransformedQueryOf } from "../conversion"
import { TransformedQuery } from "../conversion"
import type { SortKeyValues } from "../keyset"
import { getKeysetColumn } from "../keyset"
import { mayAggregate } from "../may-aggregate"
import type { QueryNode, SelectedNode } from "../node"
import { isFixedSelection, isNestedSelection } from "../node"
import { hasKnownSqlType, isQueryRows } from "../query-source"
import type { AnySelectQuery, SelectQuery } from "../select"
import { checkSelectQuery } from "../select"
import type { ManyRowsQueryState } from "../select-method-state"
import type { StateOf } from "../state"

// A string index signature alone is assignable to the all-optional column properties of SortKeyValues.
// One explicit property makes TypeScript check for a shared key, and a symbol cannot be a column key.
declare const sortKeyText: unique symbol

/** PostgreSQL text of the sort columns by column key, with `null` for SQL NULL. */
export interface SortKeyText {
  readonly [key: string]: string | null
  readonly [sortKeyText]?: never
}

/** One `{ item, sortKeyValues }` object returned by `withSortKeyValues`. */
export interface RowWithSortKeyValues<T> {
  /** The value the original query returns, including any `map` conversions. */
  item: T
  /**
   * Text of the sort columns before application conversions, whose format may change between versions.
   * Pass it through `createKeysetAnchor` for `after` or `before`.
   */
  sortKeyValues: SortKeyText
}

/**
 * Builds a query that returns an array of `{ item, sortKeyValues }` objects.
 *
 * The query must return many rows ordered as for `after`, without grouping, aggregates, `distinct` or `distinctOn`.
 * A query over the rows of another query sorts by its columns of tables and counts, not of other expressions.
 * The returned query executes and nests like the result of `transform`.
 * Use `createKeysetAnchor` to pass the text back to `after` or `before`.
 */
export function withSortKeyValues<S extends ManyRowsQueryState, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
): TransformedQueryOf<S, RowWithSortKeyValues<S["result"]>[], Binding>
export function withSortKeyValues(query: AnySelectQuery): unknown {
  checkSelectQuery(query, "withSortKeyValues")
  const { node } = query
  const columns = getSortColumns(node, "withSortKeyValues")
  if (
    node.rows !== "many" ||
    node.distinct ||
    node.distinctOn.length ||
    node.groupBy.length ||
    mayAggregate(node, node.projections, node.orderBy, node.distinctOn)
  ) {
    throw new Error(
      "withSortKeyValues requires many rows without distinct, distinctOn, grouping or possible aggregates",
    )
  }

  const positions: number[] = []
  let width = 0
  for (const field of node.projections) {
    if (isFixedSelection(field)) continue
    // An application read expression can replace the SQL value before it reaches the driver.
    if (!isNestedSelection(field) && field.nested === undefined && field.type.read === undefined) {
      const index = columns.findIndex(column => isSameValue(field.expression, column))
      if (index >= 0) positions[index] = width
    }
    width++
  }
  let extended: SelectedNode[] | undefined
  let alias = 0
  for (let index = 0; index < columns.length; index++) {
    if (positions[index] !== undefined) continue
    let key: string
    do {
      key = `$sort${++alias}`
    } while (node.projections.some(field => field.key === key))
    positions[index] = width++
    // Select the column itself so both the driver and nested packing give its PostgreSQL text.
    extended ??= node.projections.slice()
    extended.push(Object.freeze({ key, expression: columns[index]!, type: text }))
  }

  const projections = extended ?? node.projections
  const conversion: ResultConversion = Object.freeze({
    maps: node.conversion?.maps,
    transform: undefined,
    attach: Object.freeze({
      extra: projections.length - node.projections.length,
      apply(item: unknown, row: readonly unknown[]) {
        const sortKeyValues: Record<string, string | null> = {}
        for (let index = 0; index < columns.length; index++) {
          const value = row[positions[index]!]
          if (value !== null && typeof value !== "string") {
            throw new TypeError("Expected PostgreSQL text or NULL for a sort column")
          }
          sortKeyValues[columns[index]!.key] = value
        }
        return { item, sortKeyValues }
      },
    }),
  })
  return new TransformedQuery(Object.freeze({ ...node, projections, conversion }), query.db)
}

/**
 * Converts the PostgreSQL text from `withSortKeyValues` into operands of `after` or `before` on a query with the same sort columns.
 *
 * The database must accept each column's output as input of its declared cast type without changing its value.
 * PostgreSQL validates the text of each non-null value when the statement runs.
 */
export function createKeysetAnchor<Q extends AnySelectQuery>(
  query: Q,
  values: SortKeyText,
): SortKeyValues<StateOf<Q>["table"]> {
  checkSelectQuery(query, "createKeysetAnchor")
  const columns = getSortColumns(query.node, "createKeysetAnchor")
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    Object.keys(values).length !== columns.length
  ) {
    throw new TypeError("Expected the values of exactly the sort columns")
  }
  const anchor: Record<string, unknown> = {}
  for (const { key } of columns) {
    const value = Object.hasOwn(values, key) ? values[key] : undefined
    const { type } = requireColumn(query.table, key)
    if (
      value === null
        ? !type.isNullable && !isQueryRows(query.table)
        : typeof value !== "string" || value.includes("\0") || !value.isWellFormed()
    ) {
      throw new TypeError(`Invalid sort value for column "${key}"`)
    }
    // An untyped parameter bypasses application encoders, even for NULL.
    // The cast keeps the parameter's nullness visible to the native keyset filter.
    anchor[key] = toExpression(
      createNode({ kind: "cast", operand: toValueNode(value), type }),
      type,
    )
  }
  return anchor as SortKeyValues<StateOf<Q>["table"]>
}

// The text of a value is cast to the type of its column, and the type of an expression tells only how to decode it, such as `text` of a `char(3)` value, which the cast would compare in another way.
/** Collects each column once, even when the order repeats it or includes its NULL rank, rejecting a column whose PostgreSQL type is not known. */
function getSortColumns(node: QueryNode, method: string): ColumnRefNode[] {
  const columns: ColumnRefNode[] = []
  if (!node.orderBy.length) throw new Error(`${method} requires an order of the query`)
  for (let index = 0; index < node.orderBy.length; index++) {
    const column = getKeysetColumn(node, index, method)
    if (column !== node.orderBy[index]!.expression) index++
    if (!hasKnownSqlType(column)) {
      throw new Error(
        `${method} cannot sort by "${column.key}": in a query passed to from, it must be a column of a table or a count; pass its value to after or before instead`,
      )
    }
    if (!columns.some(other => other.key === column.key)) columns.push(column)
  }
  return columns
}
