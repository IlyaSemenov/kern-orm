// Queries as sources, which `from(query)` and `unionAll` make: their columns in types and at runtime.

import type { IsIndexKey } from "kern-db/builder"

import type { ColumnRefNode, ExpressionNode } from "../ast/nodes"
import type { AnyColumn } from "../table/column"
import { Column, noColumnAttributes } from "../table/column"
import type { AnyRowSource, ColumnShape, RowSource, TableKeys } from "../table/table"
import { requireColumn } from "../table/table"
import type { AnyType, SqlValue, Type } from "../type/type"
import type { IsUnion } from "../utils/type-helpers"

import { isAggregateQuery, isSelectedAsValue } from "./aggregate"
import { isExistsQuery } from "./exists"
import type { QueryNode, SelectedNode } from "./node"
import { isFixedSelection, isNestedSelection } from "./node"
import type { SelectedFieldTypesOf } from "./selection"
import type { Grouped, QueryValueType, SelectQueryState } from "./state"

/** Key of the tables that the query of `QueryRows` reads, for types only. */
declare const readTables: unique symbol

/**
 * Source of the rows of the queries passed to `from` or `unionAll`: a column for each field, without keys, relations, and a default scope.
 *
 * `T` is the union of the tables that the queries read, through any number of such sources, which the schema of a `Db` that executes them must have.
 */
export interface QueryRows<
  Columns extends ColumnShape = ColumnShape,
  T extends AnyRowSource = AnyRowSource,
> extends RowSource<string, Columns, TableKeys<undefined, never>, false, undefined> {
  readonly kind: "query"
  /** Tables that the queries read; absent at runtime. */
  readonly [readTables]: T
}

/** Table that a query over `T` reads: `T` itself, or the one that the query of a source reads. */
export type ReadTable<T extends AnyRowSource> = T extends QueryRows<ColumnShape, infer R> ? R : T

/** Type that a query passed to `from` is checked against when its rows are not records of selected fields, naming the reason. */
export interface NotRecordSource {
  readonly 'from takes a query of records with selected fields, such as select("*"), without map': never
}

/** Type that a query passed to `from` is checked against when some of its fields cannot be columns, naming the reason and the fields. */
export interface NotColumnFields<Keys> {
  readonly "from takes fields that can be columns, not nested rows, fixed or optional fields, unions of types, or keys that are not literal or start with $": Keys
}

/** Check of a query of state `S` passed to `from`: it must return records of selected fields, each of which can be a column. */
export type SourceQueryCheck<S extends SelectQueryState> = [S["value"]] extends [false]
  ? true extends HasNoFields<S["fieldTypes"]>
    ? NotRecordSource
    : [RejectedFields<S["result"], SourceFieldTypes<S>>] extends [never]
      ? unknown
      : NotColumnFields<RejectedFields<S["result"], SourceFieldTypes<S>>>
  : NotRecordSource

/** Tells whether the `fieldTypes` part `F` of a state holds no selected field; `boolean` for a union of which one member holds none. */
export type HasNoFields<F> = F extends unknown
  ? [keyof SelectedFieldTypesOf<F>] extends [never]
    ? true
    : false
  : never

/** Types of the values of the selected fields of a query of state `S`, for each member of a union; in a query of groups, an aggregate without a filter has the conversions of its argument. */
export type SourceFieldTypes<S extends SelectQueryState> = S extends unknown
  ? S["aggregate"] extends Grouped
    ? GroupedFieldTypes<SelectedFieldTypesOf<S["fieldTypes"]>>
    : SelectedFieldTypesOf<S["fieldTypes"]>
  : never

type GroupedFieldTypes<F> = {
  [K in keyof F]: GroupedFieldType<F[K]>
}

/** Type `D` of a field of a query of groups, for each member of a union, so that members of different types stay apart. */
type GroupedFieldType<D> = D extends QueryValueType & { readonly groupMapping: infer M }
  ? { input: D["input"]; operators: D["operators"]; mapping: M }
  : D

/** Keys of the fields of record `R` with field types `F` that cannot be columns, for each branch of a union of records. */
type RejectedFields<R, F> = R extends unknown
  ? {
      [K in keyof R]-?: IsColumnField<R, K, FieldTypeOf<F, K>> extends true ? never : K
    }[keyof R]
  : never

/** Type `F` of the values of field `K`, for each branch of the field types. */
type FieldTypeOf<F, K> = F extends unknown ? (K extends keyof F ? F[K] : unknown) : never

