// Keys of a table that queries take: the values of `find` and `findBy`, which they filter a query by, and the columns of `onConflict`.

import { isOperandSource, toExpression, toValueNode } from "../expression/expression"
import { equalityOperators, type EqualityOperators } from "../expression/operators/equality"
import type { AnyRowSource, IsKey, KeyColumns, KeyOf, TableKeys } from "../table/table"
import { findColumn, findKey, isKey } from "../table/table"
import type { IsAny } from "../utils/type-helpers"

import type { EqValue } from "./filters"

/** Input accepted for a key comparison, excluding omitted and known SQL NULL values. */
export type KeyValue<
  T extends AnyRowSource,
  K extends keyof T["columns"],
> = T["columns"][K]["type"]["operators"] extends { eq: EqualityOperators["eq"] }
  ? Exclude<EqValue<T, K>, undefined>
  : NonNullable<EqValue<T, K>>

/**
 * Values of the primary key of table `T` that `find` takes, in the order of its columns, or `never` where the type of `T` tells no primary key.
 *
 * A union of tables gives the union of their values.
 */
export type PrimaryKeyValues<T extends AnyRowSource> = T extends AnyRowSource
  ? T["keys"] extends TableKeys<infer PrimaryKey extends KeyColumns, infer _UniqueKey>
    ? {
        readonly [I in keyof PrimaryKey]: KeyValue<T, PrimaryKey[I] & keyof T["columns"]>
      }
    : never
  : never

/** Columns of the primary key of table `T`, or `never` where the type of `T` tells no primary key. */
export type PrimaryKeyColumn<T extends AnyRowSource> = T extends AnyRowSource
  ? T["keys"] extends TableKeys<infer PrimaryKey extends KeyColumns, infer _UniqueKey>
    ? PrimaryKey[number]
    : never
  : never

/**
 * Check of columns `Columns`, of the object of `findBy` or of `onConflict`, that rejects them unless they are exactly a key of table `T`, primary or unique, as the type of `T` tells.
 *
 * A table of `any`, such as of `AnySelectQuery`, takes any columns, as `where` takes any values there.
 */
export type KeyCheck<T extends AnyRowSource, Columns> = [IsKey<T, Columns>] extends [true]
  ? unknown
  : IsAny<T> extends true
    ? unknown
    : NotAKey<KeyOf<T["keys"]>>

/** Type that the columns of `findBy` and `onConflict` are checked against when they are not exactly a key of the table, naming the keys of the table. */
export interface NotAKey<Keys> {
  readonly "columns must be exactly one key of the table": Keys
}

/**
 * Returns the object of column values that `find` filters a query of `table` by: `values` of the columns of its primary key, in their order.
 *
 * It rejects a table without a primary key, a number of values other than the number of its columns, and values that cannot identify a row.
 */
export function toPrimaryKeyValues(
  table: AnyRowSource,
  values: readonly unknown[],
): Record<string, unknown> {
  const { primaryKey } = table.keys
  if (primaryKey === undefined) {
    switch (table.kind) {
      case "table":
        throw new Error(
          `find takes the values of a primary key, which table "${table.name}" does not have; use findBy with a unique key`,
        )
      case "view":
        throw new Error(`find requires a primary key; use where to filter view "${table.name}"`)
      case "query":
        throw new Error(
          "find requires a primary key; use where to filter the rows of another query",
        )
      default:
        return table.kind satisfies never
    }
  }
  if (values.length !== primaryKey.length) {
    throw new Error(
      `find takes one value for each column of the primary key of ${table.kind} "${table.name}", ${quoteColumns(primaryKey)}, not ${values.length}`,
    )
  }
  const filter: Record<string, unknown> = {}
  for (let index = 0; index < primaryKey.length; index++) {
    const column = primaryKey[index]!
    filter[column] = requireKeyValue(table, column, values[index], "find")
  }
  return filter
}

/**
 * Returns the object of column values that `findBy` filters a query of `table` by: a copy of `values`, read once.
 *
 * It rejects columns that are not exactly a key of `table`, primary or unique, as `isKey` tells, and values that cannot identify a row.
 */
export function toKeyValues(table: AnyRowSource, values: unknown): Record<string, unknown> {
  if (typeof values !== "object" || values === null) {
    throw new TypeError(
      `findBy takes an object of the columns of a key of ${table.kind} "${table.name}"`,
    )
  }
  const columns = Object.keys(values)
  if (!isKey(table, columns)) {
    const listed =
      columns.length === 0 ? "an object without columns" : `columns ${quoteColumns(columns)}`
    throw new Error(
      `findBy takes the columns of one key of ${table.kind} "${table.name}", primary or unique, not ${listed}`,
    )
  }
  // A copy, so that `where` never takes the object for an expression and reads each value once.
  const filter: Record<string, unknown> = {}
  for (const column of columns) {
    const value = (values as Record<string, unknown>)[column]
    filter[column] = requireKeyValue(table, column, value, "findBy")
  }
  return filter
}

/**
 * Returns the target of `onConflict` of `columns`: the key of `table` of exactly these columns, primary or unique, in the order of the key, or none for a conflict on any key when there are no columns.
 *
 * It rejects columns that are not exactly a key of `table`, as `isKey` tells.
 */
export function toConflictTarget(
  table: AnyRowSource,
  columns: readonly string[],
): readonly string[] {
  if (columns.length === 0) {
    return noColumns
  }
  const key = findKey(table, columns)
  if (key === undefined) {
    throw new Error(
      `onConflict takes the columns of one key of ${table.kind} "${table.name}", primary or unique, or none for any key, not columns ${quoteColumns(columns)}`,
    )
  }
  return key
}

/** Columns of the target of a conflict on any key. */
const noColumns: readonly string[] = /* @__PURE__ */ Object.freeze([])

// A test for `NULL` matches every record whose column of a unique key is `NULL`, and `undefined` is no value.
/** Returns `value` of column `column` of a key of `table` that `method` takes, rejecting an omitted key or a stored SQL NULL. */
function requireKeyValue(
  table: AnyRowSource,
  column: string,
  value: unknown,
  method: string,
): unknown {
  const type = findColumn(table, column)?.type
  if (
    value !== undefined &&
    type?.parameterMapping &&
    type.operators.eq === equalityOperators.eq &&
    !isOperandSource(value)
  ) {
    const node = toValueNode(value, type)
    // Keep this parameter for both the key predicate and an upsert that inserts the key.
    if (node.kind === "param" && node.value !== null) return toExpression(node, type)
  } else if (value !== null && value !== undefined) {
    return value
  }

  throw new TypeError(
    `${method} got ${String(value)} for column "${column}" of ${table.kind} "${table.name}"; a key requires a defined input whose stored value is not SQL NULL`,
  )
}

/** Lists `columns` in quotes, separated by commas. */
function quoteColumns(columns: readonly string[]): string {
  return columns.map(column => `"${column}"`).join(", ")
}
