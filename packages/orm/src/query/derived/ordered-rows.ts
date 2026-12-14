import { mayAggregate } from "../may-aggregate"
import type { QueryOf } from "../select"
import { checkSelectQuery } from "../select"
import type { ManyRowsQueryState } from "../select-method-state"

/**
 * Checks the input of a list helper and returns the query unchanged.
 *
 * Requires an ordered query of many rows without a limit, offset or row lock.
 * Without groups, rejects aggregates and SQL fragments that could combine several rows.
 * The caller must choose an order that tells every row apart.
 */
export function requireOrderedRows<Q extends QueryOf<ManyRowsQueryState>>(query: Q): Q {
  checkSelectQuery(query, "requireOrderedRows")
  const node = query.node
  if (node.rows !== "many" || !node.orderBy.length) {
    throw new Error("Expected an ordered query of many rows")
  }
  if (node.limit !== undefined || node.offset !== undefined || node.lock !== undefined) {
    throw new Error("Expected a query without limit, offset or a row lock")
  }
  if (
    !node.groupBy.length &&
    mayAggregate(node.from, node.projections, node.orderBy, node.distinctOn)
  ) {
    throw new Error("The query may aggregate its rows without groupBy")
  }
  return query
}
