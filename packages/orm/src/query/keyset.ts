// Keyset filters of queries: the conditions of `after` and `before`, which keep the rows that come after or before the values of the sort keys of a query in its order.

import { combineNodes, negateNode } from "../ast/boolean"
import type { ColumnRefNode, ComparisonNode, ExpressionNode, NullTestNode } from "../ast/nodes"
import { createList, createNode, createNullTestNode, falseNode, trueNode } from "../ast/nodes"
import { isSameValue } from "../ast/projections"
import { isOperandSource, toValueNode } from "../expression/expression"
import { isColumnValues } from "../expression/predicates"
import type { AnyRowSource } from "../table/table"
import { requireColumn } from "../table/table"
import type { AnyType, ColumnTypesOf } from "../type/type"

import type { QueryNode } from "./node"
import { getKeyExpression } from "./order"
import { isQueryRows, mayBeNull } from "./query-source"

/**
 * Values of the columns that a query over table `T` sorts by, by column key, which `after` and `before` take.
 *
 * A value is one that the column takes, an expression, such as a column of the row of a parent query, or a query of one value.
 * The value that a nullable column passes as `NULL`, such as `null`, stands for its rows of `NULL`.
 *
 * The object may have other properties, which are ignored, so that it can be a record of the table or the columns of a parent query.
 */
export type SortKeyValues<T extends AnyRowSource> = {
  readonly [K in keyof T["columns"]]?:
    | ColumnTypesOf<T["columns"][K]["type"]>["operand"]
    | ColumnTypesOf<T["columns"][K]["type"]>["nullInput"]
}

/**
 * Creates the condition of `after` or `before`, named by `method`, of query `node`.
 *
 * The condition keeps the rows that come strictly after, or before, `values` of the sort keys in the order that the query has; `values` is `SortKeyValues`, checked at runtime.
 * It rejects a query without an order, a query of `distinctOn`, and a sort key other than a column of the table or the rank of `NULL` of such a column right before it.
 * It also rejects an object without the value of a sort key, and `NULL` for a column of a table that is not nullable.
 * A column of the rows of a query takes `NULL`, also where it is never `NULL`, since its type does not tell whether it may be.
 */
