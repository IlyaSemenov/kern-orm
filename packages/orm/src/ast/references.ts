// Column references of SQL AST nodes at any depth, including the queries nested in them.

import type { DerivedQueryNode, ExpressionNode, JoinNode, SelectNode, SourceNode } from "./nodes"

/** Adds to `keys` the key of each column reference to `source` in `node` at any depth, including the queries nested in it. */
export function collectColumnKeys(
  node: ExpressionNode,
  source: SourceNode,
  keys: Set<string>,
): void {
  visitNodes(node, child => {
    if (child.kind === "column" && child.source === source) {
      keys.add(child.key)
    }
  })
}

/** Sources of a query, such as of a statement or before lowering: the one of `FROM` and those joined to it. */
export interface QuerySources {
  readonly from: SourceNode | undefined
  readonly joins: readonly JoinNode[]
}

/**
 * Tells whether `node` holds, at any depth, what may aggregate the rows of `query`: an `aggregate` node or a SQL fragment that is not `scalar` and refers to a column of a source of `query` at any depth, also in the queries nested in it.
 *
 * PostgreSQL assigns an aggregate whose arguments and filter refer only to the sources of an enclosing query to that query, also through a query nested in them ([PostgreSQL](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES)), so such a call in a nested query, such as `sum` of a column of the parent row, aggregates the rows of `query`.
 * Lowering does not parse SQL fragments to identify their aggregates, so a fragment counts as such a call, unless it is marked `scalar`, whose values alone are checked.
 *
 * It is conservative: an aggregate whose arguments read both `query` and its own query belongs to its own query, yet it counts, since this walk cannot tell a source of the query that holds the aggregate from one of an enclosing query.
 * So does a fragment that aggregates nothing but is not marked `scalar`, also one that reads `query` only through a query correlated with it, such as of a relation.
 */
export function mayAggregateSources(node: ExpressionNode, query: QuerySources): boolean {
  let found = false
  const check = (value: ExpressionNode) => {
    if (value.kind === "column" && bindsReference(query, value.source)) {
      found = true
    }
    return found
  }
  visitNodes(node, child => {
    // A scalar fragment aggregates nothing itself, but its values may.
    if (found || (child.kind !== "aggregate" && (child.kind !== "raw" || child.scalar === true))) {
      return found
    }
    visitNodes(child, check)
    // The check covers the calls in this one too.
    return true
  })
  return found
}

/**
 * Tells whether an aggregate belongs to an enclosing query rather than `query`.
 *
 * Only references free in its arguments, order, and filter decide its owner, as `findFreeReferences` finds them.
 * Without such references, an aggregate of constants belongs to the query that contains it.
 * The node must have been lowered, so that subqueries expose their sources.
 */
export function aggregatesOuterSource(node: ExpressionNode, query: QuerySources): boolean {
  const { local, outer } = findFreeReferences(node, query)
  return outer && !local
}

/**
 * Tells whether `node`, a lowered expression of `query`, refers to columns of its sources and, apart from the sources of the queries nested in it, of no other source, so that an aggregate of it belongs to `query`.
 */
export function readsOnlySources(node: ExpressionNode, query: QuerySources): boolean {
  const { local, outer } = findFreeReferences(node, query)
  return local && !outer
}

/**
 * Finds whether `node` refers to a column of a source of `query` as `local`, and to one of another source as `outer`, at any depth.
 *
 * Columns bound by a subquery of `node` do not count, but references through that subquery to its enclosing queries do.
 */
function findFreeReferences(
  node: ExpressionNode,
  query: QuerySources,
): { local: boolean; outer: boolean } {
  let local = false
  let outer = false
  const queries: SelectNode[] = []
  visitNodes(
    node,
    child => {
      if (local && outer) return true
      if (child.kind !== "column") return
      // Most columns are of the innermost query.
      for (let index = queries.length - 1; index >= 0; index--) {
        if (bindsReference(queries[index]!, child.source)) return
      }
      if (bindsReference(query, child.source)) local = true
      else outer = true
    },
    queries,
  )
  return { local, outer }
}

/** Tells whether a source of `query` binds a reference to `source`. */
export function bindsReference(query: QuerySources, source: SourceNode): boolean {
  return findSource(query, source) !== undefined
}

/** Returns the source of `query` that binds a reference to `source`, or `undefined` without one. */
export function findSource(query: QuerySources, source: SourceNode): SourceNode | undefined {
  if (bindsSource(query.from, source)) {
    return query.from
  }
  for (const join of query.joins) {
    if (bindsSource(join.source, source)) {
      return join.source
    }
  }
  return undefined
}

/** Tells whether a declared source binds a reference, including the table occurrence a derived source replaces. */
function bindsSource(declared: SourceNode | undefined, source: SourceNode): boolean {
  return declared === source || (declared?.kind === "derived" && declared.replaces === source)
}

