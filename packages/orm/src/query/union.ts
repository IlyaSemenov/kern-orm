// Unions of queries, which `unionAll` makes: the columns that their queries share, in types and at runtime.

import type { IsIndexKey } from "kern-db/builder"
import { followsSchema } from "kern-db/builder"

import type { AnyDb } from "../execution/db"
import type { OperatorDefinitions } from "../expression/operators/definitions"
import type { NoRelations, UsedRelation } from "../schema/relation"
import type { AnyColumn } from "../table/column"
import { Column, noColumnAttributes } from "../table/column"
import type { AnyRowSource, ColumnShape, Selectable } from "../table/table"
import type { AnyType } from "../type/type"
import { haveOneSqlType } from "../type/type-name"
import type { IsUnion, KeysOfEach } from "../utils/type-helpers"

import { hasCheckedSumOfAverages, replaceOperators } from "./aggregate"
import type { QueryBinding } from "./binding"
import { noContext } from "./column-refs"
import type { QueryNode, SelectedNode, VaryingSelectionNode } from "./node"
import { isFixedSelection, isVaryingSelection } from "./node"
import { projectValue } from "./projections"
import type {
  ColumnsFromEntries,
  FieldColumnType,
  HasNoFields,
  QueryRows,
  ReadTable,
  SourceFieldTypes,
} from "./query-source"
import {
  checkRecordQuery,
  createQueryRows,
  createVaryingFieldError,
  findValueType,
  hasReadableColumn,
  isNestedValue,
} from "./query-source"
import type { AnySelectQuery, BindingOf, SelectQuery } from "./select"
import { bindQuery, checkSelectQuery, derive, startQuery } from "./select"
import type {
  ColumnFieldTypes,
  SelectedFieldTypes,
  SelectedFieldTypesOf,
  VaryingFieldMarker,
} from "./selection"
import type {
  EmptyRecord,
  InitialQueryState,
  QueryValueType,
  SelectQueryState,
  StateOf,
} from "./state"

/** Error of `unionAll` in types: a query does not return records of selected fields. */
export interface NotRecordsInUnion {
  readonly 'unionAll takes queries of records with selected fields, such as select("id"), without map': never
}

/** Error of `unionAll` in types: only some of the queries are bound to a `Db`. */
export interface NotOneBinding {
  readonly "unionAll takes queries of one Db, or only unbound queries": never
}

/** Error of `unionAll` in types: a query has fields under the keys `Keys`, which a source cannot have. */
export interface NotUnionKeys<Keys> {
  readonly "unionAll takes queries of fields under literal keys that do not start with $": Keys
}

/** Error of `unionAll` in types: a query over another union has selected the fields `Keys`, which differ between the queries of that union. */
export interface NotColumnsOfUnion<Keys> {
  readonly "unionAll takes only the columns that the queries of another unionAll have in common": Keys
}

/** Check of the queries of `unionAll`, which have the states `S` and the bindings `Binding`: `unknown` when they have one binding and return records of selected fields, and an error otherwise. */
export type UnionCheck<S extends SelectQueryState, Binding extends QueryBinding> = [
  S["value"],
] extends [false]
  ? true extends HasNoFields<S["fieldTypes"]>
    ? NotRecordsInUnion
    : IsUnion<Binding> extends true
      ? NotOneBinding
      : [RejectedKeys<KeysOfEach<S["result"]>>] extends [never]
        ? [VaryingKeys<S>] extends [never]
          ? unknown
          : NotColumnsOfUnion<VaryingKeys<S>>
        : NotUnionKeys<RejectedKeys<KeysOfEach<S["result"]>>>
  : NotRecordsInUnion

// The marker of the input fields of a helper is a symbol, so a query of records whose other fields its type does not tell is rejected too.
/** Keys among `K` that a source cannot have: those that are not literal and those that start with `$`. */
type RejectedKeys<K> = K extends string
  ? K extends `$${string}`
    ? K
    : IsIndexKey<K> extends true
      ? K
      : never
  : K

/** Keys of the selected fields of another union in each state of `S` that are not its columns, also of those that `select` replaces only by a condition. */
type VaryingKeys<S extends SelectQueryState> = S extends unknown
  ? VaryingKeysOf<SelectedFieldTypesOf<S["fieldTypes"]>>
  : never

type VaryingKeysOf<F> = F extends unknown
  ? { [K in keyof F]-?: [Extract<F[K], VaryingFieldMarker>] extends [never] ? never : K }[keyof F]
  : never

/** Tells whether each state of `S` has a value of one type under `K`, whatever its operators. */
type IsUnionColumn<S extends SelectQueryState, K> =
  // `boolean` for values of which one type narrows the other, such as by `of`, which the runtime does not tell apart.
  IsUnion<UnionFieldType<S, K>> extends true
    ? false
    : [UnionFieldType<S, K>] extends [NotAField]
      ? false
      : true

/** `UnionFieldType` of a query that has no value of a column under the key. */
interface NotAField {
  readonly field: false
}

