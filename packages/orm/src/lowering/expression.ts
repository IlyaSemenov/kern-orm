// Lowering of the expressions of a statement and of the clauses of a query that hold them, which replaces each query in an expression with its SQL.

import type {
  ExpressionNode,
  NestedQueryNode,
  OrderNode,
  ProjectionNode,
  QueryFilters,
  SelectNode,
} from "../ast/nodes"
import { createNode, createNullTestNode } from "../ast/nodes"
import { isSameValue } from "../ast/projections"
import { isExistsQuery } from "../query/exists"
import type { SqlSelectedNode } from "../query/node"
import { isNestedSelection, isVaryingSelection } from "../query/node"
import { checkNoVaryingField } from "../query/query-source"

import type { LoweringContext } from "./context"
import { checkDb } from "./context"

// The driver sends a lone surrogate as U+FFFD, so aliases that differ only by lone surrogates must not pass as different, as the compiler compares its own.
/** Adds `alias`, an alias that SQL text gives a source, to the text aliases of the statement of `context`. */
function addTextAlias(context: LoweringContext, alias: string): void {
  ;(context.textAliases ??= new Set()).add(alias.toWellFormed())
}

/**
 * Lowers an expression, replacing each query in it and checking the query as a nested query.
 * A query of `exists`, such as in a condition, becomes `EXISTS` of its rows, another query of one value a scalar subquery of its value, the query of the values of `IN` its statement, and another query in SQL text its statement in parentheses.
 *
 * It returns `node` itself when it holds no query, and creates only the nodes that hold one, apart from a key that names a selected field and a computed column, which become their expressions.
 */
export function lowerExpression(node: ExpressionNode, context: LoweringContext): ExpressionNode {
  switch (node.kind) {
    case "aliasColumn":
    case "alias":
      addTextAlias(context, node.alias)
      return node
    case "name":
      if (node.alias !== undefined) {
        addTextAlias(context, node.alias)
      }
      return node
    case "column":
    case "param":
    case "boolean":
    case "literal":
    case "values":
    case "fragment":
    // Only lowering creates the queries of subqueries and of `EXISTS`, and the values that a result reads, which are lowered already.
    case "subquery":
    case "exists":
    case "textSubquery":
    case "read":
      return node
    case "nestedQuery":
      return lowerNestedQuery(node, context)
    case "selectedField":
    case "computed":
      return lowerExpression(node.expression, context)
    case "cast": {
      const operand = lowerExpression(node.operand, context)
      return operand === node.operand
        ? node
        : createNode({ kind: "cast", operand, type: node.type })
    }
    case "not": {
      const operand = lowerExpression(node.operand, context)
      return operand === node.operand ? node : createNode({ kind: "not", operand })
    }
    case "nullTest": {
      const operand = lowerExpression(node.operand, context)
      return operand === node.operand ? node : createNullTestNode(operand, node.operator)
    }
    case "and":
    case "or": {
      const operands = lowerEach(node.operands, context, lowerExpression)
      return operands === node.operands ? node : createNode({ kind: node.kind, operands })
    }
    case "comparison": {
      const left = lowerExpression(node.left, context)
      const right = lowerExpression(node.right, context)
      return left === node.left && right === node.right
        ? node
        : createNode({ kind: "comparison", operator: node.operator, left, right })
    }
    case "between": {
      const operand = lowerExpression(node.operand, context)
      const low = lowerExpression(node.low, context)
      const high = lowerExpression(node.high, context)
      return operand === node.operand && low === node.low && high === node.high
        ? node
        : createNode({ kind: "between", operand, low, high })
    }
    case "binary": {
      const left = lowerExpression(node.left, context)
      const right = lowerExpression(node.right, context)
      return left === node.left && right === node.right
        ? node
        : createNode({ kind: "binary", operator: node.operator, left, right })
    }
    case "in": {
      const operand = lowerExpression(node.operand, context)
      const list = lowerEach(node.list, context, lowerExpression)
      return operand === node.operand && list === node.list
        ? node
        : createNode({ kind: "in", operand, list })
    }
    case "inQuery": {
      const operand = lowerExpression(node.operand, context)
      const query =
        node.query.kind === "nestedQuery" ? lowerQueryOfValues(node.query, context) : node.query
      return operand === node.operand && query === node.query
        ? node
        : createNode({ kind: "inQuery", operand, query })
    }
    case "raw": {
      const values = lowerEach(node.values, context, lowerExpression)
      if (values === node.values) {
        return node
      }
      return createNode(
        node.scalar === undefined
          ? { kind: "raw", fragments: node.fragments, values }
          : { kind: "raw", fragments: node.fragments, values, scalar: node.scalar },
      )
    }
    case "aggregate": {
      const args = lowerEach(node.arguments, context, lowerExpression)
      const orderBy = lowerOrder(node.orderBy, context)
      const filter = lowerValue(node.filter, context)
      return args === node.arguments && orderBy === node.orderBy && filter === node.filter
        ? node
        : createNode({
            kind: "aggregate",
            name: node.name,
            distinct: node.distinct,
            arguments: args,
            orderBy,
            filter,
          })
    }
    default:
      return node satisfies never
  }
}

