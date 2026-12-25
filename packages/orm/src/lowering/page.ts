// Statement of a query that evaluates its nested queries only over the rows of its page, which it reads from a derived source.

import type {
  ExpressionNode,
  OrderNode,
  ProjectionNode,
  ScalarProjection,
  SelectNode,
  SourceNode,
  UnfrozenSelectNode,
} from "../ast/nodes"
import { createNode, noFilters, noJoins } from "../ast/nodes"
import { findValueProjection } from "../ast/projections"
import {
  bindsReference,
  collectColumnKeys,
  mayAggregateSources,
  visitNodes,
} from "../ast/references"
import type { SqlSelectedNode } from "../query/node"
import { isNestedSelection } from "../query/node"
import { text } from "../type/builtins/text"

import { deriveOrderedSource } from "./order"

/**
 * Lowers `query`, the statement of a query on its table that sorts by its sort expressions, to a statement that evaluates its nested queries, apart from those that it sorts by, groups by, or compares, over the rows of a derived page, or returns `undefined` for a query that keeps its page on its table.
 * `queryFields` are the fields of the query without fixed fields, whose lowered projections the statement has in the same order.
 * The derived source applies `DISTINCT ON`, the filters, the keys and the condition of the groups, the order, the limit, and the offset, and replaces the occurrence of the table.
 * It selects each key of `distinctOn` that it does not select otherwise, so that it has a select list, which PostgreSQL requires with `DISTINCT ON`, and evaluates each key once; a key of `groupBy` needs no projection of its own, since it compiles as the position of a projection that has its value or as its expression.
 *
 * A query keeps its page on its table without an offset and `distinctOn`, without nested queries that the page would evaluate over its rows, when `mayAggregateSources` tells that such a nested query may aggregate the rows of the query, which the limit and the offset apply after, or when such a nested query reads a column of a joined source, which the derived source does not replace.
 *
 * The source selects the columns of the table that the fields and the nested queries of the query read, under their keys, and the other scalar fields of the query, which it evaluates before the limit and the offset as the query would, such as a window function over all its rows or an aggregate of a group.
 * A field of an aggregate or of `exists` that the query sorts by or that is a key is such a scalar field: the order and the keys need its value for every row.
 * A column that no field reads stays out of the source, which could not select it beside an aggregate of a SQL fragment, such as `count(*)`.
 * The order of a derived source does not carry into the query that reads it, so the statement sorts the rows of the page again by the sort keys of the source.
 * The caller freezes the statement after optionally replacing sort expressions with projection positions.
 */
