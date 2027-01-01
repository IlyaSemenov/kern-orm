// Rows of a query that an aggregate or exists reads: the statement that gives them from the source of the query, with the fields that its keys read.

import type {
  ExpressionNode,
  OrderNode,
  ProjectionNode,
  ScalarProjection,
  SelectNode,
  SourceNode,
} from "../ast/nodes"
import { noOrder, noProjections } from "../ast/nodes"
import { findValueProjection, isSameValue } from "../ast/projections"
import type { QueryNode, SelectedNode, SqlSelectedNode } from "../query/node"
import { isFixedSelection, isNestedSelection, isVaryingSelection } from "../query/node"
import { getKeyExpression } from "../query/order"
import { checkNoVaryingField } from "../query/query-source"
import { text } from "../type/builtins/text"

import type { LoweringContext } from "./context"
import { checkDistinct, checkDistinctOnOrder } from "./distinct"
import {
  isFieldValue,
  lowerFilters,
  lowerKeys,
  lowerOrder,
  lowerSelectedValue,
  lowerValue,
} from "./expression"
import { lowerJoins } from "./join"
import { getSqlFields, lowerProjections, separateNamedFields } from "./projection"
import { lowerSource } from "./source"

/** Statement of the rows of a query that an aggregate or `EXISTS` reads. */
interface LoweredRows {
  readonly query: SelectNode<SourceNode>
  /** Key of the projection of the argument of the aggregate among the projections of `query`, or `undefined` without an argument. */
  readonly valueKey: string | undefined
}

/**
 * Lowers the rows of `node`, a query made by an aggregate method or `exists`, to the statement that gives them, which an aggregate reads from a derived source and `EXISTS` reads as it is.
 *
 * The keys, the order, and `argument`, the first argument of the aggregate, or `undefined` for `count(*)` and `exists`, read the fields that the query selected before, as those of the query of these fields do: a field is one projection, referred to by its position.
 * PostgreSQL merges expressions of equal text in `GROUP BY`, also of a volatile function, and does not find a key that holds a query in its copy, whereas positions keep two fields apart and name one key.
 *
 * - The statement of `distinct` selects all the fields, which `DISTINCT` compares, and `argument` must be one of them, as a sort key must be, since duplicates can differ in any other value.
 * - Another statement selects `argument`, the keys of `distinctOn`, since PostgreSQL requires a select list with `DISTINCT ON`, and the keys of the groups that are fields of expressions rather than of columns.
 *   It selects no other field, since an aggregate reads the rows of the source rather than of the select list, so a field that it does not read is not evaluated.
 *
 * The number of the rows, which `count(*)` and `EXISTS` read, does not depend on the order, so their statement has none, though the order of `distinct` and `distinctOn` is checked as that of the query of the fields is.
 */
export function lowerRows(
  node: QueryNode,
  context: LoweringContext,
  argument: ExpressionNode | undefined,
): LoweredRows {
  const { distinct } = node
  if (distinct) {
    checkNoVaryingField(node.replacedFields!, "distinct")
  }
  const sortKeys =
    argument !== undefined || distinct || node.distinctOn.length > 0 ? node.orderBy : noOrder
  const selected = distinct ? getSqlFields(node.replacedFields!) : getFieldsOfKeys(node, sortKeys)
  const projections =
    selected.length === 0
      ? noProjections
      : separateNamedFields(lowerProjections(selected, context), selected, {
          orderBy: sortKeys,
          groupBy: node.groupBy,
          distinctOn: node.distinctOn,
        })
  const orderBy = lowerOrder(sortKeys, context, selected, projections)
  const groupBy = lowerKeys(node.groupBy, context, selected, projections)
  const distinctOn = lowerKeys(node.distinctOn, context, selected, projections)
  const value =
    argument === undefined
      ? undefined
      : lowerArgument(argument, node, groupBy, context, selected, projections)
  let sourced: readonly ProjectionNode[]
  let valueKey: string | undefined
  if (distinct) {
    checkDistinct(projections, orderBy)
    sourced = projections
    if (value !== undefined) {
      const position = findValueProjection(projections, value)
      if (position === -1) {
        throw new Error(
          "An aggregate of a query of distinct reads only its selected fields, since duplicates can differ in any other value; select the value to aggregate it",
        )
      }
      valueKey = projections[position]!.key
    }
  } else {
    if (distinctOn !== undefined) {
      checkDistinctOnOrder(projections, distinctOn, orderBy)
    }
    valueKey = value === undefined ? undefined : "value"
    sourced = projectKeys(value, distinctOn, groupBy, projections)
  }
  return {
    query: Object.freeze({
      kind: "select",
      from: lowerSource(node.from, context),
      joins: lowerJoins(node.joins, context),
      projections: sourced,
      filters: lowerFilters(node.filters, context),
      groupBy,
      having: lowerValue(node.having, context),
      orderBy: argument === undefined ? noOrder : orderBy,
      limit: node.limit,
      offset: node.offset,
      distinct,
      distinctOn,
      rows: "many",
      value: false,
      guaranteedBy: undefined,
    }),
    valueKey,
  }
}

