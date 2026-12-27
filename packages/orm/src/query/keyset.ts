// Keyset filters of queries: the conditions of `after` and `before`, which keep the rows that come after or before the values of the sort keys of a query in its order.

import type { IsIndexKey } from "kern-db/builder"

import { combineNodes, negateNode } from "../ast/boolean"
import type { ComparisonNode, ExpressionNode, NullTestNode, ScalarProjection } from "../ast/nodes"
import { createList, createNode, createNullTestNode, falseNode, trueNode } from "../ast/nodes"
import { isSameValue } from "../ast/projections"
import { visitNodes } from "../ast/references"
import { isOperandSource, toComparedNode } from "../expression/expression"
import type { SqlOperand } from "../expression/operators/comparison"
import { isColumnValues } from "../expression/predicates"
import type { AnyRowSource } from "../table/table"
import { isColumnKey, requireColumn } from "../table/table"
import type { ColumnTypesOf } from "../type/type"
import type { ArgumentOfEach } from "../utils/type-helpers"

import type { QueryNode } from "./node"
import { isFixedSelection, isNestedSelection, isVaryingSelection } from "./node"
import { getKeyExpression } from "./order"
import { isQueryRows, isReplacedColumn, isUnionRows, mayBeNull } from "./query-source"
import type { VaryingFieldMarker } from "./selection"
import type { EmptyRecord, QueryValueType } from "./state"

/**
 * Values of the sort keys of a query over table `T`, which `after` and `before` take, under the keys of the columns of the table and of the other selected fields, whose types are `Fields`.
 *
 * A value is one that the column or the field takes, an expression, such as a column of the row of a parent query, or a query of one value.
 * The value that a nullable column passes as `NULL`, such as `null`, stands for its rows of `NULL`.
 *
 * The object may have other properties, which are ignored, so that it can be a record of the query or the columns of a parent query.
 */
export type SortKeyValues<T extends AnyRowSource, Fields = EmptyRecord> = {
  readonly [K in keyof T["columns"]]?: ArgumentOfEach<
    SortedByColumn<ColumnTypesOf<T["columns"][K]["type"]>>
  >
} & ([keyof Fields] extends [never]
  ? unknown
  : FieldSortValues<Fields, FieldSortKeys<Fields, keyof T["columns"]>>)

/** Function of the value that `after` and `before` take for a column of types `C`, one for each column of a union. */
type SortedByColumn<C> = C extends { readonly operand: unknown; readonly nullInput: unknown }
  ? (value: C["operand"] | C["nullInput"]) => void
  : never

// An index signature, such as of a field under a key of type string, would check the values of the columns too.
// The mapped type is over each member of a union of `Fields`, such as of a query chosen by a condition, and `All[K]` is of all of them.
/** Keys of the selected fields `Fields` that are neither keys of columns nor those of an index signature, without the fields that only the records of a union have. */
type FieldSortKeys<Fields, Columns, All = Fields> = keyof {
  [
    K in keyof Fields as IsIndexKey<K> extends true
      ? never
      : [All[K & keyof All]] extends [VaryingFieldMarker]
        ? never
        : Exclude<K, Columns>
  ]: never
}

/** Values of the selected fields under `Keys`. */
type FieldSortValues<Fields, Keys extends PropertyKey> = [Keys] extends [never]
  ? unknown
  : {
      readonly [K in Keys & keyof Fields]?:
        | FieldSortValue<Exclude<Fields[K], undefined>>
        // A field can be named as a member of `Object`, such as `toString`, which an object inherits.
        // oxlint-disable-next-line typescript/no-wrapper-object-types -- Unlike `Object`, `object` has no keys.
        | (K extends keyof Object ? Object[K] : never)
    }

// The type of a field does not always tell whether it may be `NULL`, so it takes `null`, which the runtime rejects for a column that never is.
/** Value of a selected field of type `D`, which fits every field of a union; any value of a field without a type, such as of nested rows and a fixed field, which no query sorts by but a record has. */
type FieldSortValue<D> = ArgumentOfEach<EncodedByField<D>> | FieldSqlOperand<D>

/** Function of the values that the type `D` of a field encodes, one for each field of a union. */
type EncodedByField<D> = D extends QueryValueType
  ? (value: D["input"]) => void
  : // A field that replaces one of a union by a condition has its own type beside the marker.
    D extends VaryingFieldMarker
    ? never
    : (value: unknown) => void

