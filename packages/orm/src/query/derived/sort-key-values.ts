import type { ColumnRefNode, TableSourceNode } from "../../ast/nodes"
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
import { findKeyFields, getOwnKey, isNullRank, isQueryRowsColumn } from "../keyset"
import { mayAggregate } from "../may-aggregate"
import type { QueryNode, SelectedNode } from "../node"
import { isFixedSelection, isNestedSelection } from "../node"
import { getKeyExpression } from "../order"
import { hasKnownSqlType, mayBeNull } from "../query-source"
import type { AnySelectQuery, SelectQuery } from "../select"
import { checkSelectQuery } from "../select"
import type { ManyRowsQueryState } from "../select-method-state"
import type { SelectedFieldTypesOf } from "../selection"
import type { SelectQueryState, StateOf } from "../state"

// A string index signature alone is assignable to the all-optional column properties of SortKeyValues.
// One explicit property makes TypeScript check for a shared key, and a symbol cannot be a column key.
declare const sortKeyText: unique symbol

/** PostgreSQL text of the sort columns, by column key for those of the table of the query and by the key of the selected field for the others, with `null` for SQL NULL. */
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
 * It sorts by columns of its table and selected columns of joined tables.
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
      // Two keys of the order can name fields of one column.
      for (let index = 0; index < columns.length; index++) {
        if (isSameValue(field.expression, columns[index]!.column)) positions[index] = width
      }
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
    extended.push(Object.freeze({ key, expression: columns[index]!.column, type: text }))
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

/** Values of `after` and `before` of a query of state `S`. */
type AnchorOf<S extends SelectQueryState> = SortKeyValues<
  S["table"],
  SelectedFieldTypesOf<S["fieldTypes"]>
>

/** Column that a query sorts by, and the key of its value in `SortKeyValues`. */
interface SortColumn {
  readonly key: string
  readonly column: ColumnRefNode
}

/**
 * Converts the PostgreSQL text from `withSortKeyValues` into operands of `after` or `before` on a query with the same sort columns, whose values have the same keys.
 *
 * The database must accept each column's output as input of its declared cast type without changing its value.
 * PostgreSQL validates the text of each non-null value when the statement runs.
 */
export function createKeysetAnchor<Q extends AnySelectQuery>(
  query: Q,
  values: SortKeyText,
): AnchorOf<StateOf<Q>> {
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
  for (const { key, column } of columns) {
    const value = Object.hasOwn(values, key) ? values[key] : undefined
    const { type } = requireColumn((column.source as TableSourceNode).table, column.key)
    if (
      value === null
        ? !mayBeNull(column) && !isQueryRowsColumn(column)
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
  return anchor as AnchorOf<StateOf<Q>>
}

// The text of a value is cast to the type of its column, and the type of an expression tells only how to decode it, such as `text` of a `char(3)` value, which the cast would compare in another way.
/** Collects the columns once for each key of their values, even when the order repeats it or includes the NULL rank of the column, rejecting an expression other than a column and a column whose PostgreSQL type is not known. */
function getSortColumns(node: QueryNode, method: string): SortColumn[] {
  const columns: SortColumn[] = []
  if (!node.orderBy.length) throw new Error(`${method} requires an order of the query`)
  for (let index = 0; index < node.orderBy.length; index++) {
    if (isNullRank(node, index)) index++
    const expression = getKeyExpression(node.orderBy[index]!.expression)
    // Checked before `findKeyFields`, which would tell to select an expression.
    if (expression.kind !== "column") {
      throw new Error(
        `${method} sorts only by columns of tables, and by columns and counts that queries passed to from or unionAll select; sort key ${index + 1} of the query is another expression`,
      )
    }
    const name = getOwnKey(node, expression) ?? findKeyFields(node, index, method)[0]!.key
    if (!hasKnownSqlType(expression)) {
      throw new Error(
        `${method} cannot sort by "${name}": in each query passed to from or unionAll, it must be a column of a table or a count; pass its value to after or before instead`,
      )
    }
    if (!columns.some(other => other.key === name)) columns.push({ key: name, column: expression })
  }
  return columns
}
