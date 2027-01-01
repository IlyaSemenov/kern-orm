import type { TableSourceNode } from "../ast/nodes"
import type { RelatedContext, SchemaContext, UsedRelation } from "../schema/relation"
import type { AnyRowSource, ColumnShape, ReadableColumns } from "../table/table"
import type { ColumnTypesOf } from "../type/type"

import { createColumnRef, createComputedRef } from "./computed"
import { createAllColumnsError, isQueryRows, isUnionRows } from "./query-source"
import type { GuaranteesRow, RelationRows } from "./rows"
import type { AnySelectQuery, SelectQuery } from "./select"
import type { InitialQueryState } from "./state"

/** References to columns `Columns` by their keys: an expression of each column, with the operators of its type. */
export type ColumnShapeRefs<Columns extends ColumnShape> = {
  readonly [K in keyof Columns]: ColumnTypesOf<Columns[K]["type"]>["expression"]
}

/** References to the columns and the computed columns of the query source, passed to query callbacks. */
export type ColumnRefs<T extends AnyRowSource> = ColumnShapeRefs<ReadableColumns<T>>

// Without relations for a context of any table, `DbQuery` of a `Db` keeps accepting queries of every schema context.
// `$through` and `$joined` come from the context itself, since a condition on the context here would cost every callback more.
// The intersection is outside the condition of `TableRelationRefs`, since one in its branch makes the first query of a program cost about 25% more; see `contributing/decisions/schemas/many-to-many-relations.md`.
/**
 * Queries of the records of the relations of the table of schema context `C`, by relation name, which the callbacks of queries receive beside the columns.
 *
 * A relation name is never a column key of its table.
 * A context whose table key is not known, such as one of a query of any schema, has no relations.
 * The queries of a relation through a table also have the columns of the table, as `ThroughRefs`, and those with joined sources have the columns of the sources, as `JoinedRefs`.
 */
export type RelationRefs<C extends SchemaContext> = TableRelationRefs<C> & C["refs"]

/** Queries of the relations of the table of schema context `C`, or `unknown` without relations. */
export type TableRelationRefs<C extends SchemaContext> = string extends C["key"]
  ? unknown
  : C["key"] extends keyof C["relations"]
    ? RelationQueries<C["relations"], C["key"]>
    : unknown

// A class rather than an interface: TypeScript leaves the accessors of a class out of a spread, as a spread leaves out the property at runtime, so that a spread of the references selects no field of it; see `contributing/decisions/schemas/many-to-many-relations.md`.
/** References that the callbacks of a query of a relation through table `T` receive beside those of the target. */
export declare class ThroughRefs<T extends AnyRowSource> {
  /** Columns of the row of the table that relates the record, such as when a user joined a group. */
  get $through(): ColumnRefs<T>
}

type RelationQueries<R extends SchemaContext["relations"], K extends keyof R & string> = {
  readonly [N in keyof R[K]]: RelatedQuery<R, K, N & string>
}

/** Unbound query of the records of relation `N` of the table under key `K` of a schema of relations `R`, in the schema context of its target and the rows mode of the relation, whose row a required relation to a table without soft delete guarantees. */
type RelatedQuery<
  R extends SchemaContext["relations"],
  K extends keyof R & string,
  N extends keyof R[K] & string,
> = SelectQuery<
  InitialQueryState<
    R[K][N]["target"],
    RelatedContext<R, R[K][N]["targetKey"], R[K][N]["through"]>,
    UsedRelation<K, N, R[K][N]>,
    RelationRows<R[K][N]["kind"], GuaranteesRow<R[K][N]>>,
    GuaranteesRow<R[K][N]>
  >
>

/** Runtime context of the queries of a table in the schema they start from. */
export interface QueryContext {
  /** Getters of the queries of the relations of the table, which the references of the callbacks of queries have as their own properties and which read the key columns from them. */
  readonly relations: PropertyDescriptorMap
  /** Starts the query of the records of relation `name` of the row of `source`, as the getter of the relation does, or returns `undefined` when the table has no such relation. */
  startRelated(source: TableSourceNode, name: string): AnySelectQuery | undefined
  /** Table that relates the records of a query of a relation through it, whose columns the callbacks receive as `$through`, or `undefined` for any other query. */
  readonly through: TableSourceNode | undefined
  /** Sources of `join` and `leftJoin` by their names, an object without a prototype, whose columns the callbacks receive as `$joined`, or `undefined` for a query without them. */
  readonly joined: Readonly<Record<string, TableSourceNode>> | undefined
}

/** Context of a query whose table has no relations, such as one of `from(table)`. */
export const noContext: QueryContext = /* @__PURE__ */ Object.freeze({
  relations: /* @__PURE__ */ Object.freeze({}),
  startRelated: () => undefined,
  through: undefined,
  joined: undefined,
})

// The computed columns and the relations are own enumerable properties like the columns, so that the references and a spread of them hold every field their type has.
/** Creates the references of the callbacks of queries over `source`: expressions of its columns, each with the type of its column, those of its computed columns, the relations of `context`, the columns of the table that `context` goes through as `$through`, and those of its joined sources as `$joined`. */
export function createSelectionRefs(source: TableSourceNode, context: QueryContext): object {
  const { through, joined } = context
  const refs: Record<string, unknown> =
    through === undefined && joined === undefined
      ? {}
      : Object.create(createSourceGetters(through, joined))
  const { table } = source
  const { columns, computed } = table
  const unreadable = isQueryRows(table) ? table.unreadable : undefined
  if (isUnionRows(table)) {
    // No column has a key that starts with `$`.
    Object.defineProperty(refs, "$all", allColumnsGuard)
  }
  for (const key of Object.keys(columns)) {
    // Its getter throws only when a callback reads it.
    if (unreadable !== undefined && Object.hasOwn(unreadable, key)) {
      Object.defineProperty(refs, key, unreadable[key]!)
    } else {
      refs[key] = createColumnRef(source, key, columns[key]!.type)
    }
  }
  if (computed !== undefined) {
    for (const key of Object.keys(computed)) {
      // A getter, so that a callback calls the functions of only the computed columns that it reads.
      Object.defineProperty(refs, key, {
        enumerable: true,
        get: () => createComputedRef(source, key),
      })
    }
  }
  return Object.defineProperties(refs, context.relations)
}

/** Property of the references of a union that rejects reading all of them, such as a spread, or returning them from `select`. */
const allColumnsGuard: PropertyDescriptor = {
  enumerable: true,
  get(): never {
    throw createAllColumnsError()
  },
}

// `$through` and `$joined` are getters of the prototype that are not enumerable, as the accessors of a class such as `ThroughRefs` are: they are not fields, so neither a spread nor `for...in` gives them, and most callbacks do not read them.
/** Creates the prototype of the references of a query with the columns of `through` as `$through`, and those of `joined` by the names of the sources as `$joined`, each without `undefined`. */
function createSourceGetters(
  through: TableSourceNode | undefined,
  joined: QueryContext["joined"],
): object {
  const getters: PropertyDescriptorMap = {}
  if (through !== undefined) {
    getters["$through"] = { get: () => createSelectionRefs(through, noContext) }
  }
  if (joined !== undefined) {
    // Created on the first read and kept, since a callback reads it once for each column of a source.
    let refs: Record<string, object> | undefined
    getters["$joined"] = {
      get: () => {
        if (refs === undefined) {
          refs = Object.create(null) as Record<string, object>
          for (const name in joined) {
            refs[name] = createSelectionRefs(joined[name]!, noContext)
          }
        }
        return refs
      },
    }
  }
  return Object.create(Object.prototype, getters) as object
}