/** SQL operand of a field of type `D`, or `null`. */
type FieldSqlOperand<D> = D extends QueryValueType
  ? null | SqlOperand<D extends { readonly output: infer O } ? O : unknown>
  : never

/**
 * Creates the condition of `after` or `before`, named by `method`, of query `node`.
 *
 * The condition keeps the rows that come strictly after, or before, `values` of the sort keys in the order that the query has; `values` is `SortKeyValues`, checked at runtime.
 * It rejects a query without an order, a query of `distinctOn`, and a sort key that `findKeyFields` rejects.
 * It also rejects an object without the value of a sort key, and `NULL` for a column that is never `NULL`.
 * A column of the rows of a query takes `NULL`, also where it is never `NULL`, since its type does not tell whether it may be.
 */
export function createKeysetFilter(
  node: QueryNode,
  method: "after" | "before",
  values: unknown,
): ExpressionNode {
  const { orderBy } = node
  const count = orderBy.length
  if (count === 0) {
    throw new Error(`${method} requires an order of the query; call orderBy before it`)
  }
  if (node.distinctOn.length > 0) {
    throw new Error(
      `${method} cannot be used with distinctOn: it filters the rows before distinctOn chooses the first row of each group`,
    )
  }
  // An expression or a query would read as an object of values, whose keys are its properties.
  if (isOperandSource(values) || !isColumnValues(values)) {
    throw new TypeError(`${method} takes an object of the values that the query sorts by`)
  }
  const given = values as Readonly<Record<string, unknown>>
  // The rows before the values are those after them in the opposite order.
  const reverse = method === "before"
  const keys: ExpressionNode[] = []
  const anchors: ExpressionNode[] = []
  const operators: (">" | "<")[] = []
  // The conditions of a sort key that reads `NULL`; a sort key without them compares as its operator does.
  const afters: (ExpressionNode | undefined)[] = []
  const ties: (ExpressionNode | undefined)[] = []
  /** Returns the value given for the sort key at `index` as a node, whether it is `NULL`, and whether the sort key or the value may be; it rejects a missing value, and `NULL` for a column of a table that is never `NULL`. */
  const readValue = (index: number) => {
    const expression = getKeyExpression(orderBy[index]!.expression)
    const column = getOwnKey(node, expression)
    const own = column === undefined ? undefined : readOwn(given, column)
    // An expression has a type of its own, such as the operands of `toSortKeyValues`.
    if (own !== undefined && !isOperandSource(own) && isReplacedColumn(node, column!)) {
      throw new Error(
        `${method} cannot tell which "${column}" the value is for: the column that the query sorts by or the field selected in its place; select the field under another key`,
      )
    }
    // The value of a column under its own key, the most common one, needs no search of the selected fields.
    const field = own === undefined ? findGivenField(node, index, given, method) : undefined
    const type = field === undefined ? requireColumn(node.from.table, column!).type : field.type
    const anchor = toComparedNode(field === undefined ? own : given[field.key], type)
    const isNull = isNullValue(anchor)
    const readsQuery = isQueryRowsColumn(expression)
    const nullable =
      field === undefined && !readsQuery
        ? type.isNullable
        : expression.kind !== "column" || mayBeNull(expression)
    if (isNull === true && !readsQuery && !nullable) {
      throw new TypeError(
        `${method} got NULL for ${describeValue(node, column, field?.key)}, which is not nullable`,
      )
    }
    return { anchor, isNull, nullable: nullable || (readsQuery && isNull !== false) }
  }
  const push = (
    key: ExpressionNode,
    anchor: ExpressionNode,
    operator: ">" | "<",
    after: ExpressionNode | undefined,
    tie: ExpressionNode | undefined,
  ) => {
    keys.push(key)
    anchors.push(anchor)
    operators.push(operator)
    afters.push(after)
    ties.push(tie)
  }
  for (let index = 0; index < count; index++) {
    const order = orderBy[index]!
    const key = getKeyExpression(order.expression)
    const operator = (order.direction === "asc") !== reverse ? ">" : "<"
    if (isNullRank(node, index)) {
      const next = orderBy[index + 1]!
      const column = getKeyExpression(next.expression)
      // The rank of `NULL` of a column or a field and its value, such as `score IS NULL, score`, sort as the column does with its rows of `NULL` apart, which an index of both reads by one comparison of rows, so the rank is compared as a sort key that is never `NULL`.
      const { anchor, isNull, nullable } = readValue(index + 1)
      const columnOperator = (next.direction === "asc") !== reverse ? ">" : "<"
      // Skips the sort key of the column, which is compared here.
      index++
      if (!nullable) {
        // The rank of a column that is not nullable is the same for every row, so the column is compared alone, as without it.
        push(column, anchor, columnOperator, undefined, undefined)
        continue
      }
      // isNullRank checked that the key is a null test of this column, possibly negated.
      const test = getNullTest(key)!
      const negated = key.kind === "not"
      if (isNull === undefined) {
        // Only PostgreSQL tells the rank of the value, and within a rank, the rows of `NULL` tie and the others compare with the value.
        const rank = createNullTestNode(anchor, test.operator)
        push(key, negated ? negateNode(rank) : rank, operator, undefined, undefined)
        push(
          column,
          anchor,
          columnOperator,
          compare(column, columnOperator, anchor),
          createNotDistinctNode(column, anchor),
        )
      } else {
        const testsNull =
          test.operator === "IS NULL" || test.operator === "IS NOT DISTINCT FROM NULL"
        const ranksNull = testsNull !== negated
        const rank = ranksNull === isNull
        const last = keys.length - 1
        // Whether the rank continues the comparison of rows of the sort keys before it, which bounds an index of all of them.
        const continuesRows =
          last >= 0 && afters[last] === undefined && operators[last] === operator
        if ((operator === ">") === rank && !continuesRows) {
          // No rank comes after that of the value, so the rows after it are those of its rank, which the conditions of the rank select, rather than a comparison of the rank, which an index takes only as a bound of its first column where the column is left out or sorts in the other direction.
          push(key, falseNode, operator, falseNode, rank ? key : negateNode(key))
        } else {
          push(key, rank ? trueNode : falseNode, operator, undefined, undefined)
        }
        // `NULL` ties with every row of its rank, so the column is compared only for a value.
        if (!isNull) {
          push(column, anchor, columnOperator, undefined, undefined)
        }
      }
      continue
    }
    const { anchor, isNull, nullable } = readValue(index)
    // Whether `NULL` comes before the other values in the order that the rows are compared in.
    const nullsFirst =
      (order.nulls === undefined ? order.direction === "desc" : order.nulls === "first") !== reverse
    // The null tests below are written with `DISTINCT`, since `IS NULL` and `IS NOT NULL` read the fields of a composite value; for other values PostgreSQL parses both forms into the same test, so an index bounds them alike.
    let after: ExpressionNode | undefined
    let tie: ExpressionNode | undefined
    if (!nullable) {
      // `NULL` of an expression compares as unknown, so it chooses no row from this sort key on.
    } else if (isNull === true) {
      // No comparison reads `NULL`: the rows of `NULL` tie, and every other row is on one side of them.
      tie = createNullTestNode(key, "IS NOT DISTINCT FROM NULL")
      after = nullsFirst ? createNullTestNode(key, "IS DISTINCT FROM NULL") : falseNode
    } else if (isNull === false) {
      // A comparison leaves out the rows of `NULL`, which is right where they come first.
      if (!nullsFirst) {
        after = combineNodes("or", [
          compare(key, operator, anchor),
          createNullTestNode(key, "IS NOT DISTINCT FROM NULL"),
        ])
        tie = compare(key, "=", anchor)
      }
    } else {
      // Only PostgreSQL tells whether the value is `NULL`, such as of a column of the row of a parent query.
      after = combineNodes("or", [
        compare(key, operator, anchor),
        combineNodes("and", [
          createNullTestNode(nullsFirst ? anchor : key, "IS NOT DISTINCT FROM NULL"),
          createNullTestNode(nullsFirst ? key : anchor, "IS DISTINCT FROM NULL"),
        ]),
      ])
      tie = createNotDistinctNode(key, anchor)
    }
    push(key, anchor, operator, after, tie)
  }
  // The rows after the values: those after the value of the first sort key, and of those that tie with it, the rows after the values of the other sort keys.
  // It is built from the last sort key, taking the adjacent sort keys that compare with one operator together as a row.
  let condition: ExpressionNode | undefined
  let end = keys.length
  while (end > 0) {
    let start = end - 1
    const after = afters[start]
    if (after !== undefined) {
      condition =
        condition === undefined
          ? after
          : combineNodes("or", [after, combineNodes("and", [ties[start]!, condition])])
    } else {
      const operator = operators[start]!
      while (start > 0 && afters[start - 1] === undefined && operators[start - 1] === operator) {
        start--
      }
      const strict = compareRows(keys, operator, anchors, start, end)
      if (condition === undefined || (condition.kind === "boolean" && !condition.value)) {
        condition = strict
      } else if (start === 0) {
        // The bound of the first sort keys is a condition that an index of them takes, which the alternatives of `OR` are not; within it, the rows that are not after their values tie with them.
        condition = combineNodes("and", [
          compareRows(keys, `${operator}=`, anchors, start, end),
          combineNodes("or", [strict, condition]),
        ])
      } else {
        condition = combineNodes("or", [
          strict,
          combineNodes("and", [compareRows(keys, "=", anchors, start, end), condition]),
        ])
      }
    }
    end = start
  }
  return condition!
}

