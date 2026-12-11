import type { TableSourceNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import { toExpression } from "../expression/expression"
import type { SchemaContext, TableContext, UsedRelation } from "../schema/relation"
import type { AnyRowSource, ColumnShape } from "../table/table"

import type { RelationRows } from "./rows"
import type { AnySelectQuery, SelectQuery } from "./select"
import type { EmptyRecord, InitialQueryState } from "./state"

/** References to columns `Columns` by their keys: an expression of each column, with the operators of its type. */
export type ColumnShapeRefs<Columns extends ColumnShape> = {
  readonly [K in keyof Columns]: Columns[K]["type"]["types"]["expression"]
}

/** References to the columns of the query source, passed to query callbacks. */
export type ColumnRefs<T extends AnyRowSource> = ColumnShapeRefs<T["columns"]>

// Without relations for a context of any table, `DbQuery` of a `Db` keeps accepting queries of every schema context.
/**
 * Queries of the records of the relations of the table of schema context `C`, by relation name, which the callbacks of queries receive beside the columns.
 *
 * A relation name is never a column key of its table.
 * A context whose table key is not known, such as one of a query of any schema, has no relations.
 */
export type RelationRefs<C extends SchemaContext> = string extends C["key"]
  ? EmptyRecord
  : C["key"] extends keyof C["relations"]
    ? RelationQueries<C["relations"], C["key"]>
    : EmptyRecord

type RelationQueries<R extends SchemaContext["relations"], K extends keyof R & string> = {
  readonly [N in keyof R[K]]: RelatedQuery<R, K, N & string>
}

/** Unbound query of the records of relation `N` of the table under key `K` of a schema of relations `R`, in the schema context of its target and the rows mode of the relation, whose row a required relation guarantees. */
type RelatedQuery<
  R extends SchemaContext["relations"],
  K extends keyof R & string,
  N extends keyof R[K] & string,
> = SelectQuery<
  InitialQueryState<
    R[K][N]["target"],
    TableContext<R, R[K][N]["targetKey"]>,
    UsedRelation<K, N, R[K][N]>,
    RelationRows<R[K][N]["kind"], R[K][N]["required"]>,
    R[K][N]["required"]
  >
>

/** Runtime context of the queries of a table in the schema they start from. */
export interface QueryContext {
  /** Getters of the queries of the relations of the table, which the references of the callbacks of queries have as their own properties and which read the key columns from them. */
  readonly relations: PropertyDescriptorMap
  /** Starts the query of the records of relation `name` of the row of `source`, as the getter of the relation does, or returns `undefined` when the table has no such relation. */
  startRelated(source: TableSourceNode, name: string): AnySelectQuery | undefined
}

/** Context of a query whose table has no relations, such as one of `from(table)`. */
export const noContext: QueryContext = /* @__PURE__ */ Object.freeze({
  relations: /* @__PURE__ */ Object.freeze({}),
  startRelated: () => undefined,
})

// The relations are own enumerable properties like the columns, so that the references and a spread of them hold every field their type has.
/** Creates the references of the callbacks of queries over `source`: expressions of its columns, each with the type of its column, and the relations of `context`. */
export function createSelectionRefs(source: TableSourceNode, context: QueryContext): object {
  const refs: Record<string, unknown> = {}
  const { columns } = source.table
  for (const key of Object.keys(columns)) {
    refs[key] = toExpression(createNode({ kind: "column", source, key }), columns[key]!.type)
  }
  return Object.defineProperties(refs, context.relations)
}