export function lowerPage(
  query: SelectNode<SourceNode>,
  queryFields: readonly SqlSelectedNode[],
): UnfrozenSelectNode<SourceNode> | undefined {
  const { projections, orderBy, groupBy, distinctOn, offset } = query
  // The derived source of the rows of a query replaces the occurrence that the fields refer to, and so does the page.
  const from = query.from.kind === "derived" ? query.from.replaces! : query.from
  // PostgreSQL evaluates the select list also for the rows that an offset skips, so the nested queries of a page after an offset read its rows from a derived source.
  // Without a limit, it evaluates the select list of `DISTINCT ON` also for the rows after the first of each group, so the nested queries of a query of `distinctOn` read its first rows from a derived source too.
  // A query of `distinct` compares the values of all its fields to choose the rows of the page, so it evaluates them for every row anyway.
  // A query with a row lock stays on its table too, since PostgreSQL evaluates the select list below the lock there, whereas a derived page would lock its rows before the nested queries that read them lock theirs.
  if (
    (offset === undefined && distinctOn === undefined) ||
    query.distinct ||
    query.lock !== undefined ||
    !queryFields.some((field, index) =>
      isPagedField(field, projections[index]!, orderBy, groupBy, distinctOn),
    )
  ) {
    return undefined
  }
  const columnKeys = new Set<string>()
  const fields: ScalarProjection[] = []
  // Keys of the source of the scalar fields other than columns of the table, by the position of the field, which no column key takes.
  const fieldKeys: (string | undefined)[] = []
  for (let index = 0; index < projections.length; index++) {
    const { expression } = projections[index]!
    let key: string | undefined
    if (isPagedField(queryFields[index]!, projections[index]!, orderBy, groupBy, distinctOn)) {
      if (mayAggregateSources(expression, query) || readsJoins(expression, query)) {
        return undefined
      }
      collectColumnKeys(expression, from, columnKeys)
    } else if (expression.kind === "column" && expression.source === from) {
      columnKeys.add(expression.key)
    } else {
      key = `$field${index + 1}`
      // A projection of the source is never decoded, so its type `text` only completes it.
      fields.push(Object.freeze({ key, expression, type: text }))
    }
    fieldKeys.push(key)
  }
  const sourced: ScalarProjection[] = []
  for (const key of columnKeys) {
    sourced.push(
      Object.freeze({
        key,
        expression: createNode({ kind: "column", source: from, key }),
        type: text,
      }),
    )
  }
  for (const field of fields) {
    sourced.push(field)
  }
  if (distinctOn !== undefined) {
    for (let index = 0; index < distinctOn.length; index++) {
      const key = distinctOn[index]!
      if (findValueProjection(sourced, key) === -1) {
        sourced.push(Object.freeze({ key: `$key${index + 1}`, expression: key, type: text }))
      }
    }
  }
  const page = deriveOrderedSource(
    {
      kind: "select",
      from: query.from,
      joins: query.joins,
      projections: sourced,
      filters: query.filters,
      groupBy,
      having: query.having,
      orderBy,
      limit: query.limit,
      offset,
      distinctOn,
      rows: "many",
      value: false,
      guaranteedBy: undefined,
    },
    true,
    offset,
    from,
  )
  const selected: ProjectionNode[] = []
  for (let index = 0; index < projections.length; index++) {
    const projection = projections[index]!
    const key = fieldKeys[index]
    selected.push(
      key === undefined
        ? projection
        : Object.freeze({
            key: projection.key,
            expression: createNode({ kind: "column", source: page.source, key }),
            type: (projection as ScalarProjection).type,
          }),
    )
  }
  return {
    kind: "select",
    from: page.source,
    joins: noJoins,
    projections: selected,
    filters: noFilters,
    orderBy: page.order,
    limit: undefined,
    offset: undefined,
    rows: query.rows,
    value: query.value,
    guaranteedBy: query.guaranteedBy,
    recordTemplate: query.recordTemplate,
    variants: query.variants,
  }
}

/** Tells whether `node`, a nested query of `query`, reads a column of a source joined in `query`. */
function readsJoins(node: ExpressionNode, { joins }: SelectNode): boolean {
  if (joins.length === 0) {
    return false
  }
  const joined = { from: undefined, joins }
  let found = false
  visitNodes(node, child => {
    if (child.kind === "column" && bindsReference(joined, child.source)) {
      found = true
    }
    return found
  })
  return found
}

/**
 * Tells whether `field`, a field of a query lowered to `projection`, is a nested query that a derived page evaluates only over its rows: one that no sort key of `orderBy`, the lowered order, sorts by, and that is none of `groupBy` and `distinctOn`, the lowered keys of the query.
 *
 * The query evaluates a field that it sorts by, groups by, or compares, of an aggregate or of `exists`, for every row anyway.
 */
function isPagedField(
  field: SqlSelectedNode,
  projection: ProjectionNode,
  orderBy: readonly OrderNode[],
  groupBy: readonly ExpressionNode[] | undefined,
  distinctOn: readonly ExpressionNode[] | undefined,
): boolean {
  if (!isNestedSelection(field)) {
    return false
  }
  const { expression } = projection
  return (
    !orderBy.some(order => order.expression === expression) &&
    (groupBy === undefined || !groupBy.includes(expression)) &&
    (distinctOn === undefined || !distinctOn.includes(expression))
  )
}
