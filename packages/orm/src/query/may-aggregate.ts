import type { ExpressionNode, OrderNode, SourceNode } from "../ast/nodes"
import { visitNodes } from "../ast/references"

import { isAggregateProjection } from "./aggregate"
import type { QueryNode, SelectedNode } from "./node"
import { isFixedSelection, isNestedSelection } from "./node"

/**
 * Tells whether a statement without groups over `source` may aggregate its rows into one row: whether its `fields`, the expressions of `orderBy`, or `keys` hold an `aggregate` node or a SQL fragment that is not `scalar`, or a query nested in them holds one that refers to a column of `source`.
 *
 * PostgreSQL assigns an aggregate whose arguments refer only to `source` to the statement, also from a nested query, and SQL fragments are not parsed, so it is conservative, as `mayAggregateSource` is.
 */
export function mayAggregate(
  source: SourceNode,
  fields: readonly SelectedNode[],
  orderBy: readonly OrderNode[],
  keys: readonly ExpressionNode[],
): boolean {
  return (
    fields.some(field => fieldMayAggregate(field, source, true)) ||
    orderBy.some(order => holdsAggregate(order.expression, source, true)) ||
    keys.some(key => holdsAggregate(key, source, true))
  )
}

/** Tells whether `field` may aggregate the rows of `source`, as `holdsAggregate` tells of an expression, also of a fallback of `coalesce` of an aggregate; nested rows hold a query nested in the statement. */
function fieldMayAggregate(field: SelectedNode, source: SourceNode, own: boolean): boolean {
  if (isFixedSelection(field)) {
    return false
  }
  if (isNestedSelection(field)) {
    return queryMayAggregate(field.query, source)
  }
  return (
    holdsAggregate(field.expression, source, own) ||
    (isAggregateProjection(field) &&
      field.fallbacks.some(fallback => holdsAggregate(fallback, source, own)))
  )
}

/**
 * Tells whether `node` may aggregate the rows of `source`: with `own`, for an expression of the statement over `source`, whether it holds an `aggregate` node or a SQL fragment, and otherwise, or in a query nested in it, whether it holds one that refers to a column of `source` or holds a query.
 *
 * A SQL fragment marked `scalar` aggregates nothing itself, so only its values are checked.
 */
function holdsAggregate(node: ExpressionNode, source: SourceNode, own: boolean): boolean {
  let found = false
  visitNodes(node, child => {
    if (found) {
      return
    }
    if (child.kind === "aggregate" || (child.kind === "raw" && child.scalar !== true)) {
      found = own || refersToSource(child, source)
    } else if (child.kind === "nestedQuery") {
      found = queryMayAggregate(child.query, source)
    } else if (child.kind === "inQuery" && child.query.kind === "nestedQuery") {
      found = queryMayAggregate(child.query.query, source)
    }
  })
  return found
}

/** Tells whether `node` refers to a column of `source` or holds a query, whose references `visitNodes` does not reach, so that it may refer to one. */
function refersToSource(node: ExpressionNode, source: SourceNode): boolean {
  let found = false
  visitNodes(node, child => {
    found ||=
      (child.kind === "column" && child.source === source) ||
      child.kind === "nestedQuery" ||
      (child.kind === "inQuery" && child.query.kind === "nestedQuery")
  })
  return found
}

/** Tells whether `query`, nested in a statement over `source`, holds in any clause, or in the fields that `distinctFields` keeps, an aggregate or a SQL fragment that may aggregate the rows of `source`, as `holdsAggregate` tells. */
function queryMayAggregate(query: QueryNode, source: SourceNode): boolean {
  const { filters } = query
  const expressions: (ExpressionNode | undefined)[] = [
    filters.relation,
    filters.scope,
    filters.user,
    query.having,
    query.limit,
    query.offset,
  ]
  return (
    query.projections.some(field => fieldMayAggregate(field, source, false)) ||
    (query.distinctFields?.some(field => fieldMayAggregate(field, source, false)) ?? false) ||
    expressions.some(node => node !== undefined && holdsAggregate(node, source, false)) ||
    query.groupBy.some(key => holdsAggregate(key, source, false)) ||
    query.orderBy.some(order => holdsAggregate(order.expression, source, false)) ||
    query.distinctOn.some(key => holdsAggregate(key, source, false))
  )
}
