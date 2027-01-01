import { checkIdentifierLength, isRecordKey } from "kern-db/builder"

import type { OperandValue } from "../expression/operators/comparison"
import type { ColumnShapeRefs } from "../query/column-refs"
import type { TypedOperand } from "../query/operand"
import type { FieldColumnType } from "../query/query-source"
import type { OperandValueType } from "../query/select-method-state"
import type { AnyType, ColumnTypesOf, TypeInput, TypeOperators, TypeOutput } from "../type/type"
import { describeRejectedDbType, isType } from "../type/type"
import type { KnownOptions } from "../utils/options"
import { rejectUnknownOptions } from "../utils/options"
import type { DeclarationOptions } from "../utils/schema-name"
import { declarationOptions, getDeclaredSchemaName } from "../utils/schema-name"
import type { IsUnion } from "../utils/type-helpers"

import type { AnyColumn, columnDefault, ToColumn } from "./column"
import { Column, noColumnAttributes } from "./column"
import { checkSoftDelete } from "./soft-delete"
import type { KeyPredicate, KeyTests, UniqueKeyOptions } from "./unique-key"
import { checkUniqueKeyOptions, createKeyPredicate } from "./unique-key"

/**
 * Column definitions by their keys: types or columns.
 *
 * A key must not start with `$`, which is reserved for members of column references in queries.
 * A key of a table or a view must not be `*`, which selects all columns.
 */
export type ColumnDefinitions = Record<string, AnyType | AnyColumn>

/** Columns by their keys. */
export type ColumnShape = Record<string, AnyColumn>

/** Columns of column definitions, with a column of every type that has no key and no default. */
export type ToColumns<D extends ColumnDefinitions> = { [K in keyof D]: ToColumn<D[K]> }

/** Columns of the column definitions of declared rows: a column of every type, and every column without its key and default, which rows of SQL text do not have. */
export type ToRowColumns<D extends ColumnDefinitions> = {
  [K in keyof D]: Column<ToColumn<D[K]>["type"], undefined, false>
}

/** Column keys of a key of a table, in its order. */
export type KeyColumns = readonly [string, ...string[]]

declare const keysType: unique symbol

/** Key of the columns and the computed columns of a source together, for types only. */
export declare const readableColumns: unique symbol

/** Function of a computed column at runtime, which receives the references to the columns of the table that the database has. */
export type ComputedFunction = (columns: object) => unknown

/**
 * Keys of a table: its primary key, or `undefined` without one, and its other unique keys.
 *
 * This type does not tell which keys a table has, such as for a table typed as `Table<Name, Columns>`; `TableKeys` does.
 */
export interface AnyTableKeys {
  readonly primaryKey: KeyColumns | undefined
  /** Unique keys, which hold for every record, apart from those that `isScopedKey` tells, which hold only among the records that are not deleted. */
  readonly unique: readonly KeyColumns[]
  // Optional, so that a type that drops it, such as `Pick` of the other members, still gives the keys of a table.
  /** Predicates of the partial unique indexes of keys of `unique`, as the options of the table declare them, or `undefined` without any. */
  readonly predicates?: readonly KeyPredicate[] | undefined
}

/** Keys of a table that its type tells: primary key `PrimaryKey`, or `undefined` without one, and each unique key of `UniqueKey`. */
export interface TableKeys<
  PrimaryKey extends KeyColumns | undefined,
  UniqueKey extends KeyColumns,
> extends AnyTableKeys {
  // The keys are typed only here, so that the intersection with `AnyTableKeys`, which the `this` types of query methods give, compares no tuples.
  // Invariant, as both parameters and the result, and required, so that no assignment gives a table more or fewer keys, which relations trust.
  readonly [keysType]: (
    primaryKey: PrimaryKey,
    unique: UniqueKey,
  ) => readonly [PrimaryKey, UniqueKey]
}

/** Kind of a source that `declareTable` or `declareView` declares. */
type DeclaredSourceKind = "table" | "view"

/**
 * Immutable descriptor of a source of rows that a query reads, a table, a view, or the rows of another query: physical name, PostgreSQL schema, columns, computed columns, keys, whether it holds at most one row, and the column that marks its deleted records.
 *
 * The rows of a query have the name of the table that it reads.
 * The same table or view can belong to several schemas.
 * Its object identity identifies it across schemas.
 */
export interface RowSource<
  Name extends string = string,
  Columns extends ColumnShape = ColumnShape,
  Keys extends AnyTableKeys = AnyTableKeys,
  Singleton extends boolean = boolean,
  SoftDelete extends string | undefined = string | undefined,
  SchemaName extends string | undefined = string | undefined,
  Computed extends ColumnShape = {},
> {
  readonly kind: DeclaredSourceKind | "query"
  readonly name: Name
  // A type parameter, so that types tell apart two tables of one name and the same columns in two PostgreSQL schemas, as a relation finds the key of its target by its type.
  /** PostgreSQL schema that the `schemaName` option of the declaration gives, or `undefined` for a table or view in that of the `Db`; `string | undefined` where the type of the table does not tell it. */
  readonly schemaName: SchemaName
  /** Columns by their keys: only those that the table or view has in the database, or the fields that the query of a source selects. */
  readonly columns: Columns
  /** Functions of the computed columns by their keys, as the `computed` option of `declareTable` gives them, or `undefined` without them. */
  readonly computed: Readonly<Record<string, ComputedFunction>> | undefined
  // One member of both, so that a union of tables keeps the computed columns of each with its columns.
  /** Columns and computed columns, which queries read by their keys; absent at runtime. */
  readonly [readableColumns]: Columns & Computed
  readonly keys: Keys
  /** Whether the table holds at most one row, as the `singleton` option of `declareTable` declares; `boolean` where the type of the table does not tell it. */
  readonly singleton: Singleton
  /** Key of the column that holds when a record was deleted, as the `softDelete` option of `declareTable` declares, or `undefined` for a table whose `delete` deletes the rows; `string | undefined` where the type of the table does not tell it. */
  readonly softDelete: SoftDelete
}

