// Moving the filters, the order, and the limit of a page over a union into its queries, so that each gives no more rows than the page can need.

import type {
  ColumnRefNode,
  ExpressionNode,
  OrderNode,
  QueryFilters,
  TableSourceNode,
} from "../ast/nodes"
import { createNode } from "../ast/nodes"
import { visitNodes } from "../ast/references"
import { mayAggregate } from "../query/may-aggregate"
import type { QueryNode } from "../query/node"
import { getKeyExpression } from "../query/order"
import { findKnownCastType, isQueryRows } from "../query/query-source"

import type { LoweringContext } from "./context"

/** Clauses of a page over a union that each of its queries applies to its own rows. */
export interface UnionClauses {
  /** Filters, which the outer query then lacks. */
  readonly filters: QueryFilters
  /** Order, which the outer query keeps to sort the rows of the queries together. */
  readonly orderBy: readonly OrderNode[]
  /** Sum of the limit and the offset of the page, which can consist of the first rows of one query. */
  readonly limit: ExpressionNode
}

/** Largest number of parameters that the copies of clauses add to a statement, such as of a long list of `in`: a small part of the 65535 that PostgreSQL takes. */
const maxCopiedParameters = 10_000

// Why the limit applies inside the queries: contributing/decisions/queries/unions-of-queries.md#a-limit-inside-each-query.
/**
 * Returns the clauses of `node` for the queries of the union that it reads, given its lowered filters and order, or `undefined` when it does not read a union or its result could change.
 *
 * PostgreSQL can apply the filters inside the queries of a union by itself, but not the limit, without which it often reads and sorts all their rows.
 * The filters must move with the limit, since a filter after it would leave the page short.
 *
 * The clauses move only when:
 *
 * - The query gives a row for each row of the union, and none of its fields may read the other rows, as an aggregate or a window function of a SQL fragment does.
 * - The filters give one value for a row at both places, as `canMoveFilter` tells.
 * - Every column of the union in the filters and the order compares alike in each query and in the union, as `isPlainColumn` tells.
 * - The copies, with the earlier ones in the statement of `context`, add at most `maxCopiedParameters` parameters.
 */
export function moveClauses(
  node: QueryNode,
  filters: QueryFilters,
  orderBy: readonly OrderNode[],
  context: LoweringContext,
): UnionClauses | undefined {
  const { from, limit, offset } = node
  if (limit === undefined || !isQueryRows(from.table) || from.table.queries.length === 1) {
    return undefined
  }
  if (
    node.joins.length > 0 ||
    node.groupBy.length > 0 ||
    node.distinct ||
    node.distinctOn.length > 0 ||
    // A source of queries has neither a relation nor a default scope.
    (node.filters.user !== undefined && !canMoveFilter(node.filters.user, from)) ||
    !node.orderBy.every(order => isPlainKey(getKeyExpression(order.expression), from)) ||
    mayAggregate(node, node.projections, node.orderBy, [], true)
  ) {
    return undefined
  }
  // An upper estimate: it counts the filters that leave the query over the union, and an offset, which takes a parameter as the limit does, also where there is none.
  const parameters = (filters.user === undefined ? 0 : countParameters(filters.user)) + 2
  const copied = context.copiedParameters + parameters * from.table.queries.length
  if (copied > maxCopiedParameters) {
    return undefined
  }
  context.copiedParameters = copied
  return {
    filters,
    orderBy,
    limit:
      offset === undefined
        ? limit
        : // Untyped parameters alone would not tell PostgreSQL which `+` to take.
          createNode({
            kind: "raw",
            fragments: ["", "::bigint + ", "::bigint"],
            values: [limit, offset],
            scalar: true,
          }),
  }
}

/** Returns the number of the parameters in `node`. */
function countParameters(node: ExpressionNode): number {
  let count = 0
  visitNodes(node, ({ kind }) => {
    if (kind === "param") {
      count++
    }
  })
  return count
}

/** Tells whether the sort key `node` is a column of `union` that `isPlainColumn` takes. */
function isPlainKey(node: ExpressionNode, union: TableSourceNode): boolean {
  return node.kind === "column" && node.source === union && isPlainColumn(node)
}

/**
 * Tells whether the filter `node` gives one value for a row over `union` and inside the query that gives the row.
 *
 * A query, or SQL text that is not known to be scalar, may give another value at each place, such as `random()`.
 */
function canMoveFilter(node: ExpressionNode, union: TableSourceNode): boolean {
  switch (node.kind) {
    case "column":
      return node.source !== union || isPlainColumn(node)
    case "param":
    case "boolean":
    case "literal":
      return true
    case "cast":
    case "not":
    case "nullTest":
      return canMoveFilter(node.operand, union)
    case "and":
    case "or":
      return node.operands.every(operand => canMoveFilter(operand, union))
    case "comparison":
    case "binary":
      return canMoveFilter(node.left, union) && canMoveFilter(node.right, union)
    case "between":
      return (
        canMoveFilter(node.operand, union) &&
        canMoveFilter(node.low, union) &&
        canMoveFilter(node.high, union)
      )
    case "in":
      return (
        canMoveFilter(node.operand, union) && node.list.every(item => canMoveFilter(item, union))
      )
    case "raw":
      return node.scalar === true && node.values.every(value => canMoveFilter(value, union))
    default:
      return false
  }
}

/**
 * Tells whether every query of a union gives `column` one built-in type without a collation, from a column of a table or a cast, such as of `param`.
 *
 * PostgreSQL gives a column of the union the type that all the queries convert to, so the value of another expression, whose PostgreSQL type is not known, may compare with a parameter in another way inside a query, such as `real` and `double precision`.
 * A text column may have a collation of its own, which would choose other first rows than the order of the union.
 */
function isPlainColumn(column: ColumnRefNode): boolean {
  const castType = findKnownCastType(column)
  return castType !== undefined && typesWithoutCollation.has(castType)
}

/** Names of the built-in types whose values compare alike in every column. */
const typesWithoutCollation: ReadonlySet<string> = /* @__PURE__ */ new Set([
  "uuid",
  "boolean",
  "smallint",
  "integer",
  "bigint",
  "numeric",
  "real",
  "double precision",
  "date",
  "time",
  "timestamp",
  "timestamptz",
  "interval",
])
