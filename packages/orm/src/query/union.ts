// Unions of queries, which `unionAll` makes: the columns that their queries share, in types and at runtime.

import type { IsIndexKey } from "kern-db/builder"

import type { AnyDb } from "../execution/db"
import type { NoRelations } from "../schema/relation"
import type { AnyColumn, Column } from "../table/column"
import type { AnyRowSource } from "../table/table"
import type { AnyType } from "../type/type"
import type { IsUnion, KeysOfEach } from "../utils/type-helpers"

import { hasCheckedSumOfAverages } from "./aggregate"
import type { QueryBinding } from "./binding"
import { noContext } from "./column-refs"
import type { QueryNode, SelectedNode } from "./node"
import { projectValue } from "./projections"
import type {
  FieldColumnType,
  HasNoFields,
  QueryRows,
  ReadTable,
  SourceFieldTypes,
} from "./query-source"
import { createQueryColumns, createQueryRows } from "./query-source"
import type { AnySelectQuery, BindingOf, SelectQuery } from "./select"
import { bindQuery, checkSelectQuery, derive, startQuery } from "./select"
import type { ColumnFieldTypes, SelectedFieldTypes } from "./selection"
import type {
  EmptyRecord,
  InitialQueryState,
  QueryStateOf,
  QueryValueType,
  SelectQueryState,
  StateOf,
} from "./state"

/** Error of `unionAll` in types: a query does not return records of selected fields. */
export interface NotRecordsInUnion {
  readonly 'unionAll takes queries of records with selected fields, such as select("*"), without map': never
}

/** Error of `unionAll` in types: only some of the queries are bound to a `Db`. */
export interface NotOneBinding {
  readonly "unionAll takes queries of one Db, or only unbound queries": never
}

/** Error of `unionAll` in types: the fields `Keys` are not columns of one type in every query. */
export interface NotUnionFields<Keys> {
  readonly "unionAll takes queries of the same fields, each a column or an expression of one type in all of them, not nested rows, fixed or optional fields, or keys that are not literal or start with $": Keys
}

/** Check of the queries of `unionAll`, which have the states `S` and the bindings `Binding`: `unknown` when they have one binding and return records of the same fields, each of which can be a column, and an error otherwise. */
export type UnionCheck<S extends SelectQueryState, Binding extends QueryBinding> = [
  S["value"],
] extends [false]
  ? true extends HasNoFields<S["fieldTypes"]>
    ? NotRecordsInUnion
    : IsUnion<Binding> extends true
      ? NotOneBinding
      : [DifferentKeys<S, S>] extends [never]
        ? unknown
        : NotUnionFields<DifferentKeys<S, S>>
  : NotRecordsInUnion

/** Keys of the fields of `S` that are not columns of the union of `All`, the states of all the queries. */
type DifferentKeys<S extends SelectQueryState, All extends SelectQueryState> = S extends unknown
  ? {
      [K in KeysOfEach<S["result"]>]: IsUnionColumn<All, K> extends true ? never : K
    }[KeysOfEach<S["result"]>]
  : never

/** Tells whether `K` is a literal key under which each state of `S` has a value of one type. */
type IsUnionColumn<S extends SelectQueryState, K> = K extends string
  ? K extends `$${string}`
    ? false
    : true extends IsIndexKey<K> | IsUnion<UnionFieldType<S, K>>
      ? false
      : UnionFieldType<S, K> extends NotAField
        ? false
        : true
  : false

/** `UnionFieldType` of a query that has no value of a column under the key. */
interface NotAField {
  readonly field: false
}

// Without `NULL`, so that a field that only one of the queries can have as `NULL` has one type.
/** Description of the field `K` in each state of `S`: one type when its values, inputs, operators, and conversions are equal. */
type UnionFieldType<S extends SelectQueryState, K> = S extends unknown
  ? K extends keyof S["result"] & keyof SourceFieldTypes<S>
    ? {} extends Pick<S["result"], K>
      ? NotAField
      : UnionValueType<S["result"][K], SourceFieldTypes<S>[K]>
    : NotAField
  : never

/** Description of a value of type `D` that decodes to `V`, for each member of `D`, so that the types of a conditional expression stay apart. */
type UnionValueType<V, D> = D extends QueryValueType
  ? {
      readonly output: NonNullable<V>
      readonly input: NonNullable<D["input"]>
      readonly operators: D["operators"]
      readonly mapping: D extends { readonly mapping: infer M } ? M : undefined
    }
  : NotAField

/** Columns of a union of the states `S`: a field that is nullable in one of them is a nullable column. */
export type UnionColumns<S extends SelectQueryState> = {
  -readonly [K in keyof S["result"] & string]: Column<
    FieldColumnType<S["result"][K], FieldTypeUnder<SourceFieldTypes<S>, K>>,
    undefined,
    false
  >
}

/** Type of the field `K` in each member of `F`. */
type FieldTypeUnder<F, K> = F extends unknown
  ? K extends keyof F
    ? Extract<F[K], QueryValueType>
    : never
  : never

/** State of the query that `unionAll` returns for queries of the states `S`, which has selected all their fields. */
export interface UnionState<S extends SelectQueryState> extends QueryStateOf<
  QueryRows<UnionColumns<S>, ReadTable<S["table"]>>,
  NoRelations