export function createKeysetFilter(
  node: QueryNode,
  method: "after" | "before",
  values: unknown,
): ExpressionNode {
  const { orderBy, from } = node
  const { table } = from
  const readsQuery = isQueryRows(table)
  const count = orderBy.length
  if (count === 0) {
    throw new Error(`${method} requires an order of the query; call orderBy before it`)
  }
  if (node.distinctOn.length > 0) {
    throw new Error(
      `${method} cannot be used with distinctOn: it filters the rows before distinctOn chooses the first row of each group`,
    )
  }
  // An expression or a query would read as an object of column values, whose keys are its properties.
  if (isOperandSource(values) || !isColumnValues(values)) {
    throw new TypeError(
      `${method} takes an object of the values of the columns that the query sorts by`,
    )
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
  /** Returns the value of `column` as a node, whether it is `NULL`, and whether the column or the value may be; it rejects a missing value, and `NULL` for a column of a table that is not nullable. */
  const readValue = (column: ColumnRefNode, type: AnyType) => {
    const { key } = column
    // An own property, as an object condition reads it, so that a column named as a member of `Object` is not read from the prototype.
    const value = Object.hasOwn(given, key) ? given[key] : undefined
    if (value === undefined) {
      throw new TypeError(
        `${method} got no value of column "${key}" of ${table.kind} "${table.name}", which the query sorts by`,
      )
    }
    const anchor = toValueNode(value, type)
    const isNull = isNullValue(anchor)
    if (isNull === true && !readsQuery && !type.isNullable) {
      throw new TypeError(
        `${method} got NULL for column "${key}" of ${table.kind} "${table.name}", which is not nullable`,
      )
    }
    return {
      anchor,
      isNull,
      nullable: readsQuery ? isNull !== false || mayBeNull(column) : type.isNullable,
    }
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
    const column = getKeysetColumn(node, index, method)
    if (key !== column) {
      const next = orderBy[index + 1]!
      // The rank of `NULL` of a column and the column, such as `score IS NULL, score`, sort as the column does with its rows of `NULL` apart, which an index of both reads by one comparison of rows, so the rank is compared as a sort key that is never `NULL`.
      const { anchor, isNull, nullable } = readValue(column, requireColumn(table, column.key).type)
      const columnOperator = (next.direction === "asc") !== reverse ? ">" : "<"
      // Skips the sort key of the column, which is compared here.
      index++
      if (!nullable) {
        // The rank of a column that is not nullable is the same for every row, so the column is compared alone, as without it.
        push(column, anchor, columnOperator, undefined, undefined)
        continue
      }
      // getKeysetColumn checked that the key is a null test of this column, possibly negated.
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
        const ranksNull = (test.operator === "IS NULL") !== negated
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
    const { anchor, isNull, nullable } = readValue(column, requireColumn(table, column.key).type)
    // Whether `NULL` comes before the other values in the order that the rows are compared in.
    const nullsFirst =
      (order.nulls === undefined ? order.direction === "desc" : order.nulls === "first") !== reverse
    let after: ExpressionNode | undefined
    let tie: ExpressionNode | undefined
    if (!nullable) {
      // `NULL` of an expression compares as unknown, so it chooses no row from this sort key on.
    } else if (isNull === true) {
      // No comparison reads `NULL`: the rows of `NULL` tie, and every other row is on one side of them.
      tie = createNullTestNode(key, "IS NULL")
      after = nullsFirst ? createNullTestNode(key, "IS NOT NULL") : falseNode
    } else if (isNull === false) {
      // A comparison leaves out the rows of `NULL`, which is right where they come first.
      if (!nullsFirst) {
        after = combineNodes("or", [
          compare(key, operator, anchor),
          createNullTestNode(key, "IS NULL"),
        ])
        tie = compare(key, "=", anchor)
      }
    } else {
      // Only PostgreSQL tells whether the value is `NULL`, such as of a column of the row of a parent query.
      after = combineNodes("or", [
        compare(key, operator, anchor),
        combineNodes("and", [
          createNullTestNode(nullsFirst ? anchor : key, "IS NULL"),
          createNullTestNode(nullsFirst ? key : anchor, "IS NOT NULL"),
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

/** Returns a sort column or the column immediately following its NULL rank, rejecting other expressions. */
export function getKeysetColumn(node: QueryNode, index: number, method: string): ColumnRefNode {
  const { orderBy, from } = node
  const key = getKeyExpression(orderBy[index]!.expression)
  // A selected column sorts by its column too, which a condition reads where it cannot read a selected field.
  if (key.kind === "column" && key.source === from) {
    return key
  }
  const ranked = getNullTest(key)?.operand
  const next = orderBy[index + 1]
  if (
    ranked?.kind === "column" &&
    ranked.source === from &&
    next !== undefined &&
    isSameValue(next.expression, ranked)
  ) {
    return ranked
  }
  const { table } = from
  throw new Error(
    `${method} takes only sort keys of columns of ${table.kind} "${table.name}", each optionally preceded by its isNull() or isNotNull() test, with or without not(); sort key ${index + 1} of the query is another expression`,
  )
}

/** Returns the null test of a sort key, including one inside an explicit `NOT`. */
function getNullTest(node: ExpressionNode): NullTestNode | undefined {
  const test = node.kind === "not" ? node.operand : node
  return test.kind === "nullTest" ? test : undefined
}

/**
 * Creates `left IS NOT DISTINCT FROM right`, with `right` in parentheses.
 *
 * A raw node interpolates its values as they are, so without the parentheses an operator of the value, such as `OR`, would bind to `IS NOT DISTINCT FROM`.
 */
function createNotDistinctNode(left: ExpressionNode, right: ExpressionNode): ExpressionNode {
  return createNode({
    kind: "raw",
    fragments: ["", " IS NOT DISTINCT FROM (", ")"],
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
