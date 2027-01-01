// Functions that add the deleted records of a table with soft delete to a query, or choose only them.

import { addUserCondition } from "../filters"
import { rejectScopedKey } from "../scoped-key"
import type { AnySelectQuery, QueryOf, SelectQuery } from "../select"
import { checkSelectQuery, derive } from "../select"
import type { FilteredState, UnguaranteedQueryState } from "../select-method-state"
import { createDeletedTest, removeTableScope } from "../table-scope"

// Its member is not generic, so that a function that is generic over the table can apply `includeDeleted` and `onlyDeleted`.
/** Query of a table whose type tells that it has soft delete. */
export interface SoftDeleteQuery {
  readonly table: { readonly softDelete: string }
}

// A query whose row no relation guarantees keeps its state, as after `where`, so that a union of such queries can be filtered.
// A query of `find` or `findBy` loses its key, so that types reject `upsert` after the filter.
// The query of the callback of a helper changes its state as after a filter, so that types reject the helper on a mutation.
/** Query `Q` of a table with soft delete after the filter of `onlyDeleted`. */
export type OnlyDeleted<Q extends AnySelectQuery & SoftDeleteQuery> =
  Q extends QueryOf<UnguaranteedQueryState & { readonly foundKey?: never }>
    ? Q
    : Q extends SelectQuery<infer S, infer Binding>
      ? SelectQuery<FilteredState<S>, Binding>
      : never

// Standalone functions let a bundler drop them from an application without soft delete: contributing/decisions/mutations/soft-delete.md
/**
 * Adds the deleted records of a table with soft delete to those that `query` reads or changes, including the existing record that an insert or an upsert after it conflicts with.
 *
 * Call it as `query.use(includeDeleted)`.
 * It applies to the records of `query` only, not to those of its relations and nested queries.
 * It does not remove the filter of `onlyDeleted`, and keeps the key of `find`, so that `upsert` applies after it.
 * It does not apply to a query of `findBy` or of a relation `one` by a key that is unique only among the records that are not deleted.
 */
export function includeDeleted<Q extends AnySelectQuery>(query: Q & SoftDeleteQuery): Q {
  requireSoftDelete(query, "includeDeleted")
  const { filters, foundKey } = query.node
  if (filters.scope === undefined) {
    return query
  }
  rejectScopedKey(query.node, "includeDeleted")
  return derive(query, { filters: removeTableScope(filters), foundKey }) as Q
}

/**
 * Restricts `query` of a table with soft delete to the deleted records, such as to list, restore, or delete them for good with `delete({ hard: true })`.
 *
 * Call it as `query.use(onlyDeleted)`.
 * It applies to the records of `query` only, not to those of its relations and nested queries.
 * Like `where`, it counts as a filter for `update` and `delete`, and `upsert` does not apply after it.
 * It does not apply to a query of `findBy` or of a relation `one` by a key that is unique only among the records that are not deleted.
 */
export function onlyDeleted<Q extends AnySelectQuery & SoftDeleteQuery>(query: Q): OnlyDeleted<Q>
export function onlyDeleted(query: AnySelectQuery): unknown {
  const softDelete = requireSoftDelete(query, "onlyDeleted")
  rejectScopedKey(query.node, "onlyDeleted")
  const { filters, from } = query.node
  // A relation to a table with soft delete guarantees no row, so the filter leaves the rows mode as it is.
  return derive(query, {
    filters: addUserCondition(
      removeTableScope(filters),
      createDeletedTest(from, softDelete, "IS NOT NULL"),
    ),
  })
}

/** Returns the column that marks the deleted records of the table of `query`, or throws for a table without soft delete, naming the function `name`. */
function requireSoftDelete(query: AnySelectQuery, name: string): string {
  checkSelectQuery(query, name)
  const { softDelete } = query.table
  if (softDelete === undefined) {
    throw new Error(
      `${name} requires a table with the softDelete option, which ${query.table.kind} "${query.table.name}" does not have`,
    )
  }
  return softDelete
}