> {
  readonly result: { [K in keyof S["result"]]: S["result"][K] }
  readonly valueType: never
  readonly fieldTypes: SelectedFieldTypes<
    EmptyRecord,
    ColumnFieldTypes<QueryRows<UnionColumns<S>>, keyof UnionColumns<S>>
  >
  readonly rows: "many"
  readonly value: false
  readonly uses: S["uses"]
  readonly guaranteed: false
  readonly aggregate: false
}

// Why a function, and why it selects the fields: contributing/decisions/queries/unions-of-queries.md.
/**
 * Combines the rows of several queries with `UNION ALL`, such as to sort and paginate rows of different tables as one list.
 *
 * Select the same fields in each query, with the same types; a field may be nullable in only some of them.
 * Array types and types with conversions, such as of `transform`, are the same only when the tables share one definition.
 *
 * The returned query has selected all the fields, and takes them as columns in its clauses and callbacks.
 * Its rows have no order until `orderBy`, and equal rows stay until `distinct()`.
 */
export function unionAll<Q extends AnySelectQuery, Rest extends readonly AnySelectQuery[]>(
  query: Q & UnionCheck<StateOf<Q | Rest[number]>, BindingOf<Q | Rest[number]>>,
  ...queries: Rest
): SelectQuery<UnionState<StateOf<Q | Rest[number]>>, BindingOf<Q | Rest[number]>>
export function unionAll(...queries: AnySelectQuery[]): AnySelectQuery {
  if (queries.length === 0) {
    throw new TypeError("unionAll takes at least one query")
  }
  const nodes: QueryNode[] = []
  const columns: Record<string, AnyColumn>[] = []
  for (const query of queries) {
    checkSelectQuery(query, "unionAll")
    if (query.db !== queries[0]!.db) {
      throw new Error("unionAll takes queries of one Db, or only unbound queries")
    }
    nodes.push(query.node)
    columns.push(createQueryColumns(query.node, "unionAll"))
  }
  const source = createQueryRows("union", nodes, mergeColumns(columns))
  const rows = startQuery<InitialQueryState<AnyRowSource>>(source, noContext)
  // `select("*")` would take the keys in the order of an object, where those of integers come first, rather than in the order of the fields.
  const projections: SelectedNode[] = []
  for (const { key } of nodes[0]!.projections) {
    projections.push(projectValue(rows.node.from, key, "select", noContext))
  }
  const db = queries[0]!.db as AnyDb | undefined
  return derive(db === undefined ? rows : bindQuery(rows, db), { projections })
}

/** Merges the columns of each query into those of the first, rejecting a field that a query lacks or has with another type. */
function mergeColumns(queries: readonly Record<string, AnyColumn>[]): Record<string, AnyColumn> {
  const merged = queries[0]!
  const mergedKeys = Object.keys(merged)
  for (let index = 1; index < queries.length; index++) {
    const columns = queries[index]!
    const keys = Object.keys(columns)
    for (const key of keys) {
      if (!Object.hasOwn(merged, key)) {
        throw createMissingFieldError(key)
      }
      const column = columns[key]!
      const { type } = merged[key]!
      if (!areCompatibleColumnTypes(type, column.type)) {
        throw new TypeError(
          `Field "${key}" of the queries passed to unionAll has incompatible types; select values of one type in each, and define an array type or a type with conversions, such as t.array(t.text), once for all their tables`,
        )
      }
      if (column.type.isNullable && !type.isNullable) {
        merged[key] = column
      }
    }
    if (keys.length < mergedKeys.length) {
      throw createMissingFieldError(mergedKeys.find(key => !Object.hasOwn(columns, key))!)
    }
  }
  return merged
}

function createMissingFieldError(key: string): Error {
  return new TypeError(
    `Field "${key}" is not selected by every query passed to unionAll; select the same fields in each`,
  )
}

// Compared by identity: neither the values nor the types of TypeScript tell two conversions apart, such as of an integer and of one that counts tenths.
/** Tells whether two types, apart from `NULL`, have the same values of one PostgreSQL type, with the same conversions and operators. */
function areCompatibleColumnTypes(left: AnyType, right: AnyType): boolean {
  if (
    left.castType !== right.castType &&
    // PostgreSQL compares and writes them alike.
    !(isTextType(left) && isTextType(right))
  ) {
    return false
  }
  if (
    left.encode !== right.encode ||
    left.decode !== right.decode ||
    left.read !== right.read ||
    left.decodeNull !== right.decodeNull ||
    left.parameterMapping !== right.parameterMapping ||
    // The union has the type of one of the queries, whose sum must check the same range in any order of them.
    hasCheckedSumOfAverages(left) !== hasCheckedSumOfAverages(right)
  ) {
    return false
  }
  if (left.operators === right.operators) {
    return true
  }
  const names = Object.keys(left.operators)
  return (
    names.length === Object.keys(right.operators).length &&
    names.every(
      name =>
        Object.hasOwn(right.operators, name) && left.operators[name] === right.operators[name],
    )
  )
}

function isTextType({ castType }: AnyType): boolean {
  return castType === "text" || castType === "varchar"
}