/** Descriptor of a writable table. */
export interface Table<
  Name extends string = string,
  Columns extends ColumnShape = ColumnShape,
  Keys extends AnyTableKeys = AnyTableKeys,
  Singleton extends boolean = boolean,
  SoftDelete extends string | undefined = string | undefined,
  SchemaName extends string | undefined = string | undefined,
  Computed extends ColumnShape = {},
> extends RowSource<Name, Columns, Keys, Singleton, SoftDelete, SchemaName, Computed> {
  readonly kind: "table"
}

/** Descriptor of an ordinary or materialized view for reading. */
export interface View<
  Name extends string = string,
  Columns extends ColumnShape = ColumnShape,
  SchemaName extends string | undefined = string | undefined,
> extends RowSource<Name, Columns, TableKeys<undefined, never>, false, undefined, SchemaName> {
  readonly kind: "view"
}

/** Table of any name, columns, and keys. */
export type AnyTable = Table<string, ColumnShape>

/** Source of rows that a query reads, of any name and columns: a table, a view, or the rows of another query. */
export type AnyRowSource = RowSource<string, ColumnShape>

/** Table or view of any name and columns, which `declareTable` or `declareView` declares; `Singleton` tells whether it holds at most one row. */
export interface AnyDeclaredSource<Singleton extends boolean = boolean> extends RowSource<
  string,
  ColumnShape,
  AnyTableKeys,
  Singleton
> {
  readonly kind: DeclaredSourceKind
}

/**
 * Immutable descriptor of the rows that a statement of SQL text names, such as those of a common table expression or a derived table, which `declareRows` returns: columns by their keys, without a name and without primary or unique keys.
 *
 * It is not a table or view: `rowsOf` gives it the name that the statement gives the rows, and a schema and `from` reject it.
 */
export interface DeclaredRows<Columns extends ColumnShape = ColumnShape> {
  readonly kind: "rows"
  readonly columns: Columns
}

/**
 * Options of `declareTable` over column keys `Column`: the keys of several columns, whose columns are listed in their order, whether the table holds at most one row, the column that marks its deleted records, its PostgreSQL schema, and its computed columns.
 *
 * The columns of the primary key are of `PrimaryKeyColumn`.
 */
export interface TableOptions<
  Column extends string = string,
  PrimaryKeyColumn extends string = Column,
> extends DeclarationOptions {
  /** Columns of a primary key of several columns; mark a primary key of one column with `primaryKey()`. */
  readonly primaryKey?: readonly [PrimaryKeyColumn, PrimaryKeyColumn, ...PrimaryKeyColumn[]]
  /**
   * Unique keys: a list of columns for each key of several columns; mark a key of one column with `unique()`.
   *
   * For a key whose unique index is partial, even of one column, give an object of its columns and the predicate of the index, such as `{ columns: ["formId", "userId"], where: { userId: notNull } }`.
   */
  readonly unique?: readonly (readonly [Column, Column, ...Column[]] | UniqueKeyOptions<Column>)[]
  /**
   * Whether the table holds at most one row, such as the settings of an application, which a unique index of `(true)` must guarantee.
   *
   * A query of the table starts as a query of that row, which resolves to `undefined` without it, and `upsert` inserts or updates it.
   */
  readonly singleton?: boolean
  /**
   * Nullable `timestamptz` column that holds when a record was deleted, and `NULL` for a record that is not deleted.
   *
   * The queries of the table and of the relations to it leave the deleted records out, unless `includeDeleted` or `onlyDeleted` is applied to them, and `delete` sets the column instead of deleting the rows, unless it takes `hard: true`.
   * The column has no default, of the database or of kern-orm.
   */
  readonly softDelete?: Column
  /**
   * Computed columns by their keys, which queries read as columns, such as `{ kind: event => event.details.getText("kind") }`.
   *
   * The function of each receives the references to the columns of the table and returns an expression with a type or a query of one value.
   *
   * A computed column is not in the database: `"*"` does not select it, and an insert and an update do not take it.
   * A query calls the function each time that it reads the column, and takes the expressions for the same value, so the function must return the same expression, with the same parameters, throughout one query.
   */
  readonly computed?: object
}

/** Option `computed` of a table of columns `C`, whose functions return the operands `Operands` by their keys. */
interface ComputedOption<C extends ColumnShape, Operands> {
  readonly computed?: {
    readonly [K in keyof Operands]: (columns: ColumnShapeRefs<C>) => Operands[K]
  }
}

// Not distributive, so that a union of options gives only the computed columns that each of them has.
/** Computed columns of a table of options `O` whose functions return `Operands`: those that the options are sure to have. */
type DefinedComputed<O, Operands> = [O] extends [{ readonly computed: infer Functions }]
  ? {
      readonly [
        K in keyof Functions & keyof Operands as {} extends Pick<Functions, K> ? never : K
      ]: ComputedColumn<Operands[K]>
    }
  : {}

/** Column of the values of operand `E`, an expression or a query of one value, without a key or a default. */
type ComputedColumn<E> = E extends TypedOperand
  ? Column<FieldColumnType<OperandValue<E>, OperandValueType<E>>, undefined, false>
  : never

/** Options of `createTableFactory`. */
export interface TableFactoryOptions {
  /** Returns the physical name of a column from its key, such as `toSnakeCase` does, for each column of a table or view that `columnName()` does not name in the declaration, and for each column of declared rows that has no name. */
  readonly columnName: (key: string) => string
}

/** Record of all columns that a table has in the database, as `select("*")` returns it. */
export type Selectable<T extends AnyRowSource> = {
  [K in keyof T["columns"]]: TypeOutput<T["columns"][K]["type"]>
}

// The columns are in both parts for a declared table, but code generic over the table can tell only `columns` in its constraint.
// Distributive, so that a union of tables keeps the columns of each apart.
/** Columns and computed columns of `T`, which queries read by their keys. */
export type ReadableColumns<T extends AnyRowSource> = T extends unknown
  ? T["columns"] & T[typeof readableColumns]
  : never