/** Lowers an optional expression, such as `having` of a query or a value of a row of an insert, as `lowerExpression` does. */
export function lowerValue(
  node: ExpressionNode | undefined,
  context: LoweringContext,
): ExpressionNode | undefined {
  return node === undefined ? undefined : lowerExpression(node, context)
}

/**
 * Lowers a query in an expression to `EXISTS` of the rows of a query of `exists`, to a scalar subquery of the value of another query of one value, or to its statement in parentheses for a query of records or of rows `many`, which only SQL text holds.
 *
 * The statement sorts by the positions of its projections: a repeated expression in `ORDER BY` can sort by the first equal field instead of the named one, and gets parameters and aliases of its own.
 * In SQL text, a query of `exists` stays `EXISTS` rather than a subquery of its value, so that PostgreSQL can join its rows in a condition, as a semi-join.
 */
function lowerNestedQuery(node: NestedQueryNode, context: LoweringContext): ExpressionNode {
  checkDb(node.db, context, "A query in an expression")
  const { query } = node
  if (isExistsQuery(query)) {
    return context.lowerExists(query)
  }
  checkNoVaryingField(query.projections, "A query in SQL text")
  return createNode({
    kind: query.value && query.rows !== "many" ? "subquery" : "textSubquery",
    query: context.lowerSelect(query, true),
  })
}

/** Lowers the query of the values of `IN` to its statement, whatever its rows. */
function lowerQueryOfValues(node: NestedQueryNode, context: LoweringContext): SelectNode {
  checkDb(node.db, context, "A query in an expression")
  checkNoVaryingField(node.query.projections, "A query in SQL text")
  return context.lowerSelect(node.query, true)
}

/** Lowers the filters of a query, replacing the queries in their expressions; without queries, it returns `filters` itself. */
export function lowerFilters(filters: QueryFilters, context: LoweringContext): QueryFilters {
  const { relation, scope, user } = filters
  const loweredRelation = relation === undefined ? undefined : lowerExpression(relation, context)
  const loweredScope = scope === undefined ? undefined : lowerExpression(scope, context)
  const loweredUser = user === undefined ? undefined : lowerExpression(user, context)
  if (loweredRelation === relation && loweredScope === scope && loweredUser === user) {
    return filters
  }
  const lowered: { -readonly [K in keyof QueryFilters]: QueryFilters[K] } = {}
  if (loweredRelation !== undefined) {
    lowered.relation = loweredRelation
  }
  if (loweredScope !== undefined) {
    lowered.scope = loweredScope
  }
  if (loweredUser !== undefined) {
    lowered.user = loweredUser
  }
  return Object.freeze(lowered)
}

