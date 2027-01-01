// Relation names of a query and the types of the related queries, for code that takes queries of any table, such as an extension.

import type { SchemaContext } from "../schema/relation"

import type { TableRelationRefs } from "./column-refs"
import type { AnySelectQuery } from "./select"
import { checkSelectQuery } from "./select"
import type { StateOf } from "./state"

// A conditional type itself rather than an alias of `ContextRelationName`, so that the declarations of consumers name it instead of writing out how it reads the state.
// Distributive, so that a union of queries gives the names of each of them.
/**
 * Name of a relation of the table of query `Q`, for functions that take such names with a query, or `never` for a table without relations.
 *
 * It is `string` for a query whose type does not specify its relations, such as `AnySelectQuery`.
 */
export type RelationNameOf<Q extends AnySelectQuery> = Q extends unknown
  ? ContextRelationName<StateOf<Q>["schema"]>
  : never

// A conditional type itself and distributive, as `RelationNameOf` is.
/**
 * Query of relation `Name` that the callback of `select` of query `Q` receives, for functions that take a callback changing the related query.
 *
 * It is `AnySelectQuery` for a query whose type does not specify its relations, such as `AnySelectQuery`.
 */
export type RelatedQueryOf<
  Q extends AnySelectQuery,
  Name extends RelationNameOf<Q>,
> = Q extends unknown
  ? string extends RelationNameOf<Q>
    ? AnySelectQuery
    : Name extends keyof TableRelationRefs<StateOf<Q>["schema"]>
      ? TableRelationRefs<StateOf<Q>["schema"]>[Name]
      : never
  : never

/** Name of a relation of the table of schema context `C`. */
type ContextRelationName<C extends SchemaContext> = [keyof C["relations"]] extends [never]
  ? never
  : C["key"] extends keyof C["relations"]
    ? keyof C["relations"][C["key"]] & string
    : // The key of the table is not known, since the context of a table without relations has none of the schema either.
      string

// Strings rather than `RelationNameOf`, since the type of the query may lack some of the relations; see contributing/decisions/queries/names-of-relations.md.
/**
 * Returns the names of the relations of the table of `query` that its schema defines, such as `["fields", "submissions"]` for `db.form`, or an empty array for a table without relations.
 *
 * These are the relations that the callback of `select` receives beside the columns of the table, whose keys are those of `query.table.columns`, and its computed columns.
 * The names do not depend on the clauses of the query, such as its selected fields and joined tables.
 * A query of `from` has no relations.
 *
 * The names are strings, since the schema of the query may define relations that are missing from its type.
 * Use `RelationNameOf` for the names that a caller gives.
 */
export function relationNamesOf(query: AnySelectQuery): string[] {
  checkSelectQuery(query, "relationNamesOf")
  return Object.keys(query.context.relations)
}