// Without `NULL`, so that a field that only one of the queries can have as `NULL` has one type.
/** Description of the field `K` in each state of `S`: one type when its values, inputs, and conversions are equal. */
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
      readonly mapping: D extends { readonly mapping: infer M } ? M : undefined
    }
  : NotAField

/** Columns of a union of the states `S`, of the fields that each of them has as a value of one type: a field that is nullable in one of them is a nullable column. */
export type UnionColumns<S extends SelectQueryState> = ColumnsFromEntries<
  {
    [K in keyof S["result"] & string]: IsUnionColumn<S, K> extends true
      ? [
          K,
          FieldColumnType<S["result"][K], CommonFieldType<FieldTypeUnder<SourceFieldTypes<S>, K>>>,
        ]
      : never
  }[keyof S["result"] & string]
>

/** Type of a common column of the types `D`, which have the same conversions: it takes the values of each, such as those of a type and of the same one that `of` narrows. */
type CommonFieldType<D extends QueryValueType> = [D] extends [{ readonly mapping: infer M }]
  ? { input: D["input"]; operators: D["operators"]; mapping: M }
  : { input: D["input"]; operators: D["operators"] }

/** Type of the field `K` in each member of `F`. */
type FieldTypeUnder<F, K> = F extends unknown
  ? K extends keyof F
    ? Extract<F[K], QueryValueType>
    : never
  : never

// Resolve the parts for all the queries together, so nested unions keep neither the alias with `S` nor the input states in the type of the result.
/** State of the query that `unionAll` returns for queries of the states `S`, which has selected all their fields. */
export type UnionState<S extends SelectQueryState> = [S] extends [unknown]
  ? UnionRowsState<UnionColumns<S>, ReadTable<S["table"]>, S["uses"], S["result"]>
  : never

type UnionRowsState<
  Columns extends ColumnShape,
  T extends AnyRowSource,
  U extends UsedRelation,
  R,
  DifferentKeys extends PropertyKey = Exclude<KeysOfEach<R>, keyof Columns>,
> = {
  readonly table: QueryRows<Columns, T>
  readonly schema: NoRelations
  // Only varying fields need the original union of records.
  readonly result: [DifferentKeys] extends [never] ? Selectable<QueryRows<Columns>> : R
  readonly valueType: never
  readonly fieldTypes: SelectedFieldTypes<
    EmptyRecord,
    ColumnFieldTypes<QueryRows<Columns>, keyof Columns> & {
      readonly [K in DifferentKeys]: VaryingFieldMarker
    }
  >
  readonly rows: "many"
  readonly value: false
  readonly uses: U
  readonly guaranteed: false
  readonly aggregate: false
} & {}

// Why a function, and why it selects the fields: contributing/decisions/queries/unions-of-queries.md.
/**
 * Combines the rows of several queries with `UNION ALL`, such as to sort and paginate rows of different tables as one list.
 *
 * The returned query has selected all the fields: each record has those of its query, so that a field of `fixed` can tell the records of different queries apart.
 * Its rows have no order until `orderBy`.
 *
 * Of these fields, its clauses and callbacks read only the common columns: those that each query selects as a value of the same type, nullable or not.
 * Array types and types with conversions, such as of `transform`, are the same only when the tables share one definition.
 *
 * Equal rows stay until `distinct()`, which, like `from` and another `unionAll`, rejects a query that still selects a field of the queries that is not a common column.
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
  // The fields under each key by the position of their query, in the order of the first query and then of the new keys of the others.
  const fields = new Map<string, (SelectedNode | undefined)[]>()
  for (const query of queries) {
    checkSelectQuery(query, "unionAll")
    if (query.db !== queries[0]!.db) {
      throw new Error("unionAll takes queries of one Db, or only unbound queries")
    }
    const { node } = query
    checkRecordQuery(node, "unionAll")
    for (const field of node.projections) {
      if (isVaryingSelection(field)) {
        throw createVaryingFieldError("unionAll", field)
      }
      const known = fields.get(field.key)
      const added = known ?? Array.from<undefined>({ length: queries.length })
      added[nodes.length] = field
      if (known === undefined) {
        fields.set(field.key, added)
      }
    }
    nodes.push(node)
  }
  const columns: Record<string, AnyColumn> = {}
  let unreadable: PropertyDescriptorMap | undefined
  for (const [key, given] of fields) {
    const type = findCommonType(key, given)
    if (type !== undefined) {
      columns[key] = new Column(type, noColumnAttributes)
    } else if (given.every(hasValue)) {
      unreadable ??= {}
      unreadable[key] = createUnreadableGetter(key)
    }
  }
  const source = createQueryRows("unionAll", "union", nodes, columns, unreadable)
  const rows = startQuery<InitialQueryState<AnyRowSource>>(source, noContext)
  const union = rows.node.from
  // The keys of `columns` are in the order of an object, where those of integers come first, rather than in the order of the fields.
  const projections: SelectedNode[] = []
  for (const [key, given] of fields) {
    projections.push(
      hasReadableColumn(source, key)
        ? projectValue(union, key, "select", noContext)
        : Object.freeze({ key, union, format: getVaryingFormat(given) }),
    )
  }
  const db = queries[0]!.db as AnyDb | undefined
  return derive(db === undefined ? rows : bindQuery(rows, db), { projections })
}

/** Returns the type of the column of `fields`, those of the queries under `key`, or `undefined` when a query lacks the field or their types differ in more than `NULL` and operators. */
function findCommonType(
  key: string,
  fields: readonly (SelectedNode | undefined)[],
): AnyType | undefined {
  let common: AnyType | undefined
  let operators: OperatorDefinitions | undefined
  for (const field of fields) {
    const type = field === undefined ? undefined : findValueType(field)
    if (type === undefined || (common !== undefined && !haveSameValues(common, type))) {
      return undefined
    }
    operators =
      operators === undefined ? type.operators : findCommonOperators(key, operators, type.operators)
    if (common === undefined || (type.isNullable && !common.isNullable)) {
      common = type
    }
  }
  return common === undefined || operators === undefined || operators === common.operators
    ? common
    : replaceOperators(common, operators)
}

