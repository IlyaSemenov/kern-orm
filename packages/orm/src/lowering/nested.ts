// Packs the rows of a nested query as positional JSON arrays in one value of the row of its parent, which result decoding reads by the result plan of the nested query.

import type {
  DerivedSourceNode,
  ExpressionNode,
  ProjectionNode,
  RawSqlNode,
  ScalarProjection,
  SelectNode,
  SourceNode,
} from "../ast/nodes"
import { createList, createNode, createSelectNode, noFilters, noJoins, noOrder } from "../ast/nodes"
import {
  bindsReference,
  findSource,
  mayAggregateSources,
  readsOnlySources,
} from "../ast/references"
import type { NestedField, ResultPlan } from "../result/result"
import { text } from "../type/builtins/text"
import type { AnyType } from "../type/type"

import { deriveSeparateSource, isMergeable, isTableColumn, zeroNode } from "./order"
import { readValue } from "./read"

/** Maximum number of arguments of a PostgreSQL function, `FUNC_MAX_ARGS` of its default build. */
const maxFunctionArguments = 100

// A scalar subquery in the select list rather than a LATERAL join: with a limit, PostgreSQL evaluates it after the sort of the parent and stops once it has the rows of the limit, while it evaluates a LATERAL join for every row before them.
/**
 * Creates the projection of the rows of `query` packed as JSON under `key`, selected as a scalar subquery and decoded by the result plan of `query`.
 *
 * Rows `many` are one array, and the other rows modes are one packed row or `NULL` without a row; a scalar subquery fails with several rows.
 */
export function projectRows(key: string, query: SelectNode): ProjectionNode {
  const packed = packRows(query)
  const { nested } = packed.projections[0] as NestedField
  return Object.freeze({ key, expression: createNode({ kind: "subquery", query: packed }), nested })
}

/**
 * Creates a query whose only projection is the rows of `query` packed as JSON, a field decoded by the result plan of `query`.
 *
 * Rows `many` are packed as an array in the order of `query`, and the created query returns one row.
 * Otherwise the created query returns a packed row for each row of `query`, so a scalar subquery of it gives the packed row, `NULL` without a row, and fails with several rows.
 */
export function packRows(query: SelectNode): SelectNode {
  const { projections } = query
  const many = query.rows === "many"
  // A derived source, if the query needs one, evaluates each expression of the query once.
  const derived = packsOverSource(query) ? undefined : deriveSeparateSource(query, many)
  const order = derived === undefined ? query.orderBy : derived.order

  // A function takes at most 100 arguments, so a wider row is an array of JSON values.
  const wide = projections.length > maxFunctionArguments
  const values: ExpressionNode[] = []
  for (const projection of projections) {
    const value: ExpressionNode =
      derived === undefined
        ? projection.expression
        : createNode({ kind: "column", source: derived.source, key: projection.key })
    if (projection.nested !== undefined || projection.format === "json") {
      // Nested rows are JSON already, so they stay JSON in the packed row.
      values.push(value)
    } else {
      // A varying field of a union is text already.
      const scalar = projection.type === undefined ? value : packScalar(value, projection)
      values.push(wide ? createList("to_json(", [scalar], ")") : scalar)
    }
  }
  // Without values, a packed row is `[]`, a row without fields, which differs from a missing row.
  const row = wide
    ? createList("array_to_json(ARRAY[", values, "])")
    : createList("json_build_array(", values, ")")

  let packed: ExpressionNode = row
  if (many) {
    // `json_agg` gives `NULL` without rows.
    packed = createNode<RawSqlNode>({
      kind: "raw",
      fragments: ["coalesce(", ", '[]'::json)"],
      values: [
        createNode({
          kind: "aggregate",
          name: "json_agg",
          distinct: false,
          arguments: [row],
          orderBy: order,
          filter: undefined,
        }),
      ],
    })
  }

  const plan: ResultPlan = Object.freeze({
    fields: projections,
    rows: query.rows,
    value: query.value,
    guaranteedBy: query.guaranteedBy,
    recordTemplate: query.recordTemplate,
    variants: query.variants,
    conversion: query.conversion,
  })
  const projection: ProjectionNode = Object.freeze({
    key: "rows",
    expression: packed,
    nested: plan,
  })
  return derived === undefined
    ? Object.freeze({
        kind: "select",
        from: query.from,
        joins: query.joins,
        projections: [projection],
        filters: query.filters,
        // Rows `many` are sorted in the aggregate, and one packed row has no order to keep.
        orderBy: noOrder,
        limit: undefined,
        offset: undefined,
        rows: "many",
        value: false,
        guaranteedBy: undefined,
      })
    : createSelectNode(derived.source, [projection])
}

/**
 * Tells whether `packRows` packs the rows of `query` over its source, such as its table, rather than over a derived source of its rows, which a query needs unless all of these hold:
 *
 * - It has no clause that applies before its rows are packed, such as `DISTINCT` or a limit: the clauses that make it not mergeable, as `isMergeable` tells.
 * - Its scalars are columns of its sources that can be repeated, as `isRepeatable` tells, since packing may read a value twice.
 * - Its fields, and its sort keys with rows `many`, read its sources and no source of an enclosing query, so that PostgreSQL assigns the aggregate of the packed rows to this query, and `lowerPage` of an enclosing query does not take the SQL of the packing for an aggregate of its rows.
 * - Its nested queries hold no aggregate of its rows, which the aggregate of the packed rows could not contain.
 */
