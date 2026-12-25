// Types of the options of reorder.

import type {
  AnyTable,
  AnyType,
  EqualityOperators,
  PrimaryKeyColumn,
  PrimaryKeyValues,
  TypeInput,
  TypeOperators,
  TypeOutput,
} from "kern-orm"

/** Options of `reorder`: the primary key of the record to move, the sort column, an optional target group, and its destination, exactly one of `index`, `after`, and `before`. */
export type ReorderOptions<T extends AnyTable, K extends string> = ReorderRecord<T, K> &
  (ReorderToIndex | ReorderAfter<T> | ReorderBefore<T>)

/** Options of `reorder` that choose the record to move and the sort column. */
interface ReorderRecord<T extends AnyTable, K extends string> {
  /** Value of the primary key of the record to move, whatever its column is named. */
  readonly id: RecordId<T>
  /** Key of the sort column: a non-nullable column of `smallint`, `integer`, or `bigint` outside the primary key and without a transform of its values. */
  readonly column: K & SortColumnCheck<T, K>
  /** Column values that select the target list within the query and are assigned to a record entering it. */
  readonly group?: ReorderGroup<T, NoInfer<K>>
}

// TypeScript infers the parameter of a union of functions as the intersection of theirs.
/** Values that `C`, the type of a column, encodes; of a union, such as of the columns of a table chosen by a condition, those that every type encodes. */
type InputOfEach<C extends AnyType> = [
  C extends unknown ? (value: TypeInput<C>) => void : never,
] extends [(value: infer V) => void]
  ? V
  : never

/** Values that can both select a group by equality and assign the moved record to it. */
type GroupValues<T extends AnyTable, K extends string> = {
  readonly [
    C in Exclude<keyof T["columns"] & string, K | PrimaryKeyColumn<T>> as TypeOperators<
      T["columns"][C]["type"]
    > extends { eq: EqualityOperators["eq"] }
      ? C
      : never
  ]: Exclude<InputOfEach<T["columns"][C]["type"]>, undefined>
}

/** Type of `group` with at least one key of `GroupValues`, excluding the primary key and sort column even in a variable with extra keys. */
type ReorderGroup<T extends AnyTable, K extends string, V = GroupValues<T, K>> = Partial<V> &
  { [C in keyof V]: Pick<V, C> }[keyof V] & {
    readonly [C in K | PrimaryKeyColumn<T>]?: NotAGroupColumn
  }

/** Type that a key of `group` is checked against when it is the primary key or the sort column. */
export interface NotAGroupColumn {
  readonly "group cannot include the primary key or the sort column": never
}

/** Destination of `reorder` as an index in the resulting order. */
interface ReorderToIndex {
  /** Index of the record in the resulting order of the target list from 0, a non-negative safe integer; one past the last record or more moves it to the end. */
  readonly index: number
  // `undefined` counts as a missing destination, as at runtime, also under `exactOptionalPropertyTypes`.
  readonly after?: NotTheOnlyDestination | undefined
  readonly before?: NotTheOnlyDestination | undefined
}

/** Destination of `reorder` right after another record of the target list. */
interface ReorderAfter<T extends AnyTable> {
  /** Value of the primary key of the record of the target list that the record goes right after, or `null` to move it to the start. */
  readonly after: RecordId<T> | null
  readonly index?: NotTheOnlyDestination | undefined
  readonly before?: NotTheOnlyDestination | undefined
}

/** Destination of `reorder` right before another record of the target list. */
interface ReorderBefore<T extends AnyTable> {
  /** Value of the primary key of the record of the target list that the record goes right before, or `null` to move it to the end. */
  readonly before: RecordId<T> | null
  readonly index?: NotTheOnlyDestination | undefined
  readonly after?: NotTheOnlyDestination | undefined
}

/** Type that `index`, `after`, or `before` is checked against when the options give another one of them. */
export interface NotTheOnlyDestination {
  readonly "reorder takes exactly one of index, after, and before": never
}

/** Keys of the columns of table `T` that can be the sort column of `reorder`: columns of integers that are not nullable and not in the primary key. */
export type SortColumnKey<T extends AnyTable> = Exclude<
  {
    [K in keyof T["columns"] & string]: IsSortType<T["columns"][K]["type"]> extends true ? K : never
  }[keyof T["columns"] & string],
  PrimaryKeyColumn<T>
>

// Integer types have the exact arithmetic of `mod`, which floating-point types lack, and decode to numbers or bigints, unlike `numeric`, which decodes to strings.
/** Tells whether type `Ty` can sort records: its values are integers without `NULL`. */
type IsSortType<Ty extends AnyType> =
  null extends TypeOutput<Ty>
    ? false
    : [TypeOutput<Ty>] extends [number | bigint]
      ? "mod" extends keyof TypeOperators<Ty>
        ? true
        : false
      : false

/** Check of key `K` of `column`, which rejects it unless it is a key of `SortColumnKey`. */
type SortColumnCheck<T extends AnyTable, K extends string> = [K] extends [SortColumnKey<T>]
  ? unknown
  : NotASortColumn<SortColumnKey<T>>

/** Type that `column` is checked against when it cannot be the sort column, naming the columns that can. */
export interface NotASortColumn<Keys> {
  readonly "column must be an integer column that is not nullable and not in the primary key": Keys
}

// A value of the type of the key rather than what `find` takes, which includes SQL fragments and queries that could choose another record in each statement; an input type that a query matches structurally, such as that of `jsonb`, any object, still takes them.
/** Whether table `T` has no primary key, for each table of a union. */
type LacksPrimaryKey<T extends AnyTable> = T extends unknown
  ? [PrimaryKeyValues<T>] extends [never]
    ? true
    : false
  : never

/** Type of the column of the primary key of table `T`, one for each table of a union, whose keys can have different names. */
type PrimaryKeyType<T extends AnyTable> = T extends unknown
  ? T["columns"][PrimaryKeyColumn<T>]["type"]
  : never

/** Value of the primary key of one column of table `T`, or the error of a table without such a key. */
type RecordId<T extends AnyTable> =
  true extends LacksPrimaryKey<T>
    ? NotASingleColumnPrimaryKey<never>
    : [PrimaryKeyValues<T>] extends [readonly [unknown]]
      ? // `reorder` compares the key by `eq`, `ne`, and `in`.
        TypeOperators<PrimaryKeyType<T>> extends EqualityOperators
        ? NonNullable<InputOfEach<PrimaryKeyType<T>>>
        : NotAComparablePrimaryKey<PrimaryKeyColumn<T>>
      : NotASingleColumnPrimaryKey<PrimaryKeyColumn<T>>

/** Type that `id` is checked against when the table has no primary key of one column, naming the columns of its primary key, or `never` without one. */
export interface NotASingleColumnPrimaryKey<Columns> {
  readonly "reorder requires a primary key of one column": Columns
}

/** Type that `id` is checked against when the type of the primary key lacks an operator of `equalityOperators`, which `reorder` compares the key with, naming its column. */
export interface NotAComparablePrimaryKey<Column> {
  readonly "reorder requires a primary key whose type has equality operators": Column
}
