// Moving a record to an index, or next to another record, among the records of a query, which an integer sort column orders.

import type {
  AnyTable,
  AnyType,
  BoundSelectQuery,
  EqualityOperators,
  PrimaryKeyColumn,
  PrimaryKeyValues,
  QueryStateOf,
  TypeInput,
  TypeOperators,
  TypeOutput,
} from "kern-orm"

/** Options of `reorder`: the primary key of the record to move, the sort column, and its destination, exactly one of `index`, `after`, and `before`. */
export type ReorderOptions<T extends AnyTable, K extends string> = ReorderRecord<T, K> &
  (ReorderToIndex | ReorderAfter<T> | ReorderBefore<T>)

/** Options of `reorder` that choose the record to move and the sort column. */
interface ReorderRecord<T extends AnyTable, K extends string> {
  /** Value of the primary key of the record to move, whatever its column is named. */
  readonly id: RecordId<T>
  /** Key of the sort column: a non-nullable column of `smallint`, `integer`, or `bigint` outside the primary key and without a transform of its values. */
  readonly column: K & SortColumnCheck<T, K>
}

/** Destination of `reorder` as an index in the resulting order. */
interface ReorderToIndex {
  /** Index of the record in the resulting order of the records of the query from 0, a non-negative safe integer; one past the last record or more moves it to the end. */
  readonly index: number
  // `undefined` counts as a missing destination, as at runtime, also under `exactOptionalPropertyTypes`.
  readonly after?: NotTheOnlyDestination | undefined
  readonly before?: NotTheOnlyDestination | undefined
}

/** Destination of `reorder` right after another record of the query. */
interface ReorderAfter<T extends AnyTable> {
  /** Value of the primary key of the record of the query that the record goes right after, or `null` to move it to the start. */
  readonly after: RecordId<T> | null
  readonly index?: NotTheOnlyDestination | undefined
  readonly before?: NotTheOnlyDestination | undefined
}

/** Destination of `reorder` right before another record of the query. */
interface ReorderBefore<T extends AnyTable> {
  /** Value of the primary key of the record of the query that the record goes right before, or `null` to move it to the end. */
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
/** Value of the primary key of one column of table `T`, or the error of a table without such a key. */
type RecordId<T extends AnyTable> = [PrimaryKeyValues<T>] extends [never]
  ? NotASingleColumnPrimaryKey<never>
  : [PrimaryKeyValues<T>] extends [readonly [unknown]]
    ? // `reorder` compares the key by `eq`, `ne`, and `in`.
      TypeOperators<T["columns"][PrimaryKeyColumn<T>]["type"]> extends EqualityOperators
      ? NonNullable<TypeInput<T["columns"][PrimaryKeyColumn<T>]["type"]>>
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

/** State of a query of the records of table `T` that `reorder` takes: of many rows of records, rather than of one row or of values. */
export interface ReorderQueryState<T extends AnyTable> extends QueryStateOf<T> {
  readonly rows: "many"
  readonly value: false
}

/** Query of the records to order as `reorder` calls its methods, whose state its signature checks. */
type Shard = BoundSelectQuery<any>

/** Error thrown by `reorder` when the record of `after` or `before` is not among the records of the query, such as one deleted or moved to another list since a client read the list, before it changes anything. */
export class NeighborNotFoundError extends Error {
  override readonly name = "NeighborNotFoundError"
  /** Option that names the missing record. */
  readonly option: "after" | "before"
  /** Value of the option: the primary key of the missing record. */
  readonly id: unknown

