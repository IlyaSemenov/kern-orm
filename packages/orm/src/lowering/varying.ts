// Varying fields of unions: those whose value depends on the query that gives the row, which only the records have.
// Each query of the union selects them as text or JSON, and the position of the query tells how to decode them.

import type {
  ExpressionNode,
  ProjectionNode,
  SelectNode,
  SourceNode,
  TableSourceNode,
} from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { QueryNode, SelectedNode, SqlSelectedNode, VaryingSelectionNode } from "../query/node"
import { isVaryingSelection } from "../query/node"
import { isQueryRows } from "../query/query-source"
import type { ResultField, ResultVariant } from "../result/result"

import { packField } from "./nested"
import { createProjectionKey } from "./order"
import { createRecordTemplate } from "./projection"

/** Key of the position of the query among the columns of a union, whose fields have no key that starts with `$`. */
const positionKey = "$query"

const noVaryingFields: readonly VaryingSelectionNode[] = /* @__PURE__ */ Object.freeze([])

/** Returns the varying fields that `node` selects, which only a query over a union has. */
export function findVaryingFields({
  from,
  projections,
}: QueryNode): readonly VaryingSelectionNode[] {
  return isQueryRows(from.table) && projections.some(isVaryingSelection)
    ? projections.filter(isVaryingSelection)
    : noVaryingFields
}

/** Returns `selected`, the fields that a statement over `union` selects, with the position of the query that gives the row as the last one. */
export function addPosition(
  selected: readonly SqlSelectedNode[],
  union: TableSourceNode,
): readonly SqlSelectedNode[] {
  const fields = selected.slice()
  fields.push(
    Object.freeze({
      key: createProjectionKey(selected, positionKey),
      expression: createNode({ kind: "column", source: union, key: positionKey }),
      format: "text",
    }),
  )
  return fields
}

/**
 * Returns `columns`, the projections of the columns of a union in its query at `position`, with those of the varying `fields` and of the position after them.
 *
 * `rows` is the source of the rows of the query, and `query` its statement, which lacks a field that the query lacks or has as a fixed one.
 */
export function addQueryFields(
  columns: readonly ProjectionNode[],
  fields: readonly VaryingSelectionNode[],
  position: number,
  rows: SourceNode,
  query: SelectNode,
): ProjectionNode[] {
  const projections = columns.slice()
  for (const { key, format } of fields) {
    // A field that no query selects in SQL needs only the position.
    if (format !== undefined) {
      projections.push(
        Object.freeze({ key, expression: selectQueryField(key, format, rows, query), format }),
      )
    }
  }
  projections.push(
    Object.freeze({
      key: positionKey,
      expression: createConstant(`'${position}'::text`),
      format: "text",
    }),
  )
  return projections
}

/** Creates the expression of the varying field `key` in `format` over `rows`, the source of the rows of `query`. */
function selectQueryField(
  key: string,
  format: "json" | "text",
  rows: SourceNode,
  query: SelectNode,
): ExpressionNode {
  const projection = query.projections.find(field => field.key === key)
  if (projection?.type !== undefined) {
    return packField(rows, projection, query)
  }
  if (projection === undefined) {
    // PostgreSQL would take an untyped `NULL` for text, which does not match JSON.
    return createConstant(`NULL::${format}`)
  }
  const value = createNode({ kind: "column", source: rows, key })
  return format === "json"
    ? value
    : createNode({ kind: "raw", fragments: ["", "::text"], values: [value], scalar: true })
}

function createConstant(text: string): ExpressionNode {
  return createNode({ kind: "raw", fragments: [text], values: [], scalar: true })
}

/**
 * Creates the variants of the rows of a statement over a union, by the text of the position of its query.
 *
 * `selected` are the selected fields, of which no record has the last `extra` ones, `projections` are those of the statement, and `statements` are those of `queries`, the queries of the union.
 */
export function createVariants(
  selected: readonly SelectedNode[],
  extra: number,
  projections: readonly ProjectionNode[],
  queries: readonly QueryNode[],
  statements: readonly SelectNode[],
): ReadonlyMap<unknown, ResultVariant> {
  const variants = new Map<unknown, ResultVariant>()
  // The last projection is the position, and the `extra` ones before it are read apart from the record.
  const width = projections.length - extra - 1
  for (let position = 0; position < queries.length; position++) {
    const fields: (ResultField | undefined)[] = []
    for (let index = 0; index < width; index++) {
      const projection = projections[index]!
      fields.push(
        projection.format === undefined
          ? projection
          : findQueryField(projection.key, projection.format, statements[position]!),
      )
    }
    variants.set(
      String(position),
      Object.freeze({
        fields,
        recordTemplate: createRecordTemplate(
          selectVariantFields(selected, extra, queries[position]!),
        ),
      }),
    )
  }
  return variants
}

/** Returns the field that decodes the varying field `key`, which a union selects in `format`, in the records of `query`, or `undefined` when its statement does not select the field. */
function findQueryField(
  key: string,
  format: "json" | "text",
  query: SelectNode,
): ResultField | undefined {
  const field = query.projections.find(projection => projection.key === key)
  return field?.nested !== undefined && format === "text"
    ? Object.freeze({ key, nested: field.nested, asText: true })
    : (field as ResultField | undefined)
}

/** Returns the selected fields of the records that `query` of a union gives: those of `selected` without the last `extra` ones, with the field of the query in place of each varying one that it has. */
function selectVariantFields(
  selected: readonly SelectedNode[],
  extra: number,
  query: QueryNode,
): readonly SelectedNode[] {
  const fields: SelectedNode[] = []
  for (let index = 0; index < selected.length - extra; index++) {
    const field = selected[index]!
    const given = isVaryingSelection(field)
      ? query.projections.find(other => other.key === field.key)
      : field
    if (given !== undefined) {
      fields.push(given)
    }
  }
  return fields
}