/** Keys of the columns and the computed columns of `T`. */
export type ReadableKey<T extends AnyRowSource> = keyof ReadableColumns<T>

/** Column or computed column of `T` under `K`. */
export type ReadableColumn<T extends AnyRowSource, K> = ReadableColumns<T>[K &
  keyof ReadableColumns<T>]

/** Record of the columns and the computed columns of `T`, of which a query selects those that it names. */
export type ReadableRecord<T extends AnyRowSource> = {
  // Mapping over keyof directly preserves named columns beside an index signature that absorbs their keys in ReadableKey<T>.
  // The declaration of a computed column is readonly, but its field in a result record is writable.
  -readonly [K in keyof ReadableColumns<T>]: TypeOutput<ReadableColumns<T>[K]["type"]>
}

/** Input values of the types of the columns. */
export type ColumnValues<T extends AnyRowSource> = {
  [K in keyof T["columns"]]: TypeInput<T["columns"][K]["type"]>
}

/** Operators of the expressions of a column of the database. */
export type ColumnOperators<T extends AnyRowSource, K extends keyof T["columns"]> = TypeOperators<
  T["columns"][K]["type"]
>

/**
 * Tells whether columns `Columns`, a union of column keys, are exactly a key of table `T`, primary or unique, in any order.
 *
 * It is `boolean` when the type of `T` does not tell its keys.
 * A union of tables, or of their keys, gives the union of their results.
 */
export type IsKey<T extends AnyRowSource, Columns> = T extends AnyRowSource
  ? KeysResult<T["keys"], Columns, "exact">
  : never

/** Tells whether columns `Columns`, a union of column keys, include a key of table `T`, primary or unique, as `IsKey` tells its results. */
export type ContainsKey<T extends AnyRowSource, Columns> = T extends AnyRowSource
  ? KeysResult<T["keys"], Columns, "included">
  : never

// Only a type with the required member of `TableKeys` tells the keys, so a type that drops it, such as `Pick` of `primaryKey` and `unique`, tells none.
/** Tells for each of keys `K` whether a key of them, primary or unique, matches columns `Columns` as `Match` tells: `"exact"` or `"included"`; `boolean` for keys whose type does not tell them. */
type KeysResult<K extends AnyTableKeys, Columns, Match> =
  K extends TableKeys<infer PrimaryKey, infer UniqueKey>
    ? [
        Match extends "exact"
          ? MatchingKey<NonNullable<PrimaryKey> | UniqueKey, Columns>
          : IncludedKey<NonNullable<PrimaryKey> | UniqueKey, Columns>,
      ] extends [never]
      ? false
      : true
    : boolean

/** Union of the primary key and the unique keys of keys `K` of a table, or `never` where the type of `K` does not tell them. */
export type KeyOf<K extends AnyTableKeys> =
  K extends TableKeys<infer PrimaryKey, infer UniqueKey>
    ? NonNullable<PrimaryKey> | UniqueKey
    : never

/** `true` for each key of `Key` whose columns are exactly `Columns`. */
type MatchingKey<Key, Columns> = Key extends KeyColumns
  ? [Key[number]] extends [Columns]
    ? [Columns] extends [Key[number]]
      ? true
      : never
    : never
  : never

/** `true` for each key of `Key` whose columns are among `Columns`. */
type IncludedKey<Key, Columns> = Key extends KeyColumns
  ? [Key[number]] extends [Columns]
    ? true
    : never
  : never

/** Column key of columns `C` as a string, as object keys are at runtime. */
type ColumnKey<C extends ColumnShape> = `${keyof C & (string | number)}`

/** Column key of columns `C` whose type does not accept `null`, as a string like `ColumnKey`. */
type NonNullableColumnKey<C extends ColumnShape> = {
  [K in keyof C]: null extends ColumnTypesOf<C[K]["type"]>["storage"]
    ? never
    : `${K & (string | number)}`
}[keyof C]

// The keys `K` are inferred apart from the options `O`, so that a function that is generic over the options can declare a table unless its options may name an unsuitable column.
// Checking the named column costs fewer instantiations than constraining the option to the suitable ones: contributing/decisions/mutations/soft-delete.md
/** Options `O` of a table of columns `C`, whose column `K` of `softDelete` must be nullable and have no default of inserts. */
interface SoftDeleteOption<C extends ColumnShape, O, K> {
  readonly softDelete?: K &
    ([UnsuitableSoftDeleteKey<C, K>] extends [never]
      ? unknown
      : [Extract<O, { readonly softDelete: string | undefined }>] extends [never]
        ? unknown
        : SoftDeleteColumnRequired)
}

/** Those of the keys `K` whose column cannot mark the deleted records, or `never` when `K` is `string`, as of options without `softDelete`. */
type UnsuitableSoftDeleteKey<C extends ColumnShape, K> = K extends keyof C
  ? string extends K
    ? never
    : null extends ColumnTypesOf<C[K]["type"]>["storage"]
      ? [C[K][typeof columnDefault]] extends [true]
        ? K
        : never
      : K
  : never

/** Type that the options of a table are checked against for a column of `softDelete` that cannot mark deleted records, naming the reason. */
export interface SoftDeleteColumnRequired {
  readonly "the softDelete column must be nullable, without a default": never
}

/** Column key of columns `C`, as a string like `ColumnKey`, whose column forms a key of kind `Kind` alone, as `KnownKeyKind` tells. */
type KeyedColumn<C extends ColumnShape, Kind> = {
  [K in keyof C]: KnownKeyKind<C[K]["attributes"]["keyKind"]> extends Kind
    ? `${K & (string | number)}`
    : never
}[keyof C]

/** Kind `Kind` of the key that a column forms alone, or `"unknown"` where the type of the column does not tell it. */
type KnownKeyKind<Kind> = [Kind] extends [undefined]
  ? undefined
  : [Kind] extends ["primaryKey"]
    ? "primaryKey"
    : [Kind] extends ["unique"]
      ? "unique"
      : "unknown"