  constructor(option: "after" | "before", id: unknown) {
    super(`reorder could not find the record of ${option} among the records of the query`)
    this.option = option
    this.id = id
  }
}

/** Destination of `reorder` read from its options: an index, or the option and the primary key of the record to move next to, `null` for the start or the end. */
type Destination =
  | { readonly option: "index"; readonly index: number }
  | { readonly option: "after" | "before"; readonly id: unknown }

/**
 * Moves the record of primary key `id` among the records that `query` chooses, ordered by `column` and then by the primary key: to `index` from 0, where an index past the last record moves it to the end, or right after or before the record of `after` or `before`, where `after: null` moves it to the start and `before: null` to the end.
 *
 * It increases the values of `column` of the other records from the destination on by 2 and sets that of the record between them and the records before it, so the values need not be unique or consecutive, and they grow with the moves.
 * It runs in the current transaction, or in a transaction of its own outside of one, and locks the records of the query in the order of their primary key first, so that moves among the same records wait for each other.
 * Records that join the query meanwhile, such as inserted ones, escape the first lock, and the position of the record is not guaranteed then.
 *
 * The query chooses its records by filters, as the query of `update` must, or calls `all()` to choose every record of the table.
 * Before it changes anything, it rejects with `NotFoundError` when the query has no record of `id`, with `NeighborNotFoundError` when it has no record of `after` or `before`, with `RangeError` when `index` is not a non-negative safe integer or `after` or `before` is `id` itself, and with `TypeError` when the options give not exactly one of `index`, `after`, and `before`.
 */
export async function reorder<T extends AnyTable, K extends string>(
  query: BoundSelectQuery<ReorderQueryState<T>>,
  options: ReorderOptions<T, K>,
): Promise<void> {
  // A plain key, so that the queries of `shard` do not type their fields by the check of the key.
  const column: string = options.column
  const { id } = options
  const destination = readDestination(options)
  const shard: Shard = query
  // Types require a bound query, which a query of a schema is not.
  if (shard.db === undefined) {
    throw new TypeError("reorder takes a query of a Db, such as db.task.where({ columnId })")
  }
  const { db, table } = shard
  const key = getPrimaryKey(table)
  // Two keys may name one column, so a sort column of another key may still be the column of the primary key.
  if (getColumnName(table, column) === getColumnName(table, key)) {
    throw new TypeError(`reorder cannot sort records by "${column}", a column of the primary key`)
  }
  // Building an update without running it rejects a query whose rows an update cannot change, such as one without a filter or `all()`, or with an order, a limit, or selected fields, which would change the order of the locks or the records to sort.
  shard.update({})
  // A query of `shard` cannot nest a query of its own occurrence of the table, so the updates run over a new occurrence and choose the records by subqueries of `shard`.
  // The subqueries lock the records that they choose: a record that joined the query after the first lock may be changed by another transaction that the update waits for, and only a locking subquery checks the filters of `shard` again on its new version.
  const occurrence = startTableQuery(db, table)
  await db.$ensureTransaction(async () => {
    // The order of the primary key keeps two moves among the same records from locking them in different orders and waiting for each other forever.
    await shard.orderBy(key).pluck(key).forUpdate()
    const neighbor = destination.option === "index" ? null : destination.id
    // Read after the lock, so that it sees the moves that the lock waited for, which one statement with the lock would not.
    const records: OrderedRecord[] = await shard.orderBy(column, key).select((record: any) => {
      // Compared by PostgreSQL, which also matches an ID that differs from the decoded key, such as a `number` of a `bigint` key.
      const fields: Record<string, any> = {
        moved: record[key].eq(id),
      }
      if (neighbor !== null) {
        fields.neighbor = record[key].eq(neighbor)
      }
      return fields
    })
    const current = await findMovedIndex(shard, key, records, id)
    const last = records.length - 1
    const target = getTargetIndex(destination, records, current)
    if (current === target) {
      return
    }
    const others = shard.where((record: any) => record[key].ne(id)).orderBy(column, key)
    let value: unknown
    if (target === last) {
      value = (shard.max(column).expr() as any).add(1)
    } else {
      // The other records from the index on, which keep their order among themselves.
      const following = others.offset(target)
      await occurrence
        .where((record: any) => record[key].in(following.pluck(key).forUpdate()))
        .update((record: any) => ({
          [column]: record[column].add(2),
        }))
      // The first of them now has a value greater by 2 than before, and every record before it a value no greater than that, so the value between them puts the record at the index.
      value = (following.take().get(column).expr() as any).sub(1)
    }
    // A record that joined the query after the lock may leave it before this update, which then changes nothing.
    await occurrence
      .where((record: any) =>
        record[key].in(
          shard
            .where((moved: any) => moved[key].eq(id))
            .pluck(key)
            .forUpdate(),
        ),
      )
      .update({
        [column]: value,
      })
  })
}

/** Returns the column of the primary key of `table`, which `reorder` requires to have one column. */
function getPrimaryKey(table: AnyTable): string {
  const { primaryKey } = table.keys
  if (primaryKey?.length !== 1) {
    throw new TypeError(
      `reorder requires a primary key of one column, which table "${table.name}" does not have`,
    )
  }
  return primaryKey[0]
}

/** Returns the physical name of column `key` of `table`, or the key of a column without a name of its own. */
function getColumnName(table: AnyTable, key: string): string {
  return table.columns[key]?.attributes.name ?? key
}

/** Returns a query of every record of `table` over a new occurrence of it, from the entry of `db` of the key of `table` in its schema. */
function startTableQuery(db: Shard["db"], table: AnyTable): Shard {
  const tables: Record<string, unknown> = db.$schema.$tables
  for (const tableKey in tables) {
    if (tables[tableKey] === table) {
      return (db as unknown as Record<string, Shard>)[tableKey]!
    }
  }
  throw new TypeError(
    `reorder takes a query of a table of the schema of its Db, not of "${table.name}"`,
  )
}

/** Returns the destination that `options` give, rejecting options from an untyped request that give not exactly one of `index`, `after`, and `before`, or an index that is not a non-negative safe integer. */
function readDestination(options: {
  readonly index?: unknown
  readonly after?: unknown
  readonly before?: unknown
}): Destination {
  const { index, after, before } = options
  // `undefined` counts as a missing option, as it does in types, while `null` of `after` and `before` is a destination.
  const given =
    Number(index !== undefined) + Number(after !== undefined) + Number(before !== undefined)
  if (given !== 1) {
    throw new TypeError("reorder takes exactly one of index, after, and before")
  }
  if (after !== undefined) {
    return { option: "after", id: after }
  }
  if (before !== undefined) {
    return { option: "before", id: before }
  }
  if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) {
    // The index may come from a request untyped, and formatting another value could throw.
    const shown = typeof index === "number" ? index : typeof index
    throw new RangeError(`reorder takes an index that is a non-negative safe integer, not ${shown}`)
  }
  return { option: "index", index }
}

