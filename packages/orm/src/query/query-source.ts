// Queries as sources, which `from(query)`, `unionAll`, and `cte` make: their columns in types and at runtime.

import type { IsIndexKey } from "kern-db/builder"

import type { ColumnRefNode, ExpressionNode, ScalarProjection } from "../ast/nodes"
import type { OperatorDefinitions, UnsharedOperator } from "../expression/operators/definitions"
import type { AnyColumn } from "../table/column"
import { Column, noColumnAttributes } from "../table/column"
import type {
  AnyRowSource,
  ColumnShape,
  readableColumns,
  RowSource,
  TableKeys,
} from "../table/table"
import { isColumnKey, requireColumn } from "../table/table"
import type { AnyType, SqlValue, Type } from "../type/type"
import type { IsUnion, KeysOfEach } from "../utils/type-helpers"

import { isAggregateQuery, isSelectedAsValue } from "./aggregate"
import { isExistsQuery } from "./exists"
import type { QueryNode, SelectedNode, VaryingSelectionNode } from "./node"
import { isFixedSelection, isNestedSelection, isScalarSelection, isVaryingSelection } from "./node"
import type { SelectedFieldTypesOf } from "./selection"
import type { Grouped, QueryValueType, SelectQueryState } from "./state"

/** Key of the tables that the query of `QueryRows` reads, for types only. */
declare const readTables: unique symbol

/**
 * Source of the rows of the queries passed to `from`, `cte`, or `unionAll`, without keys, relations, and a default scope.
 *
 * It has a column for each field of the query of `from` or `cte`, and for each common column of the queries of `unionAll`: a field that every one of them selects as a value of the same type.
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

/** Type that a query passed to `from` or `cte` is checked against when its rows are not records of selected fields, naming the reason. */
export interface NotRecordSource {
  readonly 'from and cte take a query of records with selected fields, such as select("id"), without map': never
}

/** Type that a query passed to `from` or `cte` is checked against when some of its fields cannot be columns, naming the reason and the fields. */
export interface NotColumnFields<Keys> {
  readonly "from and cte take fields that can be columns, not nested rows, fixed or optional fields, unions of types, or keys that are not literal or start with $": Keys
}

/** Check of a query of state `S` passed to `from` or `cte`: it must return records of selected fields, each of which can be a column. */
export type SourceQueryCheck<S extends SelectQueryState> = [S["value"]] extends [false]
  ? true extends HasNoFields<S["fieldTypes"]>
    ? NotRecordSource
    : [RejectedFields<S["result"], SourceFieldTypes<S>>] extends [never]
      ? unknown
      : NotColumnFields<RejectedFields<S["result"], SourceFieldTypes<S>>>
  : NotRecordSource

/** Tells whether the `fieldTypes` part `F` of a state holds no selected field; `boolean` for a union of which one member holds none. */
export type HasNoFields<F> = F extends unknown ? IsEmptyRecord<SelectedFieldTypesOf<F>> : never

// For each member of a union, whose members can have no key in common, such as of a selection by a condition.
type IsEmptyRecord<R> = R extends unknown ? ([keyof R] extends [never] ? true : false) : never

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

/** Type of the column of a field whose values decode to `V` and have type `D`: it accepts `null` where the value may be `NULL`, such as of a column of a left join, and has the operators `O` of the types `D`. */
export type FieldColumnType<
  V,
  D extends QueryValueType,
  O extends OperatorDefinitions = CommonOperators<D["operators"]>,
> = D extends { readonly mapping: infer M }
  ? Type<V, D["input"] | NullOf<SqlValue<M, V>>, O, undefined, M>
  : Type<V, D["input"] | NullOf<V>, O>

/** Operators of a column whose types have the sets of the union `O`. */
type CommonOperators<O extends OperatorDefinitions> =
  true extends IsUnion<O> ? OperatorsOfEach<O> : O

// An operator that the sets do not share is not left out: `isNull` would then be the base operator, and an object condition would take `null` for a mapped type, whatever the operators of the query that runs.
// Keep it apart from the condition of `CommonOperators`: declarations then name it with the sets rather than list the operators, so they take an operator that a later version adds to each set.
/** Operators that all the sets of the union `O` share, and an `UnsharedOperator` for any other. */
export type OperatorsOfEach<O extends OperatorDefinitions> = {
  [K in KeysOfEach<O>]: true extends IsUnion<OperatorIn<O, K>> ? UnsharedOperator : O[K & keyof O]
}