/** Column keys that the primary key in the options of a table of columns `C` may list: none when a column is marked with `primaryKey()`. */
type PrimaryKeyOption<C extends ColumnShape> = [KeyedColumn<C, "primaryKey">] extends [never]
  ? NonNullableColumnKey<C>
  : never

/**
 * Keys of a table of columns `C` and options `O`, as `declareTable` declares them, or `AnyTableKeys` where the types do not tell them.
 *
 * The types do not tell them for a column whose type does not tell its key, such as `Column<T>`, for several columns marked with `primaryKey()`, which `declareTable` rejects, and for options whose keys are not tuples of single column keys, such as a variable of type `TableOptions` or a union in a key or in the list of unique keys.
 * A union of options, which may include `undefined`, gives the union of their keys.
 */
type DefinedKeys<C extends ColumnShape, O> = O extends unknown
  ? [KeyedColumn<C, "unknown">] extends [never]
    ? true extends IsUnion<KeyedColumn<C, "primaryKey">>
      ? AnyTableKeys
      : KeysOf<C, OptionPrimaryKey<O>, OptionUniqueKey<O>>
    : AnyTableKeys
  : never

/** Keys of a table of columns `C` with primary key `PrimaryKey` and unique keys `UniqueKey` of its options, which are `"unknown"` where their types do not tell them. */
type KeysOf<C extends ColumnShape, PrimaryKey, UniqueKey> = "unknown" extends PrimaryKey | UniqueKey
  ? AnyTableKeys
  : KnownKeysOf<DefinedPrimaryKey<C, PrimaryKey>, DefinedUniqueKey<C, UniqueKey>>

// TypeScript defers a reference to `TableKeys` or a tuple whose arguments are aliases or conditional types, or that is the whole body of an alias, and `infer` leaves a type parameter for `never`; each makes the type of a table generic, which TypeScript instantiates again with every mapper, such as on each `$execute`.
/** Keys that a table type tells, with its primary key and unique keys computed before they become arguments of `TableKeys`. */
type KnownKeysOf<PrimaryKey extends KeyColumns | undefined, UniqueKey extends KeyColumns> = [
  PrimaryKey,
] extends [unknown]
  ? TableKeys<PrimaryKey, UniqueKey>
  : never

/** Primary key of a table of columns `C`: `PrimaryKey` of its options, or of the column marked with `primaryKey()`, or `undefined`. */
type DefinedPrimaryKey<C extends ColumnShape, PrimaryKey> = PrimaryKey extends KeyColumns
  ? PrimaryKey
  : [KeyedColumn<C, "primaryKey">] extends [never]
    ? undefined
    : SingleColumnKey<KeyedColumn<C, "primaryKey">>

/** Unique key of a table of columns `C`: `UniqueKey` of its options, or of a column marked with `unique()`. */
type DefinedUniqueKey<C extends ColumnShape, UniqueKey> =
  | Extract<UniqueKey, KeyColumns>
  | SingleColumnKey<KeyedColumn<C, "unique">>

// Distributive, so that a union of options of different values, such as `{ singleton: true } | undefined`, gives `boolean`.
/** Whether a table of options `O` holds at most one row: `true` or `false` of their `singleton`, `false` without it, or `boolean` where its type does not tell it. */
type DefinedSingleton<O> = O extends unknown
  ? [O["singleton" & keyof O]] extends [false | undefined]
    ? false
    : [O["singleton" & keyof O]] extends [true]
      ? true
      : boolean
  : never

// Distributive, so that a union of options, such as `{ softDelete: "deletedAt" } | undefined`, gives the union of their columns and `undefined`.
/** Key of the column that marks the deleted records of a table of options `O`: that of their `softDelete`, or `undefined` without it. */
type DefinedSoftDelete<O> = O extends unknown
  ? [O["softDelete" & keyof O]] extends [never]
    ? undefined
    : Extract<O["softDelete" & keyof O], string | undefined>
  : never

// Distributive, as `DefinedSoftDelete`.
/** PostgreSQL schema that options `O` of a declaration name, or `undefined` without one. */
type DefinedSchemaName<O> = O extends unknown
  ? [O["schemaName" & keyof O]] extends [never]
    ? undefined
    : Extract<O["schemaName" & keyof O], string | undefined>
  : never

/** Key of each single column of `K`. */
type SingleColumnKey<K> = K extends string ? readonly [K] : never

// TypeScript adds a member of type `undefined` to an object literal of a union that lacks it, so such a member is absent.
/** Primary key in options `O`: `undefined` without one, or `"unknown"` where its type does not tell it. */
type OptionPrimaryKey<O> = [O["primaryKey" & keyof O]] extends [undefined]
  ? undefined
  : O extends { readonly primaryKey: infer Key }
    ? IsExactKey<Key> extends true
      ? Key
      : "unknown"
    : "unknown"

/** Unique key in options `O`, `never` without them, or `"unknown"` where their type does not tell them. */
type OptionUniqueKey<O> = [O["unique" & keyof O]] extends [undefined]
  ? never
  : O extends { readonly unique: infer Keys extends readonly unknown[] }
    ? true extends IsUnion<Keys>
      ? "unknown"
      : number extends Keys["length"]
        ? "unknown"
        : true extends {
              [I in keyof Keys]: IsExactKey<ListedColumns<Keys[I]>> extends true ? false : true
            }[number]
          ? "unknown"
          : ListedColumns<Keys[number]>
    : "unknown"

// Distributive, so that a union of objects gives the union of their columns, which `IsExactKey` rejects.
/** Columns of a unique key `Key` of the options: those of an object of `columns` and `where`, or the list itself. */
type ListedColumns<Key> = Key extends { readonly columns: infer Columns } ? Columns : Key

/** Tells whether key `K` is one tuple of fixed length with one column key in each position, rather than a union. */
export type IsExactKey<K> =
  true extends IsUnion<K>
    ? false
    : K extends readonly unknown[]
      ? number extends K["length"]
        ? false
        : true extends { [I in keyof K]: IsUnion<K[I]> }[number]
          ? false
          : true
      : false

