import type { ExpressionNode, OrderNode, SourceNode } from "../ast/nodes"
import type { QuerySources } from "../ast/references"
import { bindsReference, visitNodes } from "../ast/references"

import { isAggregateProjection } from "./aggregate"
import type { QueryNode, SelectedNode } from "./node"
import { isFixedSelection, isNestedSelection, isVaryingSelection } from "./node"
import { isCteRows, isQueryRows } from "./query-source"

/** Statement whose aggregates are looked for. */
interface AggregateScope {
  readonly sources: QuerySources
  /** Whether any SQL fragment that is not `scalar` counts as an aggregate of the rows of `sources`, as `mayAggregate` describes. */
  readonly anyFragment: boolean
}

/**
 * Tells whether a statement without groups over `sources` may aggregate its rows into one row, by its `fields`, the expressions of `orderBy`, and `keys`.
 *
 * PostgreSQL assigns an aggregate whose arguments refer only to `sources` to the statement, also from a nested query, and SQL fragments are not parsed, so it is conservative, as `mayAggregateSources` is.
 *
 * What counts are an `aggregate` node and a `raw` node that is not `scalar`, such as of `sql`: any of the statement itself, and one of a nested query that interpolates a column of `sources` or a query.
 * With `anyFragment`, every such `raw` node of a nested query counts too, since its text may name a column of `sources`, such as `count(name)`, and so does every `fragment` node, such as of `identifier` or `unsafeSql`.
 * A check that rejects a query leaves `anyFragment` out, so that it takes the queries whose fragments aggregate nothing.
 */
export function mayAggregate(
  sources: QuerySources,
  fields: readonly SelectedNode[],
  orderBy: readonly OrderNode[],
  keys: readonly ExpressionNode[],
  anyFragment = false,
): boolean {
  const scope: AggregateScope = { sources, anyFragment }
  return (
    fields.some(field => fieldMayAggregate(field, scope, true)) ||
    orderBy.some(order => holdsAggregate(order.expression, scope, true)) ||
    keys.some(key => holdsAggregate(key, scope, true))
  )
}

/** Tells whether `field` may aggregate the rows of the sources of `scope`, as `holdsAggregate` tells of an expression, also of a fallback of `coalesce` of an aggregate; nested rows hold a query nested in the statement. */
function fieldMayAggregate(field: SelectedNode, scope: AggregateScope, own: boolean): boolean {
  // A varying field is read from the rows of a union, whose queries `sourceMayAggregate` checks.
  if (isFixedSelection(field) || isVaryingSelection(field)) {
    return false
  }
  if (isNestedSelection(field)) {
    return queryMayAggregate(field.query, scope)
  }
  return (
    holdsAggregate(field.expression, scope, own) ||
    (isAggregateProjection(field) &&
      field.fallbacks.some(fallback => holdsAggregate(fallback, scope, own)))
  )
}

/**
 * Tells whether `node` holds what may aggregate the rows of the sources of `scope`, by the rules of `mayAggregate`, where `own` tells an expression of the statement itself from one of a query nested in it.
 *
 * A `raw` node marked `scalar` aggregates nothing itself, so only its values are checked.
 */
function holdsAggregate(node: ExpressionNode, scope: AggregateScope, own: boolean): boolean {
  let found = false
  visitNodes(node, child => {
    if (found) {
      return
    }
    if (child.kind === "aggregate" || (child.kind === "raw" && child.scalar !== true)) {
      found =
        own || (scope.anyFragment && child.kind === "raw") || refersToSources(child, scope.sources)
    } else if (child.kind === "fragment") {
      found = scope.anyFragment
    } else if (child.kind === "nestedQuery") {
      found = queryMayAggregate(child.query, scope)
    } else if (child.kind === "inQuery" && child.query.kind === "nestedQuery") {
      found = queryMayAggregate(child.query.query, scope)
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

/** Tells whether `query`, nested in a statement over the sources of `scope`, holds in any clause, or in the fields that `distinct` compares for an aggregate or `exists`, an aggregate or a SQL fragment that may aggregate their rows, as `holdsAggregate` tells. */
function queryMayAggregate(query: QueryNode, scope: AggregateScope): boolean {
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
    query.projections.some(field => fieldMayAggregate(field, scope, false)) ||
    // Without `distinct`, an aggregate or `exists` reads a replaced field only through a key, which is checked below.
    (query.distinct &&
      (query.replacedFields?.some(field => fieldMayAggregate(field, scope, false)) ?? false)) ||
    expressions.some(node => node !== undefined && holdsAggregate(node, scope, false)) ||
    query.groupBy.some(key => holdsAggregate(key, scope, false)) ||
    query.orderBy.some(order => holdsAggregate(order.expression, scope, false)) ||
    query.distinctOn.some(key => holdsAggregate(key, scope, false)) ||
    query.joins.some(
      join => holdsAggregate(join.on, scope, false) || sourceMayAggregate(join.source, scope),
    ) ||
    sourceMayAggregate(query.from, scope)
  )
}

/** Tells whether a query of `source` may aggregate the rows of the sources of `scope`, as `queryMayAggregate` tells; that of `cte` does not, since its definition sees no source outside it. */
function sourceMayAggregate(source: SourceNode, scope: AggregateScope): boolean {
  return (
    source.kind === "table" &&
    isQueryRows(source.table) &&
    !isCteRows(source.table) &&
    source.table.queries.some(query => queryMayAggregate(query, scope))
  )
}
