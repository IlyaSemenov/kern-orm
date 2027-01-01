// Sort keys of queries: the arguments of `orderBy`, the functions that give an expression or a query of one value a direction, and the references of its callback to the selected fields.

import type { IsIndexKey } from "kern-db/builder"

import type { ExpressionNode, OrderNode, ScalarProjection, SourceNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { AnyExpression } from "../expression/expression"
import {
  isOperandSource,
  toExpression,
  toFieldExpression,
  toKeyNode,
} from "../expression/expression"
import type { AnyRowSource, ReadableColumns, ReadableKey } from "../table/table"
import { createUnknownColumnError } from "../table/table"
import type { noKey } from "../utils/type-helpers"

import { isSelectedAsValue } from "./aggregate"
import type { QueryContext } from "./column-refs"
import { createSelectionRefs } from "./column-refs"
import { findReadableNode } from "./computed"
import type { NestedSelectionNode, QueryNode, SelectedNode, SqlSelectedNode } from "./node"
import { isFixedSelection, isNestedSelection, isVaryingSelection } from "./node"
import type { ScalarOperand } from "./operand"
import { isReplacedColumn } from "./query-source"

/**
 * Direction of a sort key, optionally with the placement of `NULL`.
 *
 * Without a placement, `NULL` comes last in ascending order and first in descending order.
 */
export type OrderDirection =
  | "asc"
  | "desc"
  | "asc nulls first"
  | "asc nulls last"
  | "desc nulls first"
  | "desc nulls last"

// `noKey` keeps the type without other keys from taking a callback too, which would leave its parameters without types; it costs less than a conditional type.
/** Sort directions by the keys of the columns and the computed columns of table `T` and of selected fields `Fields`, in the order of the keys. */
export type OrderColumns<T extends AnyRowSource, Fields extends string = never> = {
  readonly [K in keyof ReadableColumns<T> | Fields | typeof noKey]?:
    | OrderDirection
    // A column or a field can be named as a member of `Object`, such as `toString`, which an object inherits.
    // oxlint-disable-next-line typescript/no-wrapper-object-types -- Unlike `Object`, `object` has no keys.
    | (K extends keyof Object ? Object[K] : never)
}

/** Argument of `orderBy` that names columns and computed columns of table `T` and selected fields `Fields`: a key, sorted in ascending order, or directions by key. */
export type OrderKey<T extends AnyRowSource, Fields extends string = never> =
  | (ReadableKey<T> & string)
  | Fields
  | OrderColumns<T, Fields>

/** `OrderKey` of the columns of table `T` alone. */
export type OrderColumnKey<T extends AnyRowSource> = OrderKey<T>

/** Keys of the fields that every record of `R` has, which `orderBy` takes; a query may lack an optional field and a key of an index signature. */
export type OrderFields<R> = keyof {
  // `Record` rather than a check of `{}`, which has the members of `Object`, such as `toString`.
  [
    K in keyof R as IsIndexKey<K> extends true ? never : R extends Record<K, unknown> ? K : never
  ]: never
} &
  string

declare const ordering: unique symbol

/** Expression or query of one value with the direction of its sort key, made by `asc`, `desc`, or `orderBy`. */
export interface Ordering {
  readonly [ordering]: true
}

/** Sort key returned by the callback of `orderBy`: an expression or a query of one value, such as of an aggregate of related records, sorted in ascending order, or one with a direction. */
export type OrderTerm = ScalarOperand | Ordering

// A conditional type of the query state here would keep a query from being assigned to a query of a wider state, such as one that a `Db` executes, so queries of records and of values get their references from overloads of `orderBy`.
/**
 * References of the callbacks of `orderBy`, `groupBy`, and `distinctOn` to the fields of records `R` selected by a query: their expressions by key.
 *
 * A field of nested rows or a fixed field is among them in types, but reading it throws; a field of an aggregate or of `exists` gives its value.
 */
export type SelectedRefs<R> = {
  // An index signature may name a missing projection with or without `noUncheckedIndexedAccess`.
  readonly [K in keyof R as K & string]:
    | AnyExpression<R[K]>
    | (IsIndexKey<K> extends true ? undefined : never)
}

/** Sort keys returned by the callback of `orderBy`: one or an array of them. */
export type OrderTerms = OrderTerm | readonly OrderTerm[]

/** Direction and placement of `NULL` of a sort key node, by `OrderDirection`. */
const directions: Readonly<Record<string, Omit<OrderNode, "expression">>> =
  /* @__PURE__ */ Object.freeze({
    asc: { direction: "asc", nulls: undefined },
    desc: { direction: "desc", nulls: undefined },
    "asc nulls first": { direction: "asc", nulls: "first" },
    "asc nulls last": { direction: "asc", nulls: "last" },
    "desc nulls first": { direction: "desc", nulls: "first" },
    "desc nulls last": { direction: "desc", nulls: "last" },
  })

// The node lives under a symbol key, as the internals of an expression do.
const orderingNode = Symbol("kern-orm.ordering.node")

/** Runtime class of an expression with a direction, which holds its sort key node. */
class OrderingObject implements Ordering {
  declare readonly [ordering]: true
  readonly [orderingNode]: OrderNode

  constructor(node: OrderNode) {
    this[orderingNode] = node
    Object.freeze(this)
  }
}

/** Sorts by `value`, an expression or a query of one value, in ascending order, in the callback of `orderBy`. */
export function asc(value: ScalarOperand): Ordering {
  return orderBy(value, "asc")
}

/** Sorts by `value`, an expression or a query of one value, in descending order, in the callback of `orderBy`. */
export function desc(value: ScalarOperand): Ordering {
  return orderBy(value, "desc")
}

/** Sorts by `value`, an expression or a query of one value, in `direction`, such as `"desc nulls last"`, in the callback of `orderBy`. */
export function orderBy(value: ScalarOperand, direction: OrderDirection): Ordering {
  if (!isOperandSource(value)) {
    throw new TypeError("A sort key must be an expression or a query of one value")
  }
  return new OrderingObject(createOrderNode(toKeyNode(value), direction))
}

/**
 * Creates the order of `node` with the sort keys of the arguments of `orderBy` after its own.
 *
 * `args` are keys of columns, computed columns, and selected fields, objects mapping keys to sort directions, and callbacks that receive the columns with the relations of `context` and the selected fields, and return one sort key or an array of them.
 */
export function addOrder(
  node: QueryNode,
  context: QueryContext,
  args: readonly unknown[],
): OrderNode[] {
  const order = node.orderBy.slice()
  let refs: object | undefined
  let selected: unknown
  for (const arg of args) {
    if (typeof arg === "string") {
      order.push(createOrderNode(createKeyNode(node, arg), "asc"))
    } else if (typeof arg === "function") {
      // Build the references only for callbacks and share them within this call.
      if (!refs) {
        refs = createSelectionRefs(node.from, context)
        selected = createSelectedRefs(node, sortPurpose)
      }
      const terms: unknown = (arg as (columns: object, selected: unknown) => unknown)(
        refs,
        selected,
      )
      addTerms(order, terms, "The callback of orderBy must return")
    } else if (typeof arg === "object" && arg !== null && !Array.isArray(arg)) {
      const columns = arg as Readonly<Record<string, unknown>>
      for (const key of Object.keys(columns)) {
        order.push(createOrderNode(createKeyNode(node, key), columns[key]))
      }
    } else {
      throw new TypeError(
        "orderBy takes keys of columns and selected fields, objects mapping keys to sort directions, and callbacks",
      )
    }
  }
  return order
}

const sortPurpose = "sorted by"

/** Creates the expression that `key` names in `orderBy`: a column or a computed column, or else a selected field (contributing/decisions/queries/names-of-sort-keys.md). */
function createKeyNode(node: QueryNode, key: string): ExpressionNode {
  const { from } = node
  if (isReplacedColumn(node, key)) {
    throw new Error(
      `orderBy cannot use "${key}": the query has selected another field in place of the one with this key; select the new field under another key`,
    )
  }
  const column = findReadableNode(from, key)
  if (column !== undefined) {
    return column
  }
  // The only field of a query of values has a key of its own, which users do not see, and the result of `map` can have another value under the key of a field.
  const field =
    node.value || node.conversion !== undefined
      ? undefined
      : node.projections.find(projection => projection.key === key)
  if (field === undefined) {
    throw createUnknownColumnError(from.table, key)
  }
  const reason = getUnreadableReason(field)
  if (reason !== undefined) {
    throw createUnreadableFieldError(key, reason, sortPurpose)
  }
  if (isNestedSelection(field)) {
    return createNestedFieldNode(field)
  }
  const { expression } = field as ScalarProjection
  return needsName(expression, from)
    ? createNode({ kind: "selectedField", key, expression })
    : expression
}

/** Returns the expression of `key`, a sort key or a key of a group or of `distinctOn`: that of the field for a key that names a selected field. */
export function getKeyExpression(key: ExpressionNode): ExpressionNode {
  return key.kind === "selectedField" ? key.expression : key
}

/** Returns `order` without the name of a selected field, such as for an aggregate, whose order cannot refer to a projection. */
export function dropFieldName(order: OrderNode): OrderNode {
  const { expression, direction, nulls } = order
  return expression.kind === "selectedField"
    ? Object.freeze({ expression: expression.expression, direction, nulls })
    : order
}

/** Adds to `order` the sort key nodes of `terms`, `OrderTerms` checked at runtime; `subject` starts the error of another value, such as `The callback of orderBy must return`. */
export function addTerms(order: OrderNode[], terms: unknown, subject: string): void {
  if (Array.isArray(terms)) {
    for (const term of terms) {
      order.push(readTerm(term, subject))
    }
  } else {
    order.push(readTerm(terms, subject))
  }
}

/**
 * Creates the sort key node of a sort key, `OrderTerm` checked at runtime, whose error starts with `subject`.
 *
 * A query is converted by the method of `operandNode`, which rejects a query other than of one value.
 */
function readTerm(term: unknown, subject: string): OrderNode {
  if (term instanceof OrderingObject) {
    return term[orderingNode]
  }
  if (isOperandSource(term)) {
    return createOrderNode(toKeyNode(term), "asc")
  }
  throw new TypeError(
    `${subject} expressions, queries of one value, or sort keys of asc, desc, and orderBy`,
  )
}

/** Creates the sort key node of `expression` in `direction`, an `OrderDirection` checked at runtime. */
function createOrderNode(expression: ExpressionNode, direction: unknown): OrderNode {
  const placement =
    typeof direction === "string" && Object.hasOwn(directions, direction)
      ? directions[direction]!
      : undefined
  if (placement === undefined) {
    throw new TypeError(`Unknown sort direction ${JSON.stringify(direction)}`)
  }
  return Object.freeze({ expression, direction: placement.direction, nulls: placement.nulls })
}

/**
 * Creates the references of the callback of `orderBy`, `groupBy`, `distinctOn`, or `having` to the fields selected by `node`; `purpose` completes the error of a field that cannot be read, such as `sorted by`.
 *
 * Each is an expression over the node of its projection that names the field, so that a sort key or a key of a group or of `distinctOn` of it is the projection itself; `HAVING` and a larger expression compile the node again.
 * A field of an aggregate or of `exists` is an expression of its query that holds the field, by which lowering finds the projection of the field.
 */
export function createSelectedRefs(node: QueryNode, purpose: string): unknown {
  const { projections } = node
  if (node.value) {
    // `get`, `pluck`, and the aggregate methods select one expression.
    const { expression, type } = projections[0] as ScalarProjection
    return toFieldExpression(expression, type, null)
  }
  const refs: Record<string, unknown> = {}
  for (const projection of projections) {
    const { key } = projection
    const reason = getUnreadableReason(projection)
    if (reason === undefined) {
      refs[key] = createFieldExpression(projection as SqlSelectedNode, node.from)
    } else {
      Object.defineProperty(refs, key, {
        get() {
          throw createUnreadableFieldError(key, reason, purpose)
        },
        enumerable: true,
      })
    }
  }
  return refs
}

/** Returns why a clause cannot read `field`, or `undefined` if it can. */
function getUnreadableReason(field: SelectedNode): string | undefined {
  if (isFixedSelection(field)) {
    // PostgreSQL does not see a fixed field, and every row has the same value of it.
    return "is fixed"
  }
  if (isVaryingSelection(field)) {
    return "is not a common column of the queries of unionAll"
  }
  // Nested rows are JSON, which PostgreSQL can neither sort nor group by.
  return isNestedSelection(field) && !isSelectedAsValue(field.query)
    ? "holds nested rows"
    : undefined
}

function createUnreadableFieldError(key: string, reason: string, purpose: string): Error {
  return new Error(`Field "${key}" ${reason} and cannot be ${purpose}`)
}

/** Creates an expression of the value of `field`, which has a type, since only lowering adds projections without one, and names the field where `needsName` tells. */
function createFieldExpression(field: SqlSelectedNode, from: SourceNode): AnyExpression {
  if (isNestedSelection(field)) {
    const { type } = field.query.projections[0] as ScalarProjection
    return toExpression(createNestedFieldNode(field), type)
  }
  const { key, expression, type } = field as ScalarProjection
  return needsName(expression, from)
    ? toFieldExpression(expression, type, key)
    : toExpression(expression, type)
}

// Only lowering creates the scalar subquery of an aggregate and `EXISTS` of a query, so the node holds the field, by which lowering finds its projection.
// The field rather than its query: each projection of a query is a subquery of its own, which PostgreSQL evaluates apart, such as one of `random()`.
function createNestedFieldNode(field: NestedSelectionNode): ExpressionNode {
  return createNode({ kind: "nestedQuery", query: field.query, db: field.db, field })
}

/**
 * Tells whether a sort key or another key of a selected field of `expression`, in a query from `from`, names the field.
 *
 * Two fields of one expression may have different values, such as of `random()`, unlike those of a column and of a parameter with a type.
 * A column of another source is named too, since `after` and `before` read its value by the key of the field.
 */
function needsName(expression: ExpressionNode, from: SourceNode): boolean {
  return expression.kind === "column"
    ? expression.source !== from
    : expression.kind !== "cast" || expression.operand.kind !== "param"
}