// The schema is inferred from its option rather than from the type of the options, so that a literal with an option of tables, such as `softDelete`, is rejected.
/**
 * Declares an ordinary or materialized PostgreSQL view for read queries.
 * View columns follow the same naming rules as table columns.
 * Use `createTableFactory` to share a column naming convention with tables, or `columnName()` to specify a physical name.
 * View columns cannot declare keys or defaults.
 * `options` name the PostgreSQL schema of a view outside that of the `Db`.
 */
export function declareView<
  Name extends string,
  Definitions extends Record<string, AnyType | Column<AnyType, undefined, false>>,
  const SchemaName extends string | undefined,
>(
  name: Name,
  definitions: Definitions,
  options: { readonly schemaName: SchemaName },
): View<Name, ToColumns<Definitions>, SchemaName>
/**
 * Declares an ordinary or materialized PostgreSQL view for read queries.
 * View columns follow the same naming rules as table columns.
 * Use `createTableFactory` to share a column naming convention with tables, or `columnName()` to specify a physical name.
 * View columns cannot declare keys or defaults.
 * `options` name the PostgreSQL schema of a view outside that of the `Db`.
 */
export function declareView<
  Name extends string,
  Definitions extends Record<string, AnyType | Column<AnyType, undefined, false>>,
  const SchemaName extends string | undefined = undefined,
>(
  name: Name,
  definitions: Definitions,
  options?: { readonly schemaName?: SchemaName },
): View<Name, ToColumns<Definitions>, SchemaName | undefined>
export function declareView(
  name: string,
  definitions: ColumnDefinitions,
  options?: DeclarationOptions,
): AnyRowSource {
  return createRowSource("view", name, definitions, options, undefined)
}

/**
 * Declares a table; a type becomes a column without a key or a default.
 *
 * A column is named by its key, or by the naming convention of `createTableFactory`, unless `columnName()` names it.
 * A column of another declared table or view, such as `form.columns.id`, is named in the same way and does not keep its name there.
 * A key of one column is marked on its column.
 */
export function declareTable<Name extends string, Definitions extends ColumnDefinitions>(
  name: Name,
  definitions: Definitions,
): Table<
  Name,
  ToColumns<Definitions>,
  DefinedKeys<ToColumns<Definitions>, undefined>,
  false,
  undefined,
  undefined
>
// A required parameter, rather than an optional one, keeps `undefined` of an argument such as `flag ? options : undefined` in `Options`, so that its keys are not taken for certain.
/**
 * Declares a table; a type becomes a column without a key or a default.
 *
 * A column is named by its key, or by the naming convention of `createTableFactory`, unless `columnName()` names it.
 * A column of another declared table or view, such as `form.columns.id`, is named in the same way and does not keep its name there.
 * A key of one column is marked on its column, and `options` list the keys of several columns and the keys whose unique indexes are partial, tell whether the table holds at most one row, name the column that marks its deleted records and the PostgreSQL schema of a table outside that of the `Db`, and define computed columns.
 */
export function declareTable<
  Name extends string,
  Definitions extends ColumnDefinitions,
  const Options extends
    | TableOptions<ColumnKey<ToColumns<Definitions>>, PrimaryKeyOption<ToColumns<Definitions>>>
    | undefined,
  const K extends string = Extract<DefinedSoftDelete<Options>, string>,
  Operands extends Record<string, TypedOperand> = {},
>(
  name: Name,
  definitions: Definitions,
  options: Options &
    (
      | (SoftDeleteOption<ToColumns<Definitions>, Options, K> &
          ComputedOption<ToColumns<Definitions>, Operands>)
      | undefined
    ),
): Table<
  Name,
  ToColumns<Definitions>,
  DefinedKeys<ToColumns<Definitions>, Options>,
  DefinedSingleton<Options>,
  DefinedSoftDelete<Options>,
  DefinedSchemaName<Options>,
  DefinedComputed<Options, Operands>
>
export function declareTable(
  name: string,
  definitions: ColumnDefinitions,
  options?: TableOptions,
): AnyDeclaredSource {
  return createRowSource("table", name, definitions, options, undefined)
}

/**
 * Declares the rows that a statement of SQL text names, such as those of a common table expression or a derived table, for `rowsOf`, which gives them their name in the statement and references to their columns.
 *
 * A type becomes a column, and a column loses its key and default, which such rows do not have.
 * A column that has a physical name keeps it, such as a column of a declared table, `job.columns.runAt`, or of other declared rows, and one of `columnName()`; any other column is named by its key, or by the naming convention of `createTableFactory`.
 * The declaration states the columns that the statement is expected to give the rows: nothing checks it against the SQL text.
 */
export function declareRows<Definitions extends ColumnDefinitions>(
  definitions: Definitions,
): DeclaredRows<ToRowColumns<Definitions>>
export function declareRows(definitions: ColumnDefinitions): DeclaredRows {
  return createDeclaredRows(definitions, undefined)
}

/**
 * Tells whether `value` is a table or a view, by its kind, which no declared rows, sequence, schema, query, or source of SQL text has.
 *
 * It tells a value of code without types from those, not a well-formed declaration: it reads nothing else of the value.
 */
export function isDeclaredSource(value: unknown): value is AnyDeclaredSource {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "table" || value.kind === "view")
  )
}

/** Tells whether `value` is rows of `declareRows`, by their kind, which no table, view, schema, or query has. */
export function isDeclaredRows(value: unknown): value is DeclaredRows {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "rows"
}

/** Creates declaration functions of tables, views, and rows that share the column naming convention in `factoryOptions`. */
export function createTableFactory(factoryOptions: TableFactoryOptions): {
  declareTable: typeof declareTable
  declareView: typeof declareView
  declareRows: typeof declareRows
} {
  const deriveColumnName = factoryOptions.columnName
  if (typeof deriveColumnName !== "function") {
    throw new TypeError("The columnName option of createTableFactory must be a function")
  }
  return {
    declareTable: ((name: string, definitions: ColumnDefinitions, options?: TableOptions) =>
      createRowSource(
        "table",
        name,
        definitions,
        options,
        deriveColumnName,
      )) as typeof declareTable,
    declareView: ((name: string, definitions: ColumnDefinitions, options?: DeclarationOptions) =>
      createRowSource("view", name, definitions, options, deriveColumnName)) as typeof declareView,
    declareRows: ((definitions: ColumnDefinitions) =>
      createDeclaredRows(definitions, deriveColumnName)) as typeof declareRows,
  }
}