/**
 * Lowers the sort keys of a query, replacing the queries in their expressions and the references to selected fields; when no sort key changes, it returns `orderBy` itself.
 *
 * Each sort key is lowered by `lowerSelectedValue` over `selected`, the fields of the query, and `projections`, their lowered projections.
 */
export function lowerOrder(
  orderBy: readonly OrderNode[],
  context: LoweringContext,
  selected?: readonly SqlSelectedNode[],
  projections?: readonly ProjectionNode[],
): readonly OrderNode[] {
  let lowered: OrderNode[] | undefined
  for (let index = 0; index < orderBy.length; index++) {
    const order = orderBy[index]!
    const { expression } = order
    const sorted = lowerSelectedValue(expression, context, selected, projections)
    if (lowered === undefined && sorted === expression) {
      continue
    }
    lowered ??= orderBy.slice(0, index)
    lowered.push(
      sorted === expression
        ? order
        : Object.freeze({ expression: sorted, direction: order.direction, nulls: order.nulls }),
    )
  }
  return lowered ?? orderBy
}

/**
 * Lowers the keys of `groupBy` or `distinctOn` of a query, or `undefined` for a query without them.
 *
 * Each key is lowered by `lowerSelectedValue` over `selected`, the fields of the query, and `projections`, their lowered projections.
 */
export function lowerKeys(
  keys: readonly ExpressionNode[],
  context: LoweringContext,
  selected?: readonly SqlSelectedNode[],
  projections?: readonly ProjectionNode[],
): readonly ExpressionNode[] | undefined {
  return keys.length === 0
    ? undefined
    : lowerEach(keys, context, (key, keyContext) =>
        lowerSelectedValue(key, keyContext, selected, projections),
      )
}

/**
 * Lowers `expression`, a sort key, a key of a group, or the argument of an aggregate: the value of a field of `selected` gets the expression of its lowered projection among `projections`, and another expression is lowered as it is.
 *
 * Lowering a field that holds a query gives its projection a new node, so reusing that node keeps the projection identifiable by its position.
 * A field of an aggregate or of `exists` is identified by the node of its reference, which holds the field.
 * A scalar field is identified by the key and the expression of its reference; an expression without a reference, or of a field that a later selection replaced, is the value of the first field of the expression.
 */
export function lowerSelectedValue(
  expression: ExpressionNode,
  context: LoweringContext,
  selected?: readonly SqlSelectedNode[],
  projections?: readonly ProjectionNode[],
): ExpressionNode {
  // Lowering has replaced no projection, so a field has the expression itself.
  if (selected === undefined || projections === undefined || projections === selected) {
    return lowerExpression(expression, context)
  }
  const position = selected.findIndex(field => isFieldValue(field, expression))
  if (position !== -1) {
    return projections[position]!.expression
  }
  return expression.kind === "selectedField"
    ? lowerSelectedValue(expression.expression, context, selected, projections)
    : lowerExpression(expression, context)
}

/** Tells whether `expression`, a sort key, a key of a group, or the argument of an aggregate, is the value of `field`: its expression or a reference to it, or for a field of an aggregate or of `exists`, the node of its reference in the callback of `orderBy` or `groupBy`. */
export function isFieldValue(field: SqlSelectedNode, expression: ExpressionNode): boolean {
  if (isNestedSelection(field)) {
    return expression.kind === "nestedQuery" && expression.field === field
  }
  if (isVaryingSelection(field)) {
    return false
  }
  return expression.kind === "selectedField"
    ? field.key === expression.key && field.expression === expression.expression
    : isSameValue(field.expression, expression)
}

/** Lowers each of `items` with `lower`; when none changes, it returns `items` itself. */
export function lowerEach<T>(
  items: readonly T[],
  context: LoweringContext,
  lower: (item: T, context: LoweringContext) => T,
): readonly T[] {
  let lowered: T[] | undefined
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!
    const result = lower(item, context)
    if (lowered !== undefined) {
      lowered.push(result)
    } else if (result !== item) {
      lowered = items.slice(0, index)
      lowered.push(result)
    }
  }
  return lowered ?? items
}
