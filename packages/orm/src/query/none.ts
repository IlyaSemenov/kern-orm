// Queries of `none`: the filters that choose no row, and the statements of them that a `Db` resolves without running.

import type { QueryFilters } from "../ast/nodes"
import { falseNode, noJoins } from "../ast/nodes"

import { isAggregateQuery } from "./aggregate"
import { isExistsQuery } from "./exists"
import { mayAggregate } from "./may-aggregate"
import type { MutationNode, QueryNode, RecordQueryNode } from "./node"

/** Creates query filters of `none`, which choose no row: `filters` with the user filter `FALSE` and the mark of `none`. */
export function addNoneFilter(filters: QueryFilters): QueryFilters {
  // `FALSE AND x` is `FALSE`, so the previous user filters, which `FALSE` replaces, choose no other rows.
  return Object.freeze({ ...filters, user: falseNode, none: true })
}

/**
 * Tells whether the statement of `node` returns and changes no row because of `none`, so that a `Db` resolves it from a result without rows without running it: of a query of rows, of an update, or of a delete.
 *
 * The statement of an aggregate query or of a query of `exists` returns one row, so it runs.
 * So does a statement without groups whose expressions may aggregate its rows: a query, an update without values, which compiles to a select, and a mutation whose `RETURNING` PostgreSQL rejects.
 */
export function isNoneStatement(node: QueryNode | RecordQueryNode | MutationNode): boolean {
  switch (node.kind) {
    case "query":
      return (
        node.filters.none === true &&
        !isAggregateQuery(node) &&
        !isExistsQuery(node) &&
        // Without rows, a query of groups has no group to aggregate.
        (node.groupBy.length > 0 ||
          // A statement that runs without need costs less than a result that lacks its row, so any SQL fragment counts, also of a nested query.
          !mayAggregate(node, node.projections, node.orderBy, node.distinctOn, true))
      )
    case "update":
    case "delete":
      return (
        node.filters.none === true &&
        (node.returning === undefined ||
          !mayAggregate(
            { from: node.target, joins: noJoins },
            node.returning,
            [],
            [],
            // Only the select of an update without values may return an aggregated row, while running another mutation would fire the triggers of its statement.
            node.kind === "update" && node.set.length === 0,
          ))
      )
    default:
      return false
  }
}