// It compares the types of the columns rather than `D`, whose equal descriptions can differ in form, so that a query of rows and one of groups with the same columns can be a union.
// The marker of the input fields of a helper is a symbol, so a query of records whose other fields its type does not tell is rejected too.
/** Tells whether the field `K` of record `R`, whose value has type `D`, can be a column: a value of one type under one literal key, which every record has. */
type IsColumnField<R, K extends keyof R, D> = K extends string
  ? K extends `$${string}`
    ? false
    : true extends IsIndexKey<K> | IsUnion<FieldColumnType<R[K], Extract<D, QueryValueType>>>
      ? false
      : {} extends Pick<R, K>
        ? false
        : [D] extends [QueryValueType]
          ? true
          : false
  : false

/** Columns of a source of a query of state `S`: one of each field that all its records have. */
export type SourceColumns<S extends SelectQueryState> = FieldColumns<
  S["result"],
  SourceFieldTypes<S>
>

type FieldColumns<
  R,
  F,
  Keys extends keyof R & keyof F & string = keyof R & keyof F & string,
> = ColumnsFromEntries<
  {
    [K in Keys]: [K, FieldColumnType<R[K], Extract<F[K], QueryValueType>>]
  }[Keys]
>

// Mapping over the fields directly keeps the inner query in the mapper, so checking each new source instantiates all the previous ones.
// The conditional resolves the entries together, and `& {}` drops the alias from emitted declarations.
/** Columns of a query source from a union of pairs of a key and the type of its values. */
export type ColumnsFromEntries<Entries extends [string, AnyType]> = [Entries] extends [unknown]
  ? {
      [E in Entries as E[0]]: Column<E[1], undefined, false>
    } & {}
  : never

/** Type of the column of a field whose values decode to `V` and have type `D`: it accepts `null` where the value may be `NULL`, such as of a column of a left join. */
export type FieldColumnType<V, D extends QueryValueType> = D extends { readonly mapping: infer M }
  ? Type<V, D["input"] | NullOf<SqlValue<M, V>>, D["operators"], undefined, M>
  : Type<V, D["input"] | NullOf<V>, D["operators"]>

/** `null` where `V` includes it, and `never` otherwise. */
type NullOf<V> = null extends V ? null : never

/** `QueryRows` at runtime, with the queries. */
export interface QueryRowsNode extends AnyRowSource {
  readonly kind: "query"
  /** Queries passed to `from` or `unionAll`, at least one, each with a field for every column. */
  readonly queries: readonly QueryNode[]
}

/** Function that the errors about a query name. */
type SourceFunctionName = "from" | "unionAll"

/** Tells whether `source` is the rows of queries rather than a table or a view. */
export function isQueryRows(source: AnyRowSource): source is QueryRowsNode {
  return source.kind === "query"
}

/** Creates the source of the rows of `queries` with `columns`, made by `createQueryColumns`; `name` gives the SQL alias, and names the source in errors. */
export function createQueryRows(
  name: string,
  queries: readonly QueryNode[],
  columns: Readonly<Record<string, AnyColumn>>,
): QueryRowsNode {
  return Object.freeze({
    kind: "query",
    name,
    columns: Object.freeze(columns),
    keys: noKeys,
    singleton: false,
    softDelete: undefined,
    queries,
  })
}

const noKeys = /* @__PURE__ */ Object.freeze({ primaryKey: undefined, unique: [] })

/**
 * Creates a column for each selected field of `node`, a query passed to `method`.
 *
 * It rejects a query that does not return records of selected fields as SQL gives them, a row lock, and a field that is no value of a column.
 */
export function createQueryColumns(
  node: QueryNode,
  method: SourceFunctionName,
): Record<string, AnyColumn> {
  if (node.conversion !== undefined) {
    throw new TypeError(
      `${method} does not take a query with map; call map on the new query instead`,
    )
  }
  if (node.value) {
    throw new TypeError(
      `${method} takes a query of records, not of values; select the value as a field, such as select(() => ({ count: count() }))`,
    )
  }
  if (node.projections.length === 0) {
    throw new TypeError(
      `${method} takes a query with selected fields; select them, such as with select("*")`,
    )
  }
  if (node.lock !== undefined) {
    throw new Error(`${method} does not take a query with a row lock`)
  }
  const columns: Record<string, AnyColumn> = {}
  for (const field of node.projections) {
    columns[field.key] = new Column(readColumnType(field, method), noColumnAttributes)
  }
  return columns
}