/**
 * Tells whether `node`, the value of a sort key, is `NULL`, or `undefined` when only PostgreSQL knows.
 */
function isNullValue(node: ExpressionNode): boolean | undefined {
  switch (node.kind) {
    case "param":
      return node.value === null
    case "cast":
      return isNullValue(node.operand)
    case "column":
      return mayBeNull(node) ? undefined : false
    default:
      return undefined
  }
}

/** Returns the key of the column of the table of `node` that `expression`, of a sort key, is, or `undefined` for another expression. */
export function getOwnKey(node: QueryNode, expression: ExpressionNode): string | undefined {
  return expression.kind === "column" && expression.source === node.from
    ? expression.key
    : undefined
}

/** Tells whether the sort key of `node` at `index` is the rank of `NULL` of the value of the next one. */
export function isNullRank({ orderBy }: QueryNode, index: number): boolean {
  const expression = getKeyExpression(orderBy[index]!.expression)
  if (expression.kind === "column") {
    return false
  }
  const ranked = getNullTest(expression)?.operand
  const next = orderBy[index + 1]
  return (
    ranked !== undefined &&
    next !== undefined &&
    isSameValue(getKeyExpression(next.expression), ranked)
  )
}

/**
 * Returns the selected fields, at least one, under whose keys `SortKeyValues` holds the value of the sort key of `node` at `index`, which is not a column of the table.
 *
 * It rejects a value that no field has, or only one with the key of a column of the table.
 * It also rejects an aggregate, which `WHERE` cannot compare, and a query, which the condition would repeat, also inside an expression.
 */
