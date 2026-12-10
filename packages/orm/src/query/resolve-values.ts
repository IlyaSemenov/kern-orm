import { combineNodes, negateNode } from "../ast/boolean"
import type { ColumnRefNode, ExpressionNode, TableSourceNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import {
  createIsNullNode,
  isExpression,
  isOperandSource,
  toExpression,
  toNode,
  toValueNode,
} from "../expression/expression"
import { compareNodes } from "../expression/operators/comparison"
import { equalityOperators } from "../expression/operators/equality"
import { findColumn } from "../table/table"
import type { AnyType } from "../type/type"

/**
 * Replaces objects of column values in a predicate with conditions on the columns of `source`.
 *
 * Groups are rebuilt, so constants that appear after resolution, such as an empty object, are simplified.
 */
export function resolveValues(node: ExpressionNode, source: TableSourceNode): ExpressionNode {
  switch (node.kind) {
    case "values": {
      const conditions: ExpressionNode[] = []
      for (const key of Object.keys(node.values)) {
        conditions.push(matchColumn(source, key, node.values[key]))
      }
      return combineNodes("and", conditions)
    }
    case "and":
    case "or": {
      const operands: ExpressionNode[] = []
      for (const operand of node.operands) {
        operands.push(resolveValues(operand, source))
      }
      return combineNodes(node.kind, operands)
    }
    case "not":
      return negateNode(resolveValues(node.operand, source))
    case "raw":
      return createNode({
        ...node,
        values: node.values.map(value => resolveValues(value, source)),
      })
    default:
      return node
  }
}

/**
 * Matches a column in an object filter, applying the column’s write conversion for SQL equality.
 *
 * Throws for `undefined`, unless the type of the column replaces `eq`, which receives it.
 */
export function matchColumn(source: TableSourceNode, key: string, value: unknown): ExpressionNode {
  const type = findColumn(source.table, key)?.type
  const column = createNode({ kind: "column", source, key })
  // A replacement eq owns its operand, which can be unrelated to the application's write type, or be `undefined`.
  const isEqReplaced = !!type?.operators.eq && type.operators.eq !== equalityOperators.eq
  // Types accept `undefined` for an optional key, so it is rejected while the condition is built, before the query is compiled.
  if (value === undefined && type && !isEqReplaced) {
    throw new TypeError(
      `A condition got undefined for column "${key}" of ${source.table.kind} "${source.table.name}"; pass null to match null, or omit the column to match any value`,
    )
  }
  if (type?.parameterMapping) {
    if (!isEqReplaced) {
      const right = toValueNode(value, type)
      if (!isOperandSource(value) && right.kind === "param" && right.value === null)
        return createIsNullNode(column)
      if (type.operators.eq)
        return createNode({ kind: "comparison", operator: "=", left: column, right })
    }
  } else if (value === null) {
    return createIsNullNode(column)
  }
  if (type) {
    return matchValue(source, column, type, value)
  }
  // The compiler rejects a key that is not a column of the table.
  return compareNodes("=", column, value, undefined)
}

/** Matches a column with a value of an object condition by calling the `eq` operator of its type, whichever operator it is. */
function matchValue(
  source: TableSourceNode,
  column: ColumnRefNode,
  type: AnyType,
  value: unknown,
): ExpressionNode {
  const expression = toExpression(column, type) as { eq?: unknown }
  if (typeof expression.eq !== "function") {
    throw new TypeError(
      `Column "${column.key}" of table "${source.table.name}" has no eq operator; an object condition can only match it with null`,
    )
  }
  const predicate: unknown = expression.eq(value)
  if (!isExpression(predicate)) {
    throw new TypeError(
      `The eq operator of column "${column.key}" of table "${source.table.name}" must return an expression`,
    )
  }
  return toNode(predicate)
}