/** Returns the type of the column of `field` of a query passed to `method`, rejecting a field that is no column. */
function readColumnType(field: SelectedNode, method: SourceFunctionName): AnyType {
  const { key } = field
  if (key.startsWith("$")) {
    throw new Error(`Field "${key}" of the query passed to ${method} must not start with "$"`)
  }
  if (isFixedSelection(field)) {
    throw new TypeError(
      `Field "${key}" of the query passed to ${method} is fixed; select it in the new query instead`,
    )
  }
  if (!isNestedSelection(field)) {
    if (field.nested !== undefined) {
      throw new TypeError(`Field "${key}" of the query passed to ${method} cannot be a column`)
    }
    return field.type
  }
  const { query } = field
  if (isSelectedAsValue(query)) {
    // The only field of an aggregate query and of a query of exists is its value.
    return (query.projections[0] as { readonly type: AnyType }).type
  }
  throw new TypeError(
    query.value && query.rows !== "many" && query.conversion === undefined
      ? `Field "${key}" of the query passed to ${method} is a query of get; add expr() to it`
      : `Field "${key}" of the query passed to ${method} holds nested rows; join their table, or select them in the new query instead`,
  )
}

/** Returns the field that `column` reads in each query of its source, or `undefined` for a column of a table. */
function findSourceFields({ source, key }: ColumnRefNode): readonly SelectedNode[] | undefined {
  if (source.kind !== "table" || !isQueryRows(source.table)) {
    return undefined
  }
  const fields: SelectedNode[] = []
  for (const query of source.table.queries) {
    fields.push(query.projections.find(field => field.key === key)!)
  }
  return fields
}

/**
 * Tells whether `column` may be `NULL`: a column of a left join, a nullable column of a table, and a field of a source of queries, unless each query gives it, through any such sources, a column that is not nullable, a count, or `EXISTS`.
 *
 * It is conservative: it does not tell any other expression that is never `NULL`.
 */
export function mayBeNull(column: ColumnRefNode): boolean {
  const { source, key } = column
  if (source.kind !== "table" || source.nullable === true) {
    return true
  }
  const fields = findSourceFields(column)
  return fields === undefined
    ? requireColumn(source.table, key).type.isNullable
    : fields.some(mayFieldBeNull)
}

function mayFieldBeNull(field: SelectedNode): boolean {
  if (isNestedSelection(field)) {
    return !isNeverNullQuery(field.query)
  }
  return isFixedSelection(field) || mayExpressionBeNull(field.expression)
}

function mayExpressionBeNull(node: ExpressionNode): boolean {
  switch (node.kind) {
    case "column":
      return mayBeNull(node)
    case "nestedQuery":
      return !isNeverNullQuery(node.query)
    case "aggregate":
      return !isCount(node)
    default:
      return true
  }
}

/** Tells whether the value of `node`, a query in an expression or a field, is never `NULL`: that of a count, or of `exists`. */
function isNeverNullQuery(node: QueryNode): boolean {
  return isExistsQuery(node) || isCountQuery(node)
}

function isCountQuery(node: QueryNode): boolean {
  return (
    isAggregateQuery(node) &&
    isCount((node.projections[0] as { expression: ExpressionNode }).expression)
  )
}

function isCount(node: ExpressionNode): boolean {
  return node.kind === "aggregate" && node.name === "count"
}

/**
 * Tells whether the type of `column` tells its PostgreSQL type: each query of its source gives it, through any such sources, a column of a table or a count.
 *
 * The type of another expression tells only how to decode its values, such as `text` of a `char(3)` value.
 */
export function hasKnownSqlType(column: ColumnRefNode): boolean {
  return findSourceFields(column)?.every(hasFieldKnownSqlType) ?? true
}

function hasFieldKnownSqlType(field: SelectedNode): boolean {
  if (isNestedSelection(field)) {
    return isCountQuery(field.query)
  }
  if (isFixedSelection(field)) {
    return false
  }
  const { expression } = field
  return (
    isCount(expression) ||
    (expression.kind === "nestedQuery" && isCountQuery(expression.query)) ||
    (expression.kind === "column" && hasKnownSqlType(expression))
  )
}

/** Returns the `castType` of `column` when each query of its source gives it, through any such sources, a column of a table or a cast, such as of `param`, of this one type, and `undefined` otherwise. */
export function findKnownCastType(column: ColumnRefNode): string | undefined {
  const { source, key } = column
  const fields = findSourceFields(column)
  if (fields === undefined) {
    return source.kind === "table" ? requireColumn(source.table, key).type.castType : undefined
  }
  let castType: string | undefined
  for (const field of fields) {
    const found =
      isNestedSelection(field) || isFixedSelection(field)
        ? undefined
        : findExpressionCastType(field.expression)
    if (found === undefined || (castType !== undefined && castType !== found)) {
      return undefined
    }
    castType = found
  }
  return castType
}

function findExpressionCastType(node: ExpressionNode): string | undefined {
  switch (node.kind) {
    case "column":
      return findKnownCastType(node)
    case "cast":
      return node.type.castType
    default:
      return undefined
  }
}