const tableOptions = {
  schemaName: true,
  primaryKey: true,
  unique: true,
  singleton: true,
  softDelete: true,
  computed: true,
} satisfies KnownOptions<TableOptions>

const optionsByKind = {
  table: tableOptions,
  view: declarationOptions,
} satisfies Record<DeclaredSourceKind, KnownOptions>

/** Creates a table or view descriptor, naming its columns by their keys or by `deriveColumnName` unless `columnName` names them, and rejecting a name that PostgreSQL would truncate, keys and defaults on view columns, and an unknown option, also one of a table for a view, which takes only the options of `DeclarationOptions`. */
function createRowSource(
  kind: DeclaredSourceKind,
  name: string,
  definitions: ColumnDefinitions,
  options: TableOptions | undefined,
  deriveColumnName: ((key: string) => string) | undefined,
): AnyDeclaredSource {
  rejectUnknownOptions(`${kind} "${name}"`, options, optionsByKind[kind])
  // The check reads only own keys, and types accept an object that inherits an option of tables.
  const optionsOfTable = kind === "table" ? options : undefined
  checkIdentifierLength(`a ${kind}`, name)
  const schemaName = getDeclaredSchemaName(`${kind} "${name}"`, options)
  const columns = createColumns(kind, `${kind} "${name}"`, definitions, deriveColumnName)
  const singleton = optionsOfTable?.singleton
  if (singleton !== undefined && typeof singleton !== "boolean") {
    throw new TypeError(`The singleton option of table "${name}" must be a boolean`)
  }
  const softDelete = optionsOfTable?.softDelete
  if (softDelete !== undefined) {
    checkSoftDelete(name, columns, softDelete)
    if (singleton === true) {
      throw new Error(`Singleton table "${name}" cannot have the softDelete option`)
    }
  }
  return Object.freeze({
    kind,
    name,
    schemaName,
    columns: Object.freeze(columns),
    computed: defineComputed(name, columns, optionsOfTable?.computed),
    keys: defineKeys(name, columns, optionsOfTable, softDelete),
    singleton: singleton === true,
    softDelete,
  }) as AnyDeclaredSource
}

/**
 * Returns the functions of the computed columns of table `name` of `columns` from the `computed` option, frozen, or `undefined` without any.
 *
 * It rejects a value other than a function, the key of a column, a key that starts with `$`, and the keys `*` and `__proto__`.
 * It calls no function, since one may read a table of a module that is still loading.
 */
function defineComputed(
  name: string,
  columns: ColumnShape,
  computed: unknown,
): Readonly<Record<string, ComputedFunction>> | undefined {
  if (computed === undefined) {
    return undefined
  }
  if (typeof computed !== "object" || computed === null || Array.isArray(computed)) {
    throw new TypeError(
      `The computed option of table "${name}" must be an object of functions by the keys of the computed columns`,
    )
  }
  const functions: Record<string, ComputedFunction> = {}
  const entries = Object.entries(computed)
  for (const [key, compute] of entries) {
    const subject = `Computed column "${key}" of table "${name}"`
    if (key.startsWith("$")) {
      throw new Error(`${subject} must not start with "$"`)
    }
    // `select` takes `"*"` for the columns of the database.
    if (key === "*" || !isRecordKey(key)) {
      throw new Error(`${subject} is not allowed; use another key`)
    }
    if (Object.hasOwn(columns, key)) {
      throw new Error(`${subject} has the key of a column of the table`)
    }
    if (typeof compute !== "function") {
      throw new TypeError(
        `${subject} must be a function that receives the columns and returns an expression`,
      )
    }
    functions[key] = compute as ComputedFunction
  }
  return entries.length === 0 ? undefined : Object.freeze(functions)
}

/** Creates the descriptor of declared rows, whose columns keep the physical names they have and take the others from their keys or from `deriveColumnName`. */
function createDeclaredRows(
  definitions: ColumnDefinitions,
  deriveColumnName: ((key: string) => string) | undefined,
): DeclaredRows {
  const columns = createColumns("rows", "declared rows", definitions, deriveColumnName)
  return Object.freeze({ kind: "rows", columns: Object.freeze(columns) })
}

/**
 * Creates the columns of a declaration of `kind` from its column definitions, named as `nameColumns` names them; `subject` names the declaration in errors, such as `table "form"`.
 *
 * It rejects a key that starts with `$` or is `__proto__`, the key `*` in a table or a view, a definition that is neither a type nor a column, and a key or a default on a column of a view.
 */
function createColumns(
  kind: DeclarationKind,
  subject: string,
  definitions: ColumnDefinitions,
  deriveColumnName: ((key: string) => string) | undefined,
): ColumnShape {
  const columns: ColumnShape = {}
  for (const [key, definition] of Object.entries(definitions)) {
    if (key.startsWith("$")) {
      throw new Error(`Column key "${key}" of ${subject} must not start with "$"`)
    }
    // `select` takes `"*"` for all columns; SQL text reads declared rows without it.
    if ((key === "*" && kind !== "rows") || !isRecordKey(key)) {
      throw new Error(`Column key "${key}" of ${subject} is not allowed; use columnName("${key}")`)
    }
    const column = toColumn(definition)
    if (!column) {
      const rejected = describeRejectedDbType(definition)
      throw new TypeError(
        `Column "${key}" of ${subject} must be a type of kern-orm or a column${rejected ? `, not ${rejected}` : ""}`,
      )
    }
    if (kind === "view") {
      const { keyKind, hasDefault, default: defaultValue, defaultOnUpdate } = column.attributes
      if (
        keyKind !== undefined ||
        hasDefault ||
        defaultValue !== undefined ||
        defaultOnUpdate !== undefined
      ) {
        throw new Error(`Column "${key}" of ${subject} cannot declare a key or a default`)
      }
    }
    columns[key] = column
  }
  nameColumns(kind, subject, columns, deriveColumnName)
  return columns
}