/** Record of the query in its order as `reorder` reads it: whether it is the record to move, and whether it is the record of `after` or `before` when the destination names one. */
interface OrderedRecord {
  readonly moved: boolean
  readonly neighbor?: boolean
}

/**
 * Returns the index of the record to move in the resulting order of `records`, where it is at `current` now.
 *
 * Throws `NeighborNotFoundError` when `records` have no record of `after` or `before`, and `RangeError` when that record is the record to move.
 */
function getTargetIndex(
  destination: Destination,
  records: readonly OrderedRecord[],
  current: number,
): number {
  const last = records.length - 1
  if (destination.option === "index") {
    return Math.min(destination.index, last)
  }
  if (destination.id === null) {
    return destination.option === "after" ? 0 : last
  }
  const found = records.findIndex(record => record.neighbor)
  if (found === -1) {
    throw new NeighborNotFoundError(destination.option, destination.id)
  }
  if (found === current) {
    throw new RangeError(`reorder cannot move a record ${destination.option} itself`)
  }
  // The index of the neighbor among the other records, without the record to move: `before` puts the record at it, and `after` at the next one.
  const neighbor = found > current ? found - 1 : found
  return destination.option === "after" ? neighbor + 1 : neighbor
}

/** Returns the index of the record to move among `records` of `shard`, or rejects with the `NotFoundError` of kern-orm, which `find` of `shard` throws, when `shard` has no record of `id`. */
async function findMovedIndex(
  shard: Shard,
  key: string,
  records: readonly OrderedRecord[],
  id: unknown,
): Promise<number> {
  const index = records.findIndex(record => record.moved)
  if (index !== -1) {
    return index
  }
  await shard.find(id).get(key)
  // The record joined the query after the lock.
  throw new Error(`reorder could not find the record "${String(id)}" among the records it locked`)
}
