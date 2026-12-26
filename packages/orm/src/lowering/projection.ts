// Lowering of the fields of a query or of RETURNING to projections, which selects the value of each nested query in place of its field.

import type { ExpressionNode, ProjectionNode, ScalarProjection, SelectNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import { isSelectedAsValue } from "../query/aggregate"
import { isExistsQuery } from "../query/exists"
import type { QueryNode, SelectedNode, SqlSelectedNode, VaryingSelectionNode } from "../query/node"
import {
  isFixedSelection,
  isNestedSelection,
  isSelectedInSql,
  isVaryingSelection,
} from "../query/node"
import type { RecordTemplateField } from "../result/result"

import type { LoweringContext } from "./context"
import { checkDb } from "./context"
import { isFieldValue, lowerExpression } from "./expression"
import { projectRows } from "./nested"

/**
 * Lowers the fields of a query to projections, packing the rows of each nested query into the value of its field, or selecting the value of an aggregate query or `EXISTS` of a query of `exists`, and replacing the queries in the expressions of the other fields; checks them as `lowerQuery` does.
 *
 * Without queries and varying fields, it returns `selected` itself.
 */
export function lowerProjections(
  selected: readonly SqlSelectedNode[],
  context: LoweringContext,
): readonly ProjectionNode[] {
  let lowered: ProjectionNode[] | undefined
  for (let index = 0; index < selected.length; index++) {
    const field = selected[index]!
    let projection: ProjectionNode
    if (isNestedSelection(field)) {
      checkDb(field.db, context, `Selected field "${field.key}"`)
      projection = projectQuery(field.key, field.query, context)
    } else if (isVaryingSelection(field)) {
      projection = projectVaryingField(field)
    } else {
      const expression = lowerExpression(field.expression, context)
      // Only lowering adds projections of nested rows, so the field is scalar.
      projection =
        expression === field.expression
          ? field
          : Object.freeze({ key: field.key, expression, type: (field as ScalarProjection).type })
    }
    if (lowered !== undefined) {
      lowered.push(projection)
    } else if (projection !== field) {
      lowered = selected.slice(0, index) as ProjectionNode[]
      lowered.push(projection)
    }
  }
  return lowered ?? (selected as readonly ProjectionNode[])
}

/**
 * Returns `projections`, the lowered projections of `selected`, the fields of `node`, in which the projection of each field that a sort key or a key of a group or of `distinctOn` names has a node that no projection before it has, by which `findValueProjection` tells it.
 *
 * Two fields of one expression, such as of `random()`, have the same node, so the second one gets a copy when a key names it.
 */
export function separateNamedFields(
  projections: readonly ProjectionNode[],
  selected: readonly SqlSelectedNode[],
  { orderBy, groupBy, distinctOn }: Pick<QueryNode, "orderBy" | "groupBy" | "distinctOn">,
): readonly ProjectionNode[] {
  let separated = projections
  for (const { expression } of orderBy) {
    separated = separateNamedField(separated, selected, expression)
  }
  for (const key of groupBy) {
    separated = separateNamedField(separated, selected, key)
  }
  for (const key of distinctOn) {
    separated = separateNamedField(separated, selected, key)
  }
  return separated
}

/** Returns `projections` as `separateNamedFields` does, for one `key`. */
function separateNamedField(
  projections: readonly ProjectionNode[],
  selected: readonly SqlSelectedNode[],
  key: ExpressionNode,
): readonly ProjectionNode[] {
  if (key.kind !== "selectedField") {
    return projections
  }
  const position = selected.findIndex(field => isFieldValue(field, key))
  if (position === -1) {
    return projections
  }
  const projection = projections[position]!
  const { expression } = projection
  if (projections.findIndex(other => other.expression === expression) === position) {
    return projections
  }
  const separated = projections.slice()
  separated[position] = Object.freeze({
    ...projection,
    expression: createNode({ ...expression }),
  })
  return separated
}

/** Creates the projection of the value of `node`, a nested query, under `key`: `EXISTS` of a query of `exists`, the value of an aggregate query, or the packed rows of another query or of one whose result code converts. */
function projectQuery(key: string, node: QueryNode, context: LoweringContext): ProjectionNode {
  if (!isSelectedAsValue(node)) {
    return projectRows(key, context.lowerSelect(node, false))
  }
  return isExistsQuery(node)
    ? projectExists(key, node, context)
    : projectAggregateValue(key, context.lowerSelect(node, false))
}

/** Creates the projection of `EXISTS` of the rows of `node`, a query of `exists`, under `key`, decoded by the type of the projection of `exists`. */
export function projectExists(
  key: string,
  node: QueryNode,
  context: LoweringContext,
): ProjectionNode {
  return Object.freeze({
    key,
    expression: context.lowerExists(node),
    type: (node.projections[0] as ScalarProjection).type,
  })
}

// An aggregate query always returns one row of one value, so its value needs no packing.
/** Creates the projection of the value of `query`, the statement of an aggregate query, under `key`, selected as a scalar subquery and decoded by the type of the aggregate. */
function projectAggregateValue(key: string, query: SelectNode): ProjectionNode {
  return Object.freeze({
    key,
    expression: createNode({ kind: "subquery", query }),
    type: (query.projections[0] as ScalarProjection).type,
  })
}

/** Creates the projection of `field`, a varying field that a statement selects from the rows of its union. */
function projectVaryingField({ key, union, format }: VaryingSelectionNode): ProjectionNode {
  return Object.freeze({
    key,
    expression: createNode({ kind: "column", source: union, key }),
    format: format!,
  })
}

/** Returns the fields of `selected` that a statement selects, as `isSelectedInSql` tells, or `selected` itself when it selects all of them. */
export function getSqlFields(selected: readonly SelectedNode[]): readonly SqlSelectedNode[] {
  return (
    selected.every(isSelectedInSql) ? selected : selected.filter(isSelectedInSql)
  ) as readonly SqlSelectedNode[]
}

/**
 * Creates a template in selection order with each field's key and its fixed value or `undefined`, excluding the last `extra` projections.
 * Returns `undefined` when no field is fixed.
 */
export function createRecordTemplate(
  selected: readonly SelectedNode[],
  extra = 0,
): readonly RecordTemplateField[] | undefined {
  if (!selected.some(isFixedSelection)) {
    return undefined
  }
  const template: RecordTemplateField[] = []
  // Trailing projections of a result conversion have no keys on the record.
  for (let index = 0; index < selected.length - extra; index++) {
    const field = selected[index]!
    template.push(
      Object.freeze({
        key: field.key,
        value: isFixedSelection(field) ? field.fixed : undefined,
      }),
    )
  }
  return template
}