export function findKeyFields(
  node: QueryNode,
  index: number,
  method: string,
): readonly ScalarProjection[] {
  const { table } = node.from
  const key = node.orderBy[index]!.expression
  if (holdsAggregateOrQuery(getKeyExpression(key))) {
    throw new Error(
      `${method} cannot compare an aggregate or a query, which sort key ${index + 1} of the query holds; select it as a field and pass the query to from, where the field is a column`,
    )
  }
  const found = findFields(node, key)
  const fields = dropColumnKeys(found, table)
  if (fields.length === 0) {
    throw new Error(
      found.length === 0
        ? `${method} reads the value of a sort key other than a column of ${table.kind} "${table.name}" from a selected field; select the value of sort key ${index + 1} of the query, and sort by the field`
        : `${method} cannot read the value of sort key ${index + 1} of the query from the selected field "${found[0]!.key}", since ${isUnionRows(table) ? "each query of unionAll selects a value under this key" : `${table.kind} "${table.name}" has a column of this key`}; select the value under another key`,
    )
  }
  return fields
}

/** Drops the fields that have the key of a column of `table`, under which `SortKeyValues` holds the value of the column. */
function dropColumnKeys(
  fields: readonly ScalarProjection[],
  table: AnyRowSource,
): readonly ScalarProjection[] {
  return fields.filter(field => !isColumnKey(table, field.key))
}