/**
 * Gives each column of a declaration of `kind` its physical name, recorded as a name of a declaration, without changing a column definition that it takes; `subject` names the declaration in errors.
 *
 * A column of a table or view keeps a name that `columnName` gives it for this declaration, and takes any other name from its key, also a column of another declaration, whatever its physical name there.
 * A column of declared rows keeps any name that it has, also one of another declaration, takes a name from its key only without one, and loses its key and defaults.
 * A name from a key is the key itself without `deriveColumnName`, and otherwise what `deriveColumnName`, which an application gives, returns for the key; it is called once for each such column.
 * It rejects a result of `deriveColumnName` that is not a non-empty string, and one that another column has as its name, since two keys would silently read one column.
 * It also rejects a name that PostgreSQL would truncate, wherever it comes from.
 * Two columns may have one name that `deriveColumnName` returned for neither: names that the columns keep, and such a name that is the key of another column of a declaration without `deriveColumnName`.
 */
function nameColumns(
  kind: DeclarationKind,
  subject: string,
  columns: ColumnShape,
  deriveColumnName: ((key: string) => string) | undefined,
): void {
  const keys = Object.keys(columns)
  const derivedKeys: string[] = []
  for (const key of keys) {
    const column = columns[key]!
    const { attributes } = column
    let columnName = key
    if (attributes.name !== undefined && (kind === "rows" || !attributes.nameDeclared)) {
      columnName = attributes.name
    } else if (deriveColumnName !== undefined) {
      columnName = deriveColumnName(key)
      if (typeof columnName !== "string" || columnName === "") {
        throw new TypeError(
          `The name derived for column "${key}" of ${subject} must be a non-empty string`,
        )
      }
      derivedKeys.push(key)
    }
    checkIdentifierLength(`column "${key}" of ${subject}`, columnName)
    if (kind === "rows") {
      columns[key] = new Column(column.type, {
        name: columnName,
        nameDeclared: true,
        keyKind: undefined,
        hasDefault: false,
        default: undefined,
        defaultOnUpdate: undefined,
      })
    } else if (attributes.name !== columnName || !attributes.nameDeclared) {
      // A name of `columnName` is also recorded as a name of the declaration, though the name itself stays, so that a table or view that reuses the column replaces it.
      columns[key] = new Column(column.type, {
        ...attributes,
        name: columnName,
        nameDeclared: true,
      })
    }
  }
  for (const key of derivedKeys) {
    const columnName = columns[key]!.attributes.name
    for (const other of keys) {
      if (other !== key && columns[other]!.attributes.name === columnName) {
        throw new Error(
          `Columns "${key}" and "${other}" of ${subject} have one physical name "${columnName}"; set another name with columnName()`,
        )
      }
    }
  }
}

/** Kind of a declaration of columns: a table, a view, or rows of SQL text. */
type DeclarationKind = DeclaredSourceKind | DeclaredRows["kind"]

/**
 * Defines the keys of table `name` of `columns`, whose deleted records `softDelete` marks, from the keys marked on the columns and those of `options`.
 *
 * The unique keys are those of the columns in their order, followed by those of the options.
 * It rejects a primary key declared twice, a key that the options list with fewer than two columns, a predicate that `createKeyPredicate` rejects, an unknown column or a column listed twice in such a key, a nullable column of the primary key, and two keys of the same columns.
 */
function defineKeys(
  name: string,
  columns: ColumnShape,
  options: TableOptions | undefined,
  softDelete: string | undefined,
): AnyTableKeys {
  let primaryKey: KeyColumns | undefined
  const unique: KeyColumns[] = []
  const predicates: KeyPredicate[] = []
  for (const key of Object.keys(columns)) {
    const keyKind = columns[key]!.attributes.keyKind
    if (keyKind === "primaryKey") {
      if (primaryKey !== undefined) {
        throw new Error(
          `Table "${name}" marks columns "${primaryKey[0]}" and "${key}" with primaryKey(); list the columns of a primary key of several columns in the options`,
        )
      }
      primaryKey = Object.freeze([key] as const)
    } else if (keyKind === "unique") {
      unique.push(Object.freeze([key] as const))
    }
  }
  if (options?.primaryKey !== undefined) {
    if (primaryKey !== undefined) {
      throw new Error(
        `Table "${name}" declares its primary key both on column "${primaryKey[0]}" and in the options`,
      )
    }
    primaryKey = toKeyColumns(name, columns, options.primaryKey)
  }
  if (options?.unique !== undefined) {
    if (!Array.isArray(options.unique)) {
      throw new TypeError(`Unique keys in the options of table "${name}" must be an array`)
    }
    for (const key of options.unique as readonly unknown[]) {
      if (Array.isArray(key)) {
        unique.push(toKeyColumns(name, columns, key))
        continue
      }
      checkUniqueKeyOptions(name, key)
      const keyColumns = toKeyColumns(name, columns, key.columns, 1)
      unique.push(keyColumns)
      predicates.push(createKeyPredicate(name, columns, keyColumns, key.where, softDelete))
    }
  }
  for (const key of primaryKey ?? []) {
    if (columns[key]!.type.isNullable) {
      throw new Error(`Primary key column "${key}" of table "${name}" must not be nullable`)
    }
  }
  const keys = primaryKey === undefined ? unique : [primaryKey, ...unique]
  for (let index = 1; index < keys.length; index++) {
    for (let other = 0; other < index; other++) {
      if (hasSameColumns(keys[index]!, keys[other]!)) {
        throw new Error(
          `Table "${name}" declares the key of columns ${keys[index]!.map(key => `"${key}"`).join(", ")} twice`,
        )
      }
    }
  }
  return Object.freeze({
    primaryKey,
    unique: Object.freeze(unique),
    predicates: predicates.length === 0 ? undefined : Object.freeze(predicates),
  })
}

