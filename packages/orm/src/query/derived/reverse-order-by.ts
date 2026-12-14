import type { OrderNode } from "../../ast/nodes"
import type { AnySelectQuery } from "../select"
import { derive, SelectQuery } from "../select"

// A standalone function lets a bundler drop the reversal even when the application uses `orderBy`.
/**
 * Reverses the sort direction and `NULL` placement of each sort key of `query`, keeping the keys in the same sequence.
 *
 * Call `reverseOrderBy(query)` or `query.use(reverseOrderBy)`.
 * `distinctOn`, `limit`, and `offset` choose rows in the reversed order.
 * Earlier filters, including `after` and `before`, stay unchanged.
 * Without sort keys, returns `query` itself.
 */
export function reverseOrderBy<Q extends AnySelectQuery>(query: Q): Q {
  // A helper can receive a mutation at runtime even though its parameter is typed as a select query.
  if (!(query instanceof SelectQuery)) {
    throw new TypeError("reverseOrderBy requires a select query")
  }
  const { orderBy } = query.node
  if (orderBy.length === 0) {
    // Deriving a query here would drop the key of `find` even though the query has no order to change.
    return query
  }

  const reversed: OrderNode[] = []
  for (const { expression, direction, nulls } of orderBy) {
    reversed.push(
      Object.freeze({
        expression,
        direction: direction === "asc" ? "desc" : "asc",
        // PostgreSQL reverses the default placement with the direction.
        nulls: nulls === undefined ? undefined : nulls === "first" ? "last" : "first",
      }),
    )
  }
  // The order is not part of the query state.
  return derive(query, { orderBy: reversed }) as Q
}
