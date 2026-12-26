import type { QueryFilters } from "../ast/nodes"
import { noJoins } from "../ast/nodes"

import { isAggregateQuery } from "./aggregate"
import { isExistsQuery } from "./exists"
import { mayAggregate } from "./may-aggregate"
import type { MutationNode, QueryNode, RecordQueryNode } from "./node"

/**
 * Tells whether a `Db` resolves `node` from a result without rows without running its statement: a query of rows, an update, or a delete whose user filter as a whole is the constant `FALSE`, such as of `none` or of `in([])`, or an insert without records.
 *
 * The statement of an aggregate query or of a query of `exists` returns one row, so it runs.
 * So does a statement without groups whose expressions may aggregate its rows: a select, also of an update without values, and an update or a delete whose `RETURNING` PostgreSQL rejects.
 * An insert without records never runs, whatever its fields.
 */
export function canSkipStatement(node: QueryNode | RecordQueryNode | MutationNode): boolean {
  // One rule for every call that gives the same filter: contributing/decisions/queries/statements-of-a-false-filter.md.
  switch (node.kind) {
    case "query":
      return (
        isFalseFilter(node.filters) &&
        !isAggregateQuery(node) &&
        !isExistsQuery(node) &&
        // Without rows, a query of groups has no group to aggregate.
        (node.groupBy.length > 0 ||
          // A statement that runs without need costs less than a result that lacks its row, so any SQL fragment counts, also of a nested query.
          !mayAggregate(node, node.projections, node.orderBy, node.distinctOn, true))
      )
    case "insert":
      return node.values.length === 0
    case "update":
    case "delete":
      return (
        isFalseFilter(node.filters) &&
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

/** Tells whether the user filter of `filters` as a whole is the constant `FALSE`, to which `and`, `or`, and `not` reduce constant conditions. */
function isFalseFilter({ user }: QueryFilters): boolean {
  return user?.kind === "boolean" && !user.value
}