/** Returns the column keys of a key of at least `minimum` columns from the options of table `name`, frozen, rejecting what `defineKeys` rejects in such a key. */
function toKeyColumns(
  name: string,
  columns: ColumnShape,
  key: unknown,
  minimum: 1 | 2 = 2,
): KeyColumns {
  if (!Array.isArray(key) || key.length < minimum) {
    throw new Error(
      minimum === 1
        ? `columns of a unique key in the options of table "${name}" must list at least one column`
        : `A key in the options of table "${name}" must be a list of at least two columns; mark a key of one column with primaryKey() or unique()`,
    )
  }
  for (let index = 0; index < key.length; index++) {
    const column: unknown = key[index]
    if (typeof column !== "string" || !Object.hasOwn(columns, column)) {
      throw new Error(`A key in the options of table "${name}" lists unknown column "${column}"`)
    }
    if (key.indexOf(column) !== index) {
      throw new Error(`A key in the options of table "${name}" lists column "${column}" twice`)
    }
  }
  return Object.freeze(key.slice()) as unknown as KeyColumns
}

/** Tells whether keys `key` and `other` have the same columns, in any order; neither lists a column twice. */
function hasSameColumns(key: readonly string[], other: readonly string[]): boolean {
  return key.length === other.length && key.every(column => other.includes(column))
}

/** Finds the column of `table` under `key`, ignoring properties inherited from the object prototype, such as `toString`. */
export function findColumn(table: AnyRowSource, key: string): AnyColumn | undefined {
  return isColumnKey(table, key) ? table.columns[key] : undefined
}

/** Tells whether `key` is that of a column of `table`, or of a field among `unreadable` of a union, which `findColumn` throws for. */
export function isColumnKey(table: AnyRowSource, key: string): boolean {
  return Object.hasOwn(table.columns, key)
}

/** Tells whether `key` is that of a computed column of `table`. */
export function isComputedKey({ computed }: AnyRowSource, key: string): boolean {
  return computed !== undefined && Object.hasOwn(computed, key)
}

/** Tells whether `key` is that of a column of `table`, as `isColumnKey` tells, or of a computed column. */
export function isColumnOrComputedKey(table: AnyRowSource, key: string): boolean {
  return isColumnKey(table, key) || isComputedKey(table, key)
}

/** Tells whether the columns of `table` under `columns` are exactly a key of it, primary or unique, in any order, as `IsKey` does in types. */
export function isKey(table: AnyRowSource, columns: readonly string[]): boolean {
  return findKey(table, columns) !== undefined
}

/** Returns the key of `table`, primary or unique, whose columns are exactly those under `columns` in any order, as `isKey` tells, or `undefined`. */
export function findKey(table: AnyRowSource, columns: readonly string[]): KeyColumns | undefined {
  const listed = new Set(columns)
  const isListed = (key: KeyColumns) => key.length === listed.size && isKeyAmong(key, listed)
  const { primaryKey, unique } = table.keys
  return primaryKey !== undefined && isListed(primaryKey) ? primaryKey : unique.find(isListed)
}

/** Returns the tests of the declared predicate of `key` of `table` by the keys of their columns, or `undefined` for a key without a predicate. */
export function findKeyTests(table: AnyRowSource, key: readonly string[]): KeyTests | undefined {
  return table.keys.predicates?.find(predicate => hasSameColumns(predicate.key, key))?.tests
}

/** Tells whether `key` of `table` is scoped: unique only within the default scope of the table, among the records that are not deleted, as its declared predicate tells. */
export function isScopedKey(table: AnyRowSource, key: readonly string[]): boolean {
  const { softDelete } = table
  // A test by `notNull` is of a key that has the column, which tells deleted records apart.
  return softDelete !== undefined && findKeyTests(table, key)?.[softDelete] === null
}

/** Returns the key that makes the columns of `table` under `columns`, which include a key, identify one record only among those that are not deleted, or `undefined` when another key among them identifies it among all records. */
export function findScopedKeyDependency(
  table: AnyRowSource,
  columns: readonly string[],
): KeyColumns | undefined {
  const listed = new Set(columns)
  let scopedKey: KeyColumns | undefined
  const identifies = someKey(table, key => {
    if (!isKeyAmong(key, listed)) {
      return false
    }
    if (!isScopedKey(table, key)) {
      return true
    }
    scopedKey ??= key
    return false
  })
  return identifies ? undefined : scopedKey
}

/** Tells whether the columns of `table` under `columns` include a key of it, primary or unique, as `ContainsKey` does in types. */
export function containsKey(table: AnyRowSource, columns: readonly string[]): boolean {
  const listed = new Set(columns)
  return someKey(table, key => isKeyAmong(key, listed))
}

/** Tells whether `predicate` holds for a key of `table`, primary or unique. */
function someKey(table: AnyRowSource, predicate: (key: KeyColumns) => boolean): boolean {
  const { primaryKey, unique } = table.keys
  return (primaryKey !== undefined && predicate(primaryKey)) || unique.some(predicate)
}

/** Tells whether every column of `key` is in `columns`. */
function isKeyAmong(key: KeyColumns, columns: ReadonlySet<string>): boolean {
  return key.every(column => columns.has(column))
}

/** Returns the column of `table` under `key` as `findColumn` finds it, rejecting a key that is not a column. */
export function requireColumn(table: AnyRowSource, key: string): AnyColumn {
  const column = findColumn(table, key)
  if (!column) {
    throw createUnknownColumnError(table, key)
  }
  return column
}

/** Creates the error of a key that is not a column of `table`. */
export function createUnknownColumnError(table: AnyRowSource, key: string): Error {
  return new Error(`Unknown column "${key}" of ${table.kind} "${table.name}"`)
}

/** Creates a column from a column definition, or returns `undefined` for a value that is neither a type nor a column. */
function toColumn(definition: unknown): AnyColumn | undefined {
  if (definition instanceof Column) {
    return definition
  }
  return isType(definition) ? new Column(definition, noColumnAttributes) : undefined
}
