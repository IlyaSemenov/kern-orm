// Default scope of a table: the condition that a query applies to each occurrence of the table by default, as the `scope` filter, such as that a record is not deleted.

import type { ExpressionNode, NullTestNode, QueryFilters, TableSourceNode } from "../ast/nodes"
import { createNode, createNullTestNode, noFilters } from "../ast/nodes"

/** Returns the default scope of `source`, an occurrence of a table, or `undefined` for a table without one. */
export function createTableScope(source: TableSourceNode): ExpressionNode | undefined {
  return source.table.softDelete === undefined
    ? undefined
    : createDeletedTest(source, source.table.softDelete, "IS NULL")
}

/** Creates the filters of a query of `source` that starts with `relation`, the correlation with its parent, if any: with the default scope of its table, if the table has one. */
export function createStartFilters(
  source: TableSourceNode,
  relation: ExpressionNode | undefined,
): QueryFilters {
  const scope = createTableScope(source)
  if (relation === undefined) {
    return scope === undefined ? noFilters : Object.freeze({ scope })
  }
  return Object.freeze(scope === undefined ? { relation } : { relation, scope })
}

/** Returns `filters` of a query of `source` with the default scope of its table, whether or not they have it. */
export function addTableScope(filters: QueryFilters, source: TableSourceNode): QueryFilters {
  if (filters.scope !== undefined) {
    return filters
  }
  const scope = createTableScope(source)
  return scope === undefined ? filters : Object.freeze({ ...filters, scope })
}

/** Returns `filters` without the default scope of the table. */
export function removeTableScope(filters: QueryFilters): QueryFilters {
  if (filters.scope === undefined) {
    return filters
  }
  const { scope: _, ...others } = filters
  return Object.freeze(others)
}

/** Creates the test of `source` by `softDelete`, its column that holds when a record was deleted: `IS NULL` for the records that are not deleted, and `IS NOT NULL` for the deleted ones. */
export function createDeletedTest(
  source: TableSourceNode,
  softDelete: string,
  operator: NullTestNode["operator"],
): ExpressionNode {
  return createNullTestNode(createNode({ kind: "column", source, key: softDelete }), operator)
}