/** Operator `K` of each set of `O` in a tuple, so that an operator whose type is a union stays one, or `undefined` for a set without it. */
type OperatorIn<O, K> = O extends unknown ? (K extends keyof O ? [O[K]] : undefined) : never

/** `null` where `V` includes it, and `never` otherwise. */
type NullOf<V> = null extends V ? null : never

/** `QueryRows` at runtime, with the queries. */
export interface QueryRowsNode extends AnyRowSource {
  readonly kind: "query"
  /** Function that made the source. */
  readonly method: SourceFunctionName
  /** Queries passed to `method`, at least one, each with a field for every column. */
  readonly queries: readonly QueryNode[]
  /**
   * Getters of the fields that each query of a union selects as a value and that are no common columns, such as of different types, each of which throws an error that names the field; `undefined` without such fields.
   *
   * They are among `columns` too, so that a clause that reads such a key throws, also where types take the field for a column, such as one of types that differ only in conversions.
   */
  readonly unreadable: PropertyDescriptorMap | undefined
  /** Option `materialized` of `cte`; `undefined` without it, and for the other functions. */
  readonly materialized: boolean | undefined
}

/** Rows of `cte`, whose identity is that of the definition in `WITH`. */
export interface CteRowsNode extends QueryRowsNode {
  readonly method: "cte"
}

/** Function that the errors about a query name. */
type SourceFunctionName = "from" | "unionAll" | "cte"

/** Function whose source has the rows of one query. */
type SingleSourceFunctionName = Exclude<SourceFunctionName, "unionAll">

/** Tells whether `source` is the rows of queries rather than a table or a view. */
export function isQueryRows(source: AnyRowSource): source is QueryRowsNode {
  return source.kind === "query"
}

/** Tells whether `source` is the rows of `unionAll`. */
export function isUnionRows(source: AnyRowSource): source is QueryRowsNode {
  return isQueryRows(source) && source.method === "unionAll"
}

/** Tells whether `source` is the rows of `cte`. */
export function isCteRows(source: QueryRowsNode): source is CteRowsNode {
  return source.method === "cte"
}

/** Tells whether the rows of `source` have a column under `key` that a statement can read, rather than none or one of `unreadable`. */
export function hasReadableColumn({ columns, unreadable }: QueryRowsNode, key: string): boolean {
  return (
    Object.hasOwn(columns, key) && (unreadable === undefined || !Object.hasOwn(unreadable, key))
  )
}

/**
 * Tells whether `node`, a query over the rows of queries, has selected another field in place of the column `key`, or of a field that `unreadable` lists.
 *
 * Types cannot tell every column, such as of a query chosen by a condition, so they can take the key for the field where the runtime takes it for the column.
 */
export function isReplacedColumn({ from, projections, value }: QueryNode, key: string): boolean {
  // The only field of a query of values has a key of its own, which users do not see.
  if (value || !isQueryRows(from.table) || !isColumnKey(from.table, key)) {
    return false
  }
  const field = projections.find(projection => projection.key === key)
  if (field === undefined || isVaryingSelection(field)) {
    return false
  }
  return !(
    isScalarSelection(field) &&
    field.expression.kind === "column" &&
    field.expression.source === from &&
    field.expression.key === key
  )
}

// A column that types do not see would come under a key that they take for another field, or for none.
/** Creates the error of a selection of all the columns of a union, such as by `"*"`. */
export function createAllColumnsError(): Error {
  return new TypeError(
    'A query over unionAll cannot select all its columns at once, by "*" or by a spread; name the columns, such as select("id")',
  )
}

/** Creates the source of the rows of `queries` with `columns`, and the getters `unreadable` of the fields that are no columns, for `method`; `name` gives the SQL alias, and names the source in errors, and `materialized` is the option of `cte`. */
export function createQueryRows(
  method: SourceFunctionName,
  name: string,
  queries: readonly QueryNode[],
  columns: Record<string, AnyColumn>,
  unreadable?: PropertyDescriptorMap,
  materialized?: boolean,
): QueryRowsNode {
  // Every field but the one that only types have, so that TypeScript checks the others.
  const rows: Omit<QueryRowsNode, typeof readableColumns> = {
    kind: "query",
    method,
    name,
    schemaName: undefined,
    columns: Object.freeze(
      unreadable === undefined ? columns : Object.defineProperties(columns, unreadable),
    ),
    keys: noKeys,
    singleton: false,
    softDelete: undefined,
    queries,
    computed: undefined,
    unreadable,
    materialized,
  }
  return Object.freeze(rows) as QueryRowsNode
}