/**
 * Calls `visit` for `node` and each expression node in it at any depth, including the queries nested in it, apart from the nodes in a node for which `visit` returns `true`.
 * When supplied, `queries` holds the nested queries enclosing each node passed to `visit`.
 *
 * Before lowering, a query in an expression, a `nestedQuery` node, is passed to `visit` without its nodes, which are of a semantic query rather than of a statement, and the `nestedQuery` node of the query of `inQuery` is not passed at all: `visit` reads it from the `inQuery` node.
 */
export function visitNodes(
  node: ExpressionNode,
  visit: (node: ExpressionNode) => boolean | void,
  queries?: SelectNode[],
): void {
  if (visit(node) === true) {
    return
  }
  switch (node.kind) {
    case "column":
    case "aliasColumn":
    case "alias":
    case "param":
    case "boolean":
    case "literal":
    case "fragment":
    case "name":
    // `where` resolves an object of column values, and lowering replaces a query in an expression, before a statement compiles them.
    case "values":
    case "nestedQuery":
      return
    case "selectedField":
    case "computed":
      visitNodes(node.expression, visit, queries)
      return
    case "cast":
    case "read":
    case "not":
    case "nullTest":
      visitNodes(node.operand, visit, queries)
      return
    case "and":
    case "or":
      for (const operand of node.operands) {
        visitNodes(operand, visit, queries)
      }
      return
    case "comparison":
    case "binary":
      visitNodes(node.left, visit, queries)
      visitNodes(node.right, visit, queries)
      return
    case "between":
      visitNodes(node.operand, visit, queries)
      visitNodes(node.low, visit, queries)
      visitNodes(node.high, visit, queries)
      return
    case "in":
      visitNodes(node.operand, visit, queries)
      for (const item of node.list) {
        visitNodes(item, visit, queries)
      }
      return
    case "inQuery":
      visitNodes(node.operand, visit, queries)
      if (node.query.kind === "select") {
        visitQuery(node.query, visit, queries)
      }
      return
    case "raw":
      for (const value of node.values) {
        visitNodes(value, visit, queries)
      }
      return
    case "subquery":
    case "exists":
    case "textSubquery":
      visitQuery(node.query, visit, queries)
      return
    case "aggregate":
      for (const argument of node.arguments) {
        visitNodes(argument, visit, queries)
      }
      for (const order of node.orderBy) {
        visitNodes(order.expression, visit, queries)
      }
      if (node.filter !== undefined) {
        visitNodes(node.filter, visit, queries)
      }
      return
    default:
      node satisfies never
  }
}

/**
 * Calls `visit` for each expression node in the clauses and the derived sources of `query` at any depth, as `visitNodes` does, apart from the queries of common table expressions, whose nodes no enclosing query sees.
 * When supplied, `queries` holds the nested queries enclosing each node passed to `visit`; this call adds `query`, or each query of a union in turn, for its duration.
 */
function visitQuery(
  query: DerivedQueryNode,
  visit: (node: ExpressionNode) => boolean | void,
  queries?: SelectNode[],
): void {
  switch (query.kind) {
    case "union":
      for (const member of query.queries) {
        visitQuery(member, visit, queries)
      }
      return
    // It refers to no source of the queries that read it.
    case "cte":
      return
    case "select":
      break
    default:
      query satisfies never
  }
  queries?.push(query)
  const { from, filters } = query
  if (from?.kind === "derived") {
    visitQuery(from.query, visit, queries)
  }
  for (const join of query.joins) {
    if (join.source.kind === "derived") {
      visitQuery(join.source.query, visit, queries)
    }
    visitNodes(join.on, visit, queries)
  }
  if (query.distinctOn !== undefined) {
    for (const key of query.distinctOn) {
      visitNodes(key, visit, queries)
    }
  }
  for (const projection of query.projections) {
    visitNodes(projection.expression, visit, queries)
  }
  if (filters.relation !== undefined) {
    visitNodes(filters.relation, visit, queries)
  }
  if (filters.scope !== undefined) {
    visitNodes(filters.scope, visit, queries)
  }
  if (filters.user !== undefined) {
    visitNodes(filters.user, visit, queries)
  }
  if (query.groupBy !== undefined) {
    for (const key of query.groupBy) {
      visitNodes(key, visit, queries)
    }
  }
  if (query.having !== undefined) {
    visitNodes(query.having, visit, queries)
  }
  for (const order of query.orderBy) {
    visitNodes(order.expression, visit, queries)
  }
  if (query.limit !== undefined) {
    visitNodes(query.limit, visit, queries)
  }
  if (query.offset !== undefined) {
    visitNodes(query.offset, visit, queries)
  }
  queries?.pop()
}