/** Returns the selected field that `key`, a sort key of `node`, names, or else every field of the same value. */
function findFields(node: QueryNode, key: ExpressionNode): ScalarProjection[] {
  const fields: ScalarProjection[] = []
  // The only field of a query of values has a key of its own, which users do not see.
  if (node.value) {
    return fields
  }
  const expression = getKeyExpression(key)
  for (const field of node.projections) {
    if (
      isFixedSelection(field) ||
      isNestedSelection(field) ||
      isVaryingSelection(field) ||
      !isSameValue(field.expression, expression)
    ) {
      continue
    }
    if (key.kind === "selectedField" && field.key === key.key) {
      return [field as ScalarProjection]
    }
    fields.push(field as ScalarProjection)
  }
  return fields
}

/** Returns the first selected field of the value of the sort key of `node` at `index` that `given` has, and rejects `given` without one. */
function findGivenField(
  node: QueryNode,
  index: number,
  given: Readonly<Record<string, unknown>>,
  method: string,
): ScalarProjection {
  const key = node.orderBy[index]!.expression
  const column = getOwnKey(node, getKeyExpression(key))
  const fields =
    column === undefined
      ? findKeyFields(node, index, method)
      : dropColumnKeys(findFields(node, key), node.from.table)
  const found = fields.find(field => readOwn(given, field.key) !== undefined)
  if (found === undefined) {
    const name = describeValue(node, column, column === undefined ? fields[0]!.key : undefined)
    throw new TypeError(`${method} got no value of ${name}, which the query sorts by`)
  }
  return found
}

/** Names the value of a sort key of `node` in an error: the selected field under the key `field`, or else the column `column` of the table. */
function describeValue(
  { from: { table } }: QueryNode,
  column: string | undefined,
  field: string | undefined,
): string {
  return field === undefined
    ? `column "${column}" of ${table.kind} "${table.name}"`
    : `field "${field}"`
}

/** Reads an own property of `given`, as an object condition does, so that a key named as a member of `Object` is not read from the prototype. */
function readOwn(given: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(given, key) ? given[key] : undefined
}

/** Tells whether `node` is a column of the rows of a query. */
export function isQueryRowsColumn(node: ExpressionNode): boolean {
  return node.kind === "column" && node.source.kind === "table" && isQueryRows(node.source.table)
}

/** Tells whether `node` holds an aggregate or a query at any depth. */
function holdsAggregateOrQuery(node: ExpressionNode): boolean {
  let found = false
  visitNodes(node, child => {
    found ||= child.kind === "aggregate" || child.kind === "nestedQuery" || child.kind === "inQuery"
    return found
  })
  return found
}

/** Returns the null test of a sort key, including one inside an explicit `NOT`. */
function getNullTest(node: ExpressionNode): NullTestNode | undefined {
  const test = node.kind === "not" ? node.operand : node
  return test.kind === "nullTest" ? test : undefined
}

/**
 * Creates `left IS NOT DISTINCT FROM right`, with `right`, and `left` unless it is a column, in parentheses.
 *
 * A raw node interpolates its values as they are, so without the parentheses an operator of a value, such as `OR`, would bind to `IS NOT DISTINCT FROM`.
 */
function createNotDistinctNode(left: ExpressionNode, right: ExpressionNode): ExpressionNode {
  return createNode({
    kind: "raw",
    fragments:
      left.kind === "column"
        ? ["", " IS NOT DISTINCT FROM (", ")"]
        : ["(", ") IS NOT DISTINCT FROM (", ")"],
    values: [left, right],
    scalar: true,
  })
}

function compare(
  left: ExpressionNode,
  operator: ComparisonNode["operator"],
  right: ExpressionNode,
): ExpressionNode {
  return createNode({ kind: "comparison", operator, left, right })
}

/** Compares the sort keys `keys` from `start` to `end` with their values `anchors` by `operator`: one with its value, and several as rows, such as `(a, b) > ($1, $2)`, which PostgreSQL compares by the first pair that differs. */
function compareRows(
  keys: readonly ExpressionNode[],
  operator: ComparisonNode["operator"],
  anchors: readonly ExpressionNode[],
  start: number,
  end: number,
): ExpressionNode {
  if (end - start === 1) {
    return compare(keys[start]!, operator, anchors[start]!)
  }
  // A list without parentheses: the compiler adds them to a fragment that is an operand of a comparison, which makes it a row.
  return compare(
    createList("", keys.slice(start, end), "", true),
    operator,
    createList("", anchors.slice(start, end), "", true),
  )
}
