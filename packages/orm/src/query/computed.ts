// Computed columns of tables in queries: the expressions that their functions give for a source.

import type { ColumnRefNode, ComputedNode, TableSourceNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { AnyExpression } from "../expression/expression"
import {
  getType,
  isExpression,
  isOperandSource,
  toCastValueNode,
  toExpression,
} from "../expression/expression"
import { createUnknownColumnError, findColumn, isComputedKey, requireColumn } from "../table/table"
import type { AnyType } from "../type/type"

import type { AnySelectQuery } from "./select"

/** Node that a key of a table names in a query: a column or a computed column. */
export type ReadableNode = ColumnRefNode | ComputedNode

/** Creates the references to the columns of the table of `source` that the database has, without its computed columns: expressions, each with the type of its column. */
function createColumnRefs(source: TableSourceNode): Record<string, unknown> {
  const { columns } = source.table
  const refs: Record<string, unknown> = {}
  for (const key of Object.keys(columns)) {
    refs[key] = createColumnRef(source, key, columns[key]!.type)
  }
  return refs
}

/** Creates the reference to the column of `type` under `key` of the table of `source`. */
export function createColumnRef(
  source: TableSourceNode,
  key: string,
  type: AnyType,
): AnyExpression {
  return toExpression(createNode({ kind: "column", source, key }), type)
}

/** Creates the node of what `key` names in a query over `source`, a column or a computed column of its table, or returns `undefined` for another key. */
export function findReadableNode(source: TableSourceNode, key: string): ReadableNode | undefined {
  const { table } = source
  if (findColumn(table, key) !== undefined) {
    return createNode({ kind: "column", source, key })
  }
  return isComputedKey(table, key) ? readComputed(source, key) : undefined
}

/** Creates the node of what `key` names in a query over `source` as `findReadableNode` does, rejecting another key. */
export function requireReadableNode(source: TableSourceNode, key: string): ReadableNode {
  const node = findReadableNode(source, key)
  if (node === undefined) {
    throw createUnknownColumnError(source.table, key)
  }
  return node
}

/** Returns the type of the values of `node`, a column or a computed column of a table. */
export function getReadableType(node: ReadableNode): AnyType {
  return node.kind === "computed"
    ? node.type
    : requireColumn((node.source as TableSourceNode).table, node.key).type
}

/** Creates the reference to the computed column under `key` of the table of `source`. */
export function createComputedRef(source: TableSourceNode, key: string): AnyExpression {
  const node = readComputed(source, key)
  return toExpression(node, node.type)
}

// The expression is not kept: the source of a query of a `Db` lives as long as the `Db`, so it would keep the ambient context of the first query, such as a locale (contributing/decisions/schemas/computed-columns.md).
/**
 * Calls the function of the computed column under `key` of the table of `source` with the references to the columns of `source`, and returns its expression, held by a node that names the column.
 *
 * It rejects a value other than an expression with a type or a query of one value.
 */
function readComputed(source: TableSourceNode, key: string): ComputedNode {
  const { table } = source
  const value = table.computed![key]!(createColumnRefs(source))
  // A query is recognized without its class, whose module imports this one.
  const expression = isExpression(value)
    ? value
    : isOperandSource(value) && "expr" in value
      ? (value as unknown as AnySelectQuery).expr()
      : undefined
  const type = expression === undefined ? undefined : getType(expression)
  if (expression === undefined || type === undefined) {
    throw new TypeError(
      `The function of computed column "${key}" of table "${table.name}" must return an expression with a type, such as of sql(t.text), or a query of one value`,
    )
  }
  // A parameter alone takes its type from its place, such as from a cast of the column, so it is cast to its own type.
  return createNode({
    kind: "computed",
    source,
    key,
    expression: toCastValueNode(expression, type),
    type,
  })
}
