// Moving a record to an index, or next to another record, among the records of a query, which an integer sort column orders.

import type { AnyTable, BoundSelectQuery, QueryStateOf } from "kern-orm"
import { equalityOperators, includeDeleted, matches, or } from "kern-orm"

import type { ReorderOptions } from "./options"

/** State of a query of the records of table `T` that `reorder` takes: of many rows of records, rather than of one row or of values. */
export interface ReorderQueryState<T extends AnyTable> extends QueryStateOf<T> {
  readonly rows: "many"
  readonly value: false
}

/** Query of the records to order as `reorder` calls its methods, whose state its signature checks. */
type Shard = BoundSelectQuery<any>

/** Error thrown by `reorder` when the record of `after` or `before` is outside the target list, such as one deleted or moved to another list since a client read the list, before it changes anything. */
export class NeighborNotFoundError extends Error {
  override readonly name = "NeighborNotFoundError"
  /** Option that names the missing record. */
  readonly option: "after" | "before"
  /** Value of the option: the primary key of the missing record. */
  readonly id: unknown

  constructor(option: "after" | "before", id: unknown) {
    super(`reorder could not find the record of ${option} in the target list`)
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
 * With `group`, the target list consists of the records of the query matching those column values.
 * A record entering the list must belong to the query and still match it after the move.
 * Its group values and sort value change together.
 *
 * The values of `column` need not be unique or consecutive: `reorder` may change the values of other records and leave gaps between them, and the values grow with the moves.
 * It runs in the current transaction, or in a transaction of its own outside of one, and locks the target list and the moved record in the order of their primary key first, so that moves among the same records wait for each other.
 * Records that join the list meanwhile, such as inserted ones, escape the first lock, and the position of the record is not guaranteed then.
 *
 * The query chooses its records by filters, as the query of `update` must, or calls `all()` to choose every record of the table.
 * It leaves the deleted records of a table with soft delete out, unless `onlyDeleted` or `includeDeleted` chooses them.
 * Before it changes anything, it rejects with `NotFoundError` when the query has no record of `id`, with `NeighborNotFoundError` when the target list has no record of `after` or `before`, with `RangeError` when `index` is not a non-negative safe integer or `after` or `before` is `id` itself, and with `TypeError` for an invalid `group` or a missing or ambiguous destination.
 */
export async function reorder<T extends AnyTable, K extends string>(
  query: BoundSelectQuery<ReorderQueryState<T>>,
  options: ReorderOptions<T, K>,
): Promise<void> {
  // A plain key, so that the queries of `shard` do not type their fields by the check of the key.
  const column: string = options.column
  const { id, group: givenGroup } = options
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
  const group = givenGroup === undefined ? undefined : readGroup(table, key, column, givenGroup)
  const list: Shard = group ? shard.where(group) : shard
  // Lock both sides in a single order even for two moves in opposite directions.
  const candidates: Shard = group
    ? shard.where((record: any) => or(record[key].eq(id), group))
    : shard
  // A query of `shard` cannot nest a query of its own occurrence of the table, so the updates run over a new occurrence and choose the records by subqueries of `shard`.
  // The subqueries lock the records that they choose: a record that joined the query after the first lock may be changed by another transaction that the update waits for, and only a locking subquery checks the filters of `shard` again on its new version.
  const occurrence = startTableQuery(db, table)
  await db.$ensureTransaction(async () => {
    await candidates.orderBy(key).pluck(key).forUpdate()
    const neighbor = destination.option === "index" ? null : destination.id
    // Read after the lock, so that it sees the moves that the lock waited for, which one statement with the lock would not.
    const records: OrderedRecord[] = await candidates.orderBy(column, key).select((record: any) => {
      // Compared by PostgreSQL, which also matches an ID that differs from the decoded key, such as a `number` of a `bigint` key.
      const fields: Record<string, any> = {
        moved: record[key].eq(id),
      }
      if (group) {
        fields.inGroup = matches(record, group)
      }
      if (neighbor !== null) {
        fields.neighbor = record[key].eq(neighbor)
      }
      return fields
    })
    const current = await findMovedIndex(shard, key, records, id)
    // The candidates include the moved record exactly once, even when it comes from another group.
    // Removing it leaves the target list in order, so its old position works for the neighbor calculation too.
    const entering = group !== undefined && !records[current]!.inGroup
    const last = records.length - 1
    const target = getTargetIndex(destination, records, current)
    if (!entering && current === target) {
      return
    }
    const others = list.where((record: any) => record[key].ne(id)).orderBy(column, key)
    let value: unknown
    if (target === last) {
      // Only a move into an empty group can reach this branch without another record.
      value = last === 0 ? 0 : (list.max(column).expr() as any).add(1)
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
    // The filters have already resolved the values of the private snapshot from readGroup, so adding the sort column cannot change them.
    const changes: Record<string, unknown> = entering ? group : Object.create(null)
    changes[column] = value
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
      .update(changes)
  })
}

/** Snapshots the same column values for the filters and update, rejecting a group that cannot identify a stable list. */
function readGroup(
  table: AnyTable,
  key: string,
  column: string,
  group: Record<string, unknown>,
): Record<string, unknown> {
  const fields =
    group && typeof group === "object" && !Array.isArray(group) ? Object.keys(group) : []
  if (!fields.length) {
    throw new TypeError("reorder takes a non-empty object of column values as group")
  }
  const primaryName = getColumnName(table, key)
  const sortName = getColumnName(table, column)
  const groupKeys = new Map<string, string>()
  const values: Record<string, unknown> = Object.create(null)
  for (const field of fields) {
    if (!Object.hasOwn(table.columns, field)) {
      throw new TypeError(
        `reorder cannot group by "${field}", which is not a column of table "${table.name}"`,
      )
    }
    const name = getColumnName(table, field)
    if (name === primaryName || name === sortName) {
      throw new TypeError(
        `reorder cannot group by "${field}", the ${name === primaryName ? "primary key" : "sort column"}`,
      )
    }
    if (groupKeys.has(name)) {
      throw new TypeError(
        `reorder cannot group by "${field}", which names the same column as "${groupKeys.get(name)}"`,
      )
    }
    groupKeys.set(name, field)
    // A replacement eq may accept a different input or match more rows than SQL equality.
    const eq = table.columns[field]!.type.operators.eq
    if (eq === undefined) {
      throw new TypeError(`reorder cannot group by "${field}", whose type has no eq operator`)
    }
    if (eq !== equalityOperators.eq) {
      throw new TypeError(
        `reorder cannot group by "${field}", whose eq differs from equalityOperators.eq in this copy of kern-orm`,
      )
    }
    const value = group[field]
    // Expressions and queries could evaluate differently in the lock, shift and update.
    if (
      value === undefined ||
      (value !== null &&
        typeof value === "object" &&
        (("isNull" in value && typeof value.isNull === "function") ||
          ("toSQL" in value && typeof value.toSQL === "function")))
    ) {
      throw new TypeError(`reorder requires a concrete value for group column "${field}"`)
    }
    values[field] = value
  }
  // Shifting a neighbor must keep it in the group, even when another key of the column supplies an update default.
  for (const field in table.columns) {
    if (table.columns[field]!.attributes.defaultOnUpdate === undefined) continue
    const groupKey = groupKeys.get(getColumnName(table, field))
    if (groupKey !== undefined) {
      const alias = field === groupKey ? "" : ` under "${field}"`
      throw new TypeError(
        `reorder cannot group by "${groupKey}", whose column has defaultOnUpdate${alias}`,
      )
    }
  }
  return values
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

// The updates choose their records by subqueries, which may choose deleted ones, so the query must not leave them out.
/** Returns a query of every record of `table`, including the deleted ones, over a new occurrence of it, from the entry of `db` of the key of `table` in its schema. */
function startTableQuery(db: Shard["db"], table: AnyTable): Shard {
  const tables: Record<string, unknown> = db.$schema.$tables
  for (const tableKey in tables) {
    if (tables[tableKey] === table) {
      const query = (db as unknown as Record<string, Shard>)[tableKey]!
      return table.softDelete === undefined ? query : query.use(includeDeleted)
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

/** Record of the query in its order as `reorder` reads it: whether it is the record to move, whether it matches `group` when given, and whether it is the record of `after` or `before` when the destination names one. */
interface OrderedRecord {
  readonly moved: boolean
  readonly inGroup?: boolean | null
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