/** Creates the source of the rows of the query of `node` for `method`, with a column for each of its fields; `materialized` is the option of `cte`. */
export function createSingleQueryRows(
  method: SingleSourceFunctionName,
  node: QueryNode,
  materialized?: boolean,
): QueryRowsNode {
  // The rows of a query have no name of their own; the name of its table gives the SQL alias.
  return createQueryRows(
    method,
    node.from.table.name,
    [node],
    createQueryColumns(node, method),
    undefined,
    materialized,
  )
}

const noKeys = /* @__PURE__ */ Object.freeze({ primaryKey: undefined, unique: [] })

/** Creates a column for each selected field of `node`, a query passed to `method`, rejecting a query that `checkRecordQuery` rejects and a field that is no value of a column. */
function createQueryColumns(
  node: QueryNode,
  method: SingleSourceFunctionName,
): Record<string, AnyColumn> {
  checkRecordQuery(node, method)
  const columns: Record<string, AnyColumn> = {}
  for (const field of node.projections) {
    const type = findValueType(field)
    if (type === undefined) {
      throw createNoColumnError(field, method)
    }
    columns[field.key] = new Column(type, noColumnAttributes)
  }
  return columns
}

/** Rejects `node`, a query passed to `method`, unless it returns records of selected fields as SQL gives them, without a row lock, under keys that a source can have. */
export function checkRecordQuery(node: QueryNode, method: SourceFunctionName): void {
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
      `${method} takes a query with selected fields; select them, such as with select("id")`,
    )
  }
  if (node.lock !== undefined) {
    throw new Error(`${method} does not take a query with a row lock`)
  }
  for (const { key } of node.projections) {
    if (key.startsWith("$")) {
      throw new Error(`Field "${key}" of the query passed to ${method} must not start with "$"`)
    }
  }
}

/** Returns the type of the value of `field` that a column of a source can have: of an expression, an aggregate, or `exists`, and `undefined` for any other field. */
export function findValueType(field: SelectedNode): AnyType | undefined {
  if (isNestedSelection(field)) {
    const { query } = field
    // The only field of an aggregate query and of a query of exists is its value.
    return isSelectedAsValue(query) ? (query.projections[0] as ScalarProjection).type : undefined
  }
  return isScalarSelection(field) ? field.type : undefined
}

/** Tells whether `field` is a query of `get`, whose value types take for that of a column, although it is nested. */
export function isNestedValue(field: SelectedNode): boolean {
  if (!isNestedSelection(field) || isSelectedAsValue(field.query)) {
    return false
  }
  const { value, rows, conversion } = field.query
  return value && rows !== "many" && conversion === undefined
}

/** Creates the error of `field`, which is no value of a column, of a query passed to `method`. */
function createNoColumnError(field: SelectedNode, method: SingleSourceFunctionName): Error {
  if (isVaryingSelection(field)) {
    return createVaryingFieldError(method, field)
  }
  const subject = `Field "${field.key}" of the query passed to ${method}`
  if (isFixedSelection(field)) {
    return new TypeError(`${subject} is fixed; select it in the new query instead`)
  }
  return new TypeError(
    isNestedValue(field)
      ? `${subject} is a query of get; add expr() to it`
      : `${subject} holds nested rows; join their table, or select them in the new query instead`,
  )
}

/** Creates the error of `subject`, such as `distinct`, which cannot read the varying field `key` among the selected fields of a union. */
export function createVaryingFieldError(subject: string, { key }: VaryingSelectionNode): Error {
  return new TypeError(
    `${subject} cannot read the selected field "${key}", which is not a common column of the queries of unionAll; select only their columns, such as with clearSelect().select("id")`,
  )
}

/** Rejects a varying field among `selected`, which `subject`, such as `distinct`, cannot read. */
export function checkNoVaryingField(selected: readonly SelectedNode[], subject: string): void {
  const field = selected.find(isVaryingSelection)
  if (field !== undefined) {
    throw createVaryingFieldError(subject, field)
  }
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
  return !isScalarSelection(field) || mayExpressionBeNull(field.expression)
}

function mayExpressionBeNull(node: ExpressionNode): boolean {
  switch (node.kind) {
    case "column":
      return mayBeNull(node)
    case "computed":
      return mayExpressionBeNull(node.expression)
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
  if (!isScalarSelection(field)) {
    return false
  }
  const expression =
    field.expression.kind === "computed" ? field.expression.expression : field.expression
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
    const found = isScalarSelection(field) ? findExpressionCastType(field.expression) : undefined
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
    case "computed":
      return findExpressionCastType(node.expression)
    case "cast":
      return node.type.castType
    default:
      return undefined
  }
}