// Types take two operators of one signature for the same, so one that differs only in its implementation must fail at runtime.
/** Returns the operators of a column under `key` whose types have the sets `left` and `right`: one that they do not share throws an error with the reason. */
function findCommonOperators(
  key: string,
  left: OperatorDefinitions,
  right: OperatorDefinitions,
): OperatorDefinitions {
  if (left === right) {
    return left
  }
  let common: OperatorDefinitions | undefined
  const reject = (name: string) => {
    // Without a prototype, a name such as `__proto__` is an own property.
    common ??= Object.assign(Object.create(null) as OperatorDefinitions, left)
    common[name] = createUnsharedOperator(key, name)
  }
  for (const name of Object.keys(left)) {
    if (!Object.hasOwn(right, name) || left[name] !== right[name]) {
      reject(name)
    }
  }
  for (const name of Object.keys(right)) {
    if (!Object.hasOwn(left, name)) {
      reject(name)
    }
  }
  return common === undefined ? left : Object.freeze(common)
}

/** Creates the operator `name` of the column `key` that the types of the column do not share, which throws an error with the reason. */
function createUnsharedOperator(key: string, name: string): () => never {
  return () => {
    throw new TypeError(
      `Operator "${name}" of column "${key}" of unionAll is not the same in all the queries; call it in the queries that have it, or define the type with this operator once for all the tables`,
    )
  }
}

/** Tells whether `field` of a query is a value, also one that a query of `get` selects, which types can take for that of a column. */
function hasValue(field: SelectedNode | undefined): boolean {
  return field !== undefined && (findValueType(field) !== undefined || isNestedValue(field))
}

/** Creates the getter of the field `key`, which each query selects as a value and which is no common column, that throws an error with the reason. */
function createUnreadableGetter(key: string): PropertyDescriptor {
  return {
    enumerable: true,
    get(): never {
      throw new TypeError(
        `Field "${key}" of unionAll is not a common column, since its values differ between the queries, such as in PostgreSQL types or conversions, or come from get; select values of one type, define an array type or a type with conversions, such as t.array(t.text), once for all the tables, and add expr() to a query of get`,
      )
    },
  }
}

/** Returns the format in which a union selects the varying field of `fields`, those of the queries under one key. */
function getVaryingFormat(
  fields: readonly (SelectedNode | undefined)[],
): VaryingSelectionNode["format"] {
  let format: VaryingSelectionNode["format"]
  for (const field of fields) {
    if (field === undefined || isFixedSelection(field)) {
      continue
    }
    if (findValueType(field) !== undefined) {
      return "text"
    }
    format = "json"
  }
  return format
}

// Compared by identity: neither the values nor the types of TypeScript tell two conversions apart, such as of an integer and of one that counts tenths.
/** Tells whether two types, apart from `NULL`, have the same values of one PostgreSQL type, with the same conversions. */
function haveSameValues(left: AnyType, right: AnyType): boolean {
  if (
    !haveOneSqlType(left, right) &&
    // PostgreSQL compares and writes them alike.
    !(isTextType(left) && isTextType(right))
  ) {
    return false
  }
  return (
    left.encode === right.encode &&
    left.decode === right.decode &&
    left.read === right.read &&
    left.decodeNull === right.decodeNull &&
    left.parameterMapping === right.parameterMapping &&
    // The union has the type of one of the queries, whose sum must check the same range in any order of them.
    hasCheckedSumOfAverages(left) === hasCheckedSumOfAverages(right)
  )
}

/** Tells whether `type` is `text` or `varchar`, rather than an enum of such a name. */
function isTextType(type: AnyType): boolean {
  return (type.castType === "text" || type.castType === "varchar") && !followsSchema(type)
}