/**
 * Creates the projections of the statement of rows other than of `distinct`: `value`, the argument of the aggregate, under the key `value`, each key of `distinctOn`, and each key of `groupBy` that is a field among `projections`, once each.
 *
 * A key of a group that is a column or no field stays in `GROUP BY`, as in the query of the fields.
 */
function projectKeys(
  value: ExpressionNode | undefined,
  distinctOn: readonly ExpressionNode[] | undefined,
  groupBy: readonly ExpressionNode[] | undefined,
  projections: readonly ProjectionNode[],
): readonly ProjectionNode[] {
  if (value === undefined && distinctOn === undefined && projections.length === 0) {
    return noProjections
  }
  // A projection of the source is never decoded, so its type `text` only completes it.
  const keyed: ScalarProjection[] = []
  if (value !== undefined) {
    keyed.push(Object.freeze({ key: "value", expression: value, type: text }))
  }
  if (distinctOn !== undefined) {
    for (let index = 0; index < distinctOn.length; index++) {
      const key = distinctOn[index]!
      if (findValueProjection(keyed, key) === -1) {
        keyed.push(Object.freeze({ key: `$key${index + 1}`, expression: key, type: text }))
      }
    }
  }
  if (groupBy !== undefined) {
    for (let index = 0; index < groupBy.length; index++) {
      const key = groupBy[index]!
      if (findValueProjection(projections, key) !== -1 && findValueProjection(keyed, key) === -1) {
        keyed.push(Object.freeze({ key: `$group${index + 1}`, expression: key, type: text }))
      }
    }
  }
  return keyed
}

/** Returns the fields that `node`, a query made by an aggregate method or `exists`, selected before and whose values its keys of groups and of `distinctOn` or the sort keys of `orderBy` read, in the order of the fields. */
function getFieldsOfKeys(
  { replacedFields, groupBy, distinctOn }: QueryNode,
  orderBy: readonly OrderNode[],
): readonly SqlSelectedNode[] {
  if (groupBy.length === 0 && distinctOn.length === 0 && orderBy.length === 0) {
    return noProjections
  }
  let fields: SqlSelectedNode[] | undefined
  for (const field of replacedFields!) {
    if (
      groupBy.some(key => readsField(key, field)) ||
      distinctOn.some(key => readsField(key, field)) ||
      orderBy.some(order => readsField(order.expression, field))
    ) {
      fields ??= []
      // A key reads no fixed field.
      fields.push(field as SqlSelectedNode)
    }
  }
  return fields ?? noProjections
}

/**
 * Tells whether `key`, a sort key or a key of a group or of `distinctOn`, reads the value of `field` or of another field of its expression.
 *
 * Every field of the expression counts, since the expression without a name is the value of the first one.
 * A column does not, since it has one value wherever it is.
 */
function readsField(key: ExpressionNode, field: SelectedNode): boolean {
  if (isFixedSelection(field) || isVaryingSelection(field)) {
    return false
  }
  if (isNestedSelection(field)) {
    return isFieldValue(field, key)
  }
  const { expression } = field
  return expression.kind !== "column" && isSameValue(expression, getKeyExpression(key))
}

/**
 * Lowers `argument`, the argument of an aggregate of `node`, as `lowerSelectedValue` does, except that the expression of keys of groups is the first of them among `groupBy`, the lowered keys, unless the field that it stands for is a key itself.
 *
 * The statement of the rows selects only the fields that are keys, so an argument taken for another field of the expression would be a copy of the key with parameters of its own, which PostgreSQL does not find in `GROUP BY`.
 */
function lowerArgument(
  argument: ExpressionNode,
  node: QueryNode,
  groupBy: readonly ExpressionNode[] | undefined,
  context: LoweringContext,
  selected: readonly SqlSelectedNode[],
  projections: readonly ProjectionNode[],
): ExpressionNode {
  const value = lowerSelectedValue(argument, context, selected, projections)
  // The statement of `distinct` selects every field.
  if (groupBy === undefined || node.distinct || groupBy.includes(value)) {
    return value
  }
  const position = node.groupBy.findIndex(key => isSameValue(getKeyExpression(key), argument))
  return position === -1 ? value : groupBy[position]!
}
