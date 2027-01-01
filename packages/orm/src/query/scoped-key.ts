// Scoped keys, which are unique only within the default scope of the table, among the records that are not deleted, such as of an index `WHERE deleted_at IS NULL`; they identify one record only in a query with that scope.
// Only the runtime checks the scope: contributing/decisions/schemas/predicates-of-unique-keys.md

import type { ExpressionNode } from "../ast/nodes"
import type { AnyRowSource, KeyColumns } from "../table/table"
import { findKey, isScopedKey } from "../table/table"
import { formatKey } from "../table/unique-key"

import type { QueryNode } from "./node"

/** Returns the key of the columns of `values` of `findBy` on the query of `node` when it holds only among the records that are not deleted, or `undefined` for another key; it rejects such a key on a query that reads the deleted records. */
export function findScopedKey(
  node: QueryNode,
  values: Readonly<Record<string, unknown>>,
): KeyColumns | undefined {
  const { table } = node.from
  // Most tables have no predicates, so that the key is not looked up again.
  if (table.keys.predicates === undefined) {
    return undefined
  }
  const key = findKey(table, Object.keys(values))!
  if (!isScopedKey(table, key)) {
    return undefined
  }
  requireScope(table, key, node.filters.scope, "findBy", "; use where instead")
  return key
}

/** Rejects key `target` of `onConflict` that holds only among the records that are not deleted for an insert into `table` with the default scope `scope` removed: a deleted record never conflicts on it, so `includeDeleted` would have no effect. */
export function checkConflictScope(
  table: AnyRowSource,
  target: readonly string[],
  scope: ExpressionNode | undefined,
): void {
  if (isScopedKey(table, target)) {
    requireScope(table, target, scope, "onConflict", "")
  }
}

/** Rejects `method`, which removes the default scope of the table, on the query of `node` when it finds one record by a key that holds only within the scope. */
export function rejectScopedKey({ from, relation, scopedKey }: QueryNode, method: string): void {
  if (scopedKey !== undefined) {
    // A filter of a relation `one` does not make it find more records.
    const advice =
      relation?.scopedKey === undefined
        ? "use where instead of findBy"
        : "query the table by where, or declare a relation many"
    throw new Error(
      `${method} does not apply to a query of one record by key ${formatKey(scopedKey)} of table "${from.table.name}", which is unique only among the records that are not deleted; ${advice}`,
    )
  }
}

/** Rejects `method` by `key` of `table` without `scope`, the default scope of the table, with `advice` at the end of the error. */
function requireScope(
  table: AnyRowSource,
  key: readonly string[],
  scope: ExpressionNode | undefined,
  method: string,
  advice: string,
): void {
  if (scope === undefined) {
    throw new Error(
      `${method} cannot use key ${formatKey(key)} of table "${table.name}" after includeDeleted or onlyDeleted, since the key is unique only among the records that are not deleted${advice}`,
    )
  }
}
