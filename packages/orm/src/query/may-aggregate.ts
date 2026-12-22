import type { ExpressionNode, OrderNode } from "../ast/nodes"
import type { QuerySources } from "../ast/references"
import { bindsReference, visitNodes } from "../ast/references"

import { isAggregateProjection } from "./aggregate"
import type { QueryNode, SelectedNode } from "./node"
import { isFixedSelection, isNestedSelection } from "./node"

/**
 * Tells whether a statement without groups over `sources` may aggregate its rows into one row: whether its `fields`, the expressions of `orderBy`, or `keys` hold an `aggregate` node or a SQL fragment that is not `scalar`, or a query nested in them holds one that refers to a column of `sources`.
 *
 * PostgreSQL assigns an aggregate whose arguments refer only to `sources` to the statement, also from a nested query, and SQL fragments are not parsed, so it is conservative, as `mayAggregateSources` is.
 */
export function mayAggregate(
  sources: QuerySources,
  fields: readonly SelectedNode[],
  orderBy: readonly OrderNode[],
  keys: readonly ExpressionNode[],
): boolean {
  return (
    fields.some(field => fieldMayAggregate(field, sources, true)) ||
    orderBy.some(order => holdsAggregate(order.expression, sources, true)) ||
    keys.some(key => holdsAggregate(key, sources, true))
  )
}

/** Tells whether `field` may aggregate the rows of `sources`, as `holdsAggregate` tells of an expression, also of a fallback of `coalesce` of an aggregate; nested rows hold a query nested in the statement. */
function fieldMayAggregate(field: SelectedNode, sources: QuerySources, own: boolean): boolean {
  if (isFixedSelection(field)) {
    return false
  }
  if (isNestedSelection(field)) {
    return queryMayAggregate(field.query, sources)
  }
  return (
    holdsAggregate(field.expression, sources, own) ||
    (isAggregateProjection(field) &&
      field.fallbacks.some(fallback => holdsAggregate(fallback, sources, own)))
  )
}

/**
 * Tells whether `node` may aggregate the rows of `sources`: with `own`, for an expression of the statement over `sources`, whether it holds an `aggregate` node or a SQL fragment, and otherwise, or in a query nested in it, whether it holds one that refers to a column of `sources` or holds a query.
 *
 * A SQL fragment marked `scalar` aggregates nothing itself, so only its values are checked.
 */
function holdsAggregate(node: ExpressionNode, sources: QuerySources, own: boolean): boolean {
  let found = false
  visitNodes(node, child => {
    if (found) {
      return
    }
    if (child.kind === "aggregate" || (child.kind === "raw" && child.scalar !== true)) {
      found = own || refersToSources(child, sources)
    } else if (child.kind === "nestedQuery") {
      found = queryMayAggregate(child.query, sources)
    } else if (child.kind === "inQuery" && child.query.kind === "nestedQuery") {
      found = queryMayAggregate(child.query.query, sources)
    }
  })
  return found
}

/** Tells whether `node` refers to a column of `sources` or holds a query, whose references `visitNodes` does not reach, so that it may refer to one. */
function refersToSources(node: ExpressionNode, sources: QuerySources): boolean {
  let found = false
  visitNodes(node, child => {
    found ||=
      (child.kind === "column" && bindsReference(sources, child.source)) ||
      child.kind === "nestedQuery" ||
      (child.kind === "inQuery" && child.query.kind === "nestedQuery")
  })
  return found
}

/** Tells whether `query`, nested in a statement over `sources`, holds in any clause, or in the fields that `distinctFields` keeps, an aggregate or a SQL fragment that may aggregate the rows of `sources`, as `holdsAggregate` tells. */
function queryMayAggregate(query: QueryNode, sources: QuerySources): boolean {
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
    query.projections.some(field => fieldMayAggregate(field, sources, false)) ||
    (query.distinctFields?.some(field => fieldMayAggregate(field, sources, false)) ?? false) ||
    expressions.some(node => node !== undefined && holdsAggregate(node, sources, false)) ||
    query.groupBy.some(key => holdsAggregate(key, sources, false)) ||
    query.orderBy.some(order => holdsAggregate(order.expression, sources, false)) ||
    query.distinctOn.some(key => holdsAggregate(key, sources, false))
  )
}
