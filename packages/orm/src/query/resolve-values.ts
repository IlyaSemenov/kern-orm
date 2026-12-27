import { combineNodes, negateNode } from "../ast/boolean"
import type { ColumnRefNode, ExpressionNode, TableSourceNode } from "../ast/nodes"
import { createNode, createNullTestNode } from "../ast/nodes"
import {
  castComparedNode,
  isExpression,
  isOperandSource,
  toExpression,
  toNode,
  toValueNode,
} from "../expression/expression"
import { equalityOperators } from "../expression/operators/equality"
import { isColumnValues, toConditionNode } from "../expression/predicates"
import type { AnyRowSource } from "../table/table"
import { createUnknownColumnError, findColumn } from "../table/table"
import type { AnyType } from "../type/type"

import type { QueryContext } from "./column-refs"
import type { WhereObject } from "./filters"
import type { AnySelectQuery } from "./select"

/**
 * Replaces object conditions in a predicate with conditions on the columns of `source` and on the records of the relations of `context`.
 *
 * Groups are rebuilt, so constants that appear after resolution, such as an empty object, are simplified.
 */
export function resolveValues(
  node: ExpressionNode,
  source: TableSourceNode,
  context: QueryContext,
): ExpressionNode {
  switch (node.kind) {
    case "values": {
      const conditions: ExpressionNode[] = []
      for (const key of Object.keys(node.values)) {
        conditions.push(matchKey(source, context, key, node.values[key]))
      }
      return combineNodes("and", conditions)
    }
    case "and":
    case "or": {
      const operands: ExpressionNode[] = []
      for (const operand of node.operands) {
        operands.push(resolveValues(operand, source, context))
      }
      return combineNodes(node.kind, operands)
    }
    case "not":
      return negateNode(resolveValues(node.operand, source, context))
    case "raw":
      return createNode({
        ...node,
        values: node.values.map(value => resolveValues(value, source, context)),
      })
    default:
      return node
  }
}

/**
 * Matches the column of `source` or the relation of `context` under `key` with a value of an object filter.
 *
 * Throws for a key that is neither.
 */
function matchKey(
  source: TableSourceNode,
  context: QueryContext,
  key: string,
  value: unknown,
): ExpressionNode {
  const column = findColumn(source.table, key)
  if (column !== undefined) {
    return matchColumn(source, key, column.type, value)
  }
  // A relation name is never a column key of its table, so most keys need only the lookup of the column.
  const related = context.startRelated(source, key)
  if (related !== undefined) {
    return matchRelation(source, key, related, value)
  }
  throw createUnknownColumnError(source.table, key)
}

/**
 * Matches the column of `type` under `key` in an object filter, applying the column’s write conversion for SQL equality.
 *
 * The test of `NULL` is written with `DISTINCT`, since `IS NULL` also holds for a composite value whose fields are all `NULL`; for other values PostgreSQL parses both into the same test.
 * Throws for `undefined`, unless the type of the column replaces `eq`, which receives it.
 */
export function matchColumn(
  source: TableSourceNode,
  key: string,
  type: AnyType,
  value: unknown,
): ExpressionNode {
  const column = createNode({ kind: "column", source, key })
  // A replacement eq owns its operand, which can be unrelated to the application's write type, or be `undefined`.
  const isEqReplaced = !!type.operators.eq && type.operators.eq !== equalityOperators.eq
  // Types accept `undefined` for an optional key, so it is rejected while the condition is built, before the query is compiled.
  if (value === undefined && !isEqReplaced) {
    throw new TypeError(
      `A condition got undefined for column "${key}" of ${source.table.kind} "${source.table.name}"; use whereDefined for optional filters`,
    )
  }
  if (type.parameterMapping) {
    if (!isEqReplaced) {
      const right = toValueNode(value, type)
      if (!isOperandSource(value) && right.kind === "param" && right.value === null)
        return createNullTestNode(column, "IS NOT DISTINCT FROM NULL")
      if (type.operators.eq)
        return createNode({
          kind: "comparison",
          operator: "=",
          left: column,
          right: castComparedNode(right, type),
        })
    }
  } else if (value === null) {
    return createNullTestNode(column, "IS NOT DISTINCT FROM NULL")
  }
  return matchValue(source, column, type, value)
}

/** Matches relation `name` of the table of `source` in an object filter: whether `related`, the query of its records, has one that matches `values`, the object condition of the relation. */
function matchRelation(
  source: TableSourceNode,
  name: string,
  related: AnySelectQuery,
  values: unknown,
): ExpressionNode {
  // An expression or a query would read as an object of column values, whose keys are its properties.
  if (isOperandSource(values) || !isColumnValues(values)) {
    throw new TypeError(
      `A condition matches relation "${name}" of ${source.table.kind} "${source.table.name}" only with an object of values of its columns and relations`,
    )
  }
  return toConditionNode(related.where(values as WhereObject<AnyRowSource>).exists())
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