function packsOverSource(query: SelectNode): boolean {
  if (query.from === undefined || !isMergeable(query)) {
    return false
  }
  if (query.rows === "many") {
    for (const { expression } of query.orderBy) {
      if (!isColumnOf(expression, query)) {
        return false
      }
    }
  }
  for (const { expression, nested } of query.projections) {
    if (
      nested === undefined
        ? !isRepeatable(expression, query)
        : !readsOnlySources(expression, query) || mayAggregateSources(expression, query)
    ) {
      return false
    }
  }
  return true
}

/** Tells whether `node` is a column of a source of `query` that can be repeated without evaluating an expression of the query again: of a table or a view, or of a derived source that PostgreSQL does not merge into `query` or that reads such a column itself. */
function isRepeatable(node: ExpressionNode, query: SelectNode): boolean {
  if (node.kind !== "column") {
    return false
  }
  const declared = findSource(query, node.source)
  if (declared?.kind !== "derived") {
    return declared !== undefined
  }
  const { query: derived } = declared
  switch (derived.kind) {
    case "union":
      // PostgreSQL merges the queries of `UNION ALL` one by one.
      return derived.queries.every(member => isRepeatableField(node.key, member))
    case "cte":
      // PostgreSQL can merge one that a statement reads once.
      return isRepeatableField(node.key, derived.query)
    case "select":
      return isRepeatableField(node.key, derived)
    default:
      return derived satisfies never
  }
}

/** Tells whether the field `key` of `query`, a query of a derived source, can be repeated, as `isRepeatable` tells. */
function isRepeatableField(key: string, query: SelectNode): boolean {
  if (!isMergeable(query)) {
    return true
  }
  const projection = query.projections.find(field => field.key === key)
  return projection !== undefined && isRepeatable(projection.expression, query)
}

/**
 * Packs the field of `projection`, a scalar of `query`, as `packScalar` does, over `rows`, the source of the rows of `query`.
 *
 * PostgreSQL may merge `rows` into the statement that reads it, and would then evaluate an expression at each of the two references of `packScalar`, so a subquery that it does not merge reads such an expression once.
 */
export function packField(
  rows: SourceNode,
  projection: ScalarProjection,
  query: SelectNode,
): ExpressionNode {
  const { key, type } = projection
  const value = createNode<ExpressionNode>({ kind: "column", source: rows, key })
  if (getTextCast(projection) !== undefined || isRepeatableField(key, query)) {
    return packScalar(value, projection)
  }
  const source: DerivedSourceNode<SelectNode> = Object.freeze({
    kind: "derived",
    query: Object.freeze({
      kind: "select",
      from: undefined,
      joins: noJoins,
      projections: [Object.freeze({ key, expression: value, type })],
      filters: noFilters,
      orderBy: noOrder,
      limit: undefined,
      offset: zeroNode,
      rows: "many",
      value: false,
      guaranteedBy: undefined,
    }),
    lateral: false,
  })
  const packed = packScalar(createNode({ kind: "column", source, key }), projection)
  return createNode({
    kind: "subquery",
    query: createSelectNode(source, [Object.freeze({ key, expression: packed, type: text })]),
  })
}

/** Tells whether `node` is a column of a source of `query`, also of the table that the source replaces. */
function isColumnOf(node: ExpressionNode, query: SelectNode): boolean {
  return node.kind === "column" && bindsReference(query, node.source)
}

/**
 * Packs `value`, the scalar of `projection` or the column of its derived source, as the PostgreSQL text representation that its type decodes, of the value or of the result of the read expression of the type, or `NULL`.
 */
function packScalar(value: ExpressionNode, projection: ScalarProjection): ExpressionNode {
  const castToText = getTextCast(projection)
  if (castToText !== undefined) {
    return createNode({ kind: "read", operand: value, read: castToText })
  }
  // `format` turns `NULL` into an empty string, so `NULL` is tested apart, and `IS NULL` would also hold for a composite whose fields are all `NULL`.
  // The test reads the value itself: a read expression is `NULL` only for `NULL`, so it is evaluated once.
  return createNode({
    kind: "raw",
    fragments: ["CASE WHEN ", " IS NOT DISTINCT FROM NULL THEN NULL ELSE format('%s', ", ") END"],
    values: [value, readValue(value, projection.type)],
  })
}

/**
 * Returns the cast to text of the type of the scalar of `projection`, which PostgreSQL evaluates faster than `format` with a test of `NULL`, or `undefined` for a scalar that takes `format`.
 *
 * Only a column of a table tells the PostgreSQL type of its values: the type of another expression tells only how to decode it, such as `text` of a `CASE` that gives a `char(3)` value.
 * The type of the projection, which may differ from the one of the column, gives the read expression.
 */
function getTextCast({ expression, type }: ScalarProjection): AnyType["castToText"] {
  return type.read === undefined && isTableColumn(expression)
    ? expression.source.table.columns[expression.key]!.type.castToText
    : undefined
}
