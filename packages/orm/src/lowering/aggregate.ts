// Lowering of an aggregate query to the statement of its aggregate over the rows that the query chooses.

import type { AggregateNode, ExpressionNode, JoinNode, SelectNode, SourceNode } from "../ast/nodes"
import { createList, createNode, noFilters, noJoins, noOrder } from "../ast/nodes"
import { bindsReference } from "../ast/references"
import type { AggregateProjection } from "../query/aggregate"
import { countProjection } from "../query/aggregate"
import type { QueryNode } from "../query/node"

import type { LoweringContext } from "./context"
import { lowerEach, lowerExpression, lowerFilters, lowerOrder } from "./expression"
import { lowerJoins } from "./join"
import { deriveOrderedSource } from "./order"
import { lowerRows } from "./rows"
import { lowerSource } from "./source"

// PostgreSQL rejects sorting by a column beside an aggregate, so the statement has no order: the order only chooses the rows of a page and orders the input of an ordered aggregate.
/** Lowers an aggregate query to a statement of the value of its aggregate over the rows that its filters, limit, and offset choose, also the distinct rows of `distinct` and the first rows of `distinctOn`. */
export function lowerAggregate(node: QueryNode, context: LoweringContext): SelectNode<SourceNode> {
  // The only projection of an aggregate query is the projection of the aggregate.
  const field = node.projections[0] as AggregateProjection
  const aggregate = field.expression
  // The projection of `count(*)` is replaced when a fallback is added, while its call stays.
  const counted = aggregate === countProjection.expression
  const argument = counted ? undefined : aggregate.arguments[0]!
  let from: SourceNode
  let joins: readonly JoinNode[] = noJoins
  let filters = noFilters
  let args = aggregate.arguments
  let order = noOrder
  // An aggregate takes the rows before the limit and the offset of its own query, so it reads the rows of a page from a derived source of them, as it does the distinct rows, the first rows of `distinctOn`, and the groups, one row each.
  // PostgreSQL assigns an aggregate to the innermost query whose sources its arguments refer to, so an argument that refers only to the sources of enclosing queries, such as a column of the parent row, is read from a derived source as well, whose column the aggregate takes.
  // `string_agg` without them keeps its order in the call, though PostgreSQL merges sort keys of equal text there, which only a volatile function shows: a fallback may aggregate the rows of the query too, which a derived source would hide from it.
  if (
    node.distinct ||
    node.distinctOn.length > 0 ||
    node.groupBy.length > 0 ||
    node.limit !== undefined ||
    node.offset !== undefined ||
    (argument !== undefined && !refersToSources(argument, node))
  ) {
    const rows = lowerRows(node, context, argument)
    const derived = deriveOrderedSource(rows.query, field.ordered)
    from = derived.source
    order = derived.order
    if (rows.valueKey !== undefined) {
      // The arguments after the first are parameters that do not depend on the row, so they stay in the call.
      const sourceArgs: ExpressionNode[] = [
        createNode({ kind: "column", source: from, key: rows.valueKey }),
      ]
      for (let index = 1; index < args.length; index++) {
        sourceArgs.push(args[index]!)
      }
      args = sourceArgs
    }
  } else {
    from = lowerSource(node.from, context)
    joins = lowerJoins(node.joins, context)
    filters = lowerFilters(node.filters, context)
    args = lowerEach(args, context, lowerExpression)
    if (field.ordered) {
      order = lowerOrder(node.orderBy, context)
    }
  }
  const call: AggregateNode =
    args === aggregate.arguments && order.length === 0
      ? aggregate
      : createNode({
          kind: "aggregate",
          name: aggregate.name,
          distinct: aggregate.distinct,
          arguments: args,
          orderBy: order,
          filter: aggregate.filter,
        })
  const fallbacks = lowerEach(field.fallbacks, context, lowerExpression)
  let value: ExpressionNode = call
  if (fallbacks.length > 0) {
    const values: ExpressionNode[] = [call]
    for (const fallback of fallbacks) {
      values.push(fallback)
    }
    value = createList("coalesce(", values, ")")
  }
  return Object.freeze({
    kind: "select",
    from,
    joins,
    projections: [
      value === aggregate
        ? field
        : Object.freeze({ key: field.key, expression: value, type: field.type }),
    ],
    filters,
    orderBy: noOrder,
    limit: undefined,
    offset: undefined,
    rows: node.rows,
    value: true,
    guaranteedBy: undefined,
  })
}

/**
 * Tells whether `node` refers to a source of `query` outside the queries nested in it.
 *
 * A reference inside a nested query is not counted, so an argument that refers to one only there is read from a derived source, which is correct either way.
 */
function refersToSources(node: ExpressionNode, query: QueryNode): boolean {
  switch (node.kind) {
    case "column":
      return bindsReference(query, node.source)
    case "selectedField":
    case "computed":
      return refersToSources(node.expression, query)
    case "aliasColumn":
    case "alias":
    case "param":
    case "boolean":
    case "literal":
    case "values":
    case "nestedQuery":
    case "fragment":
    case "name":
    case "subquery":
    case "exists":
    case "textSubquery":
      return false
    case "cast":
    case "read":
    case "not":
    case "nullTest":
    case "inQuery":
      return refersToSources(node.operand, query)
    case "and":
    case "or":
      return node.operands.some(operand => refersToSources(operand, query))
    case "comparison":
    case "binary":
      return refersToSources(node.left, query) || refersToSources(node.right, query)
    case "between":
      return (
        refersToSources(node.operand, query) ||
        refersToSources(node.low, query) ||
        refersToSources(node.high, query)
      )
    case "in":
      return (
        refersToSources(node.operand, query) || node.list.some(item => refersToSources(item, query))
      )
    case "raw":
      return node.values.some(value => refersToSources(value, query))
    case "aggregate":
      // PostgreSQL assigns an aggregate to a query by the sources of its arguments and its filter.
      return (
        node.arguments.some(argument => refersToSources(argument, query)) ||
        (node.filter !== undefined && refersToSources(node.filter, query))
      )
    default:
      return node satisfies never
  }
}
