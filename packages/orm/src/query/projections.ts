import { isRecordKey, SqlQuery } from "kern-db/builder"

import type { ExpressionNode, ScalarProjection, TableSourceNode } from "../ast/nodes"
import { createList } from "../ast/nodes"
import { getType, isExpression, toFunctionOperandNode, toNode } from "../expression/expression"
import type { AnyType } from "../type/type"

import type { AggregateMethod } from "./aggregate"
import { addFallback, isAggregateProjection, projectAggregate } from "./aggregate"
import type { QueryContext } from "./column-refs"
import { createSelectionRefs } from "./column-refs"
import { getReadableType, requireReadableNode } from "./computed"
import { TransformedQuery } from "./conversion"
import { isExistsProjection } from "./exists"
import { Fixed } from "./fixed"
import { MutationQuery } from "./mutation"
import type { SelectedNode } from "./node"
import { getScalarExpression } from "./operand"
import { createAllColumnsError, isUnionRows } from "./query-source"
import { RecordQuery } from "./record"
import { SelectQuery } from "./select"

/**
 * Creates the fields of `select` over `source`, appending new keys and replacing existing ones in place.
 *
 * `args` are the arguments of `select`: keys of columns and computed columns, `"*"` for all columns of the database, then an optional callback.
 * The callback receives the references of `source` with the relations of `context`, and returns a selection.
 */
export function mergeProjections(
  projections: readonly SelectedNode[],
  source: TableSourceNode,
  args: readonly unknown[],
  context: QueryContext,
): SelectedNode[] {
  const result = projections.slice()
  const last = args.length - 1
  for (let index = 0; index <= last; index++) {
    const arg = args[index]
    if (typeof arg === "function") {
      if (index < last) {
        throw new TypeError("The callback of select must be its last argument")
      }
      addSelection(
        result,
        (arg as (columns: unknown) => Record<PropertyKey, unknown>)(
          createSelectionRefs(source, context),
        ),
      )
    } else if (arg === "*") {
      if (isUnionRows(source.table)) {
        throw createAllColumnsError()
      }
      for (const key of Object.keys(source.table.columns)) {
        setProjection(result, projectValue(source, key, "select", context))
      }
    } else {
      setProjection(result, projectValue(source, arg, "select", context))
    }
  }
  return result
}

/** Adds the fields of `selection`, expressions, queries, and fixed fields by key, to `projections`, replacing existing keys in place. */
export function addSelection(
  projections: SelectedNode[],
  selection: Readonly<Record<PropertyKey, unknown>>,
): void {
  // `Object.keys` would skip a symbol key, leaving a field that the result type promises.
  for (const key of Reflect.ownKeys(selection)) {
    if (typeof key === "symbol") {
      throw new TypeError("A selected field must have a string key")
    }
    setProjection(projections, selectValue(key, selection[key]))
  }
}

/**
 * Builds a scalar projection from the key of a column or a computed column or a callback returning an expression or a query of one value.
 * A scalar query supplies its `expr` value, which is `NULL` without a row.
 * An aggregate method projects the aggregate result and takes its type from the aggregate, so counts accept a raw argument.
 * `delimiter` is the delimiter of `stringAgg`.
 */
export function projectValue(
  source: TableSourceNode,
  arg: unknown,
  method: "select" | "get" | "pluck" | AggregateMethod,
  context: QueryContext,
  delimiter?: string,
): ScalarProjection {
  let key: string
  let expression: ExpressionNode
  let type: AnyType | undefined
  if (typeof arg === "function") {
    const value = getScalarExpression(arg(createSelectionRefs(source, context)))
    if (!value) {
      throw new TypeError(
        `The callback of ${method} must return an expression or a query of one value`,
      )
    }
    // The key names this scalar in SQL and decoding errors, even though it has no record field.
    key = "value"
    expression = toNode(value)
    type = getType(value)
  } else {
    key = arg as string
    const node = requireReadableNode(source, key)
    type = getReadableType(node)
    expression = node
  }

  if (method !== "select" && method !== "get" && method !== "pluck") {
    return projectAggregate(method, expression, type, delimiter)
  }
  if (!type) {
    throw new TypeError(
      `The expression of ${method} has no type to decode its values; build a sql fragment with a type, such as sql(t.integer)`,
    )
  }
  return Object.freeze({ key, expression, type })
}

// The fallback is encoded by the type of the value without a cast, so PostgreSQL types it by the value, such as `bigint` for the sum of `integer` values.
/**
 * Creates the projection of the value of `field`, the only projection of a query of values, whose `NULL` `fallback` replaces: a value that the type of the field encodes, an expression, or a query of one value.
 *
 * The projection of an aggregate keeps its call, which lowering builds, and adds the fallback after its earlier ones.
 * The projection of `exists` stays as it is, since `EXISTS` is never `NULL`.
 */
export function coalesceValue(field: ScalarProjection, fallback: unknown): ScalarProjection {
  const value = toFunctionOperandNode(fallback, field.type, "coalesce")
  if (isExistsProjection(field)) {
    return field
  }
  if (isAggregateProjection(field)) {
    return addFallback(field, value)
  }
  return Object.freeze({
    key: field.key,
    expression: createList("coalesce(", [field.expression, value], ")", true),
    type: field.type,
  })
}

/** Creates the field of a value of a selection under `key`: an expression with a type, a query whose rows become its value, or a fixed field. */
function selectValue(key: string, value: unknown): SelectedNode {
  if (value instanceof Fixed) {
    return Object.freeze({ key, fixed: value.value })
  }
  if (value instanceof SelectQuery || value instanceof TransformedQuery) {
    return Object.freeze({ key, query: value.node, db: value.db })
  }
  if (value instanceof RecordQuery) {
    throw new TypeError(
      `Selected field "${key}" is a query of $select, which cannot be nested; select its fields directly instead`,
    )
  }
  if (value instanceof MutationQuery) {
    throw new TypeError(
      `Selected field "${key}" is a query of insert, update, or delete, which cannot be nested`,
    )
  }
  if (value instanceof SqlQuery) {
    throw new TypeError(`Selected field "${key}" is a query of SQL text, which cannot be nested`)
  }
  if (!isExpression(value)) {
    throw new TypeError(`Selected field "${key}" must be an expression, a query, or a fixed field`)
  }
  const type = getType(value)
  if (!type) {
    throw new TypeError(
      `Selected field "${key}" has no type to decode its values; build a sql fragment with a type, such as sql(t.integer)`,
    )
  }
  return Object.freeze({ key, expression: toNode(value), type })
}

/** Adds or replaces a field by key, rejecting a key that a record cannot have. */
function setProjection(projections: SelectedNode[], projection: SelectedNode): void {
  const { key } = projection
  if (!isRecordKey(key)) {
    throw new Error(`Field "${key}" cannot be selected: it is not a valid record key`)
  }
  for (let index = 0; index < projections.length; index++) {
    if (projections[index]!.key === key) {
      // Replacing the whole projection keeps the expression and its decoder together at the field's position.
      projections[index] = projection
      return
    }
  }
  projections.push(projection)
}
