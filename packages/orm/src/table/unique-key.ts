// Unique keys whose index has a predicate, as the options of a table declare them.

import { isComposite } from "kern-db/builder"

import type { KnownOptions } from "../utils/options"
import { rejectUnknownOptions } from "../utils/options"

import type { ColumnShape, KeyColumns } from "./table"

// A symbol of `Symbol.for`, so that every copy of the package has one marker.
/** Test that a column is not `NULL`, `IS NOT NULL`, for `where` of a unique key of a table. */
export const notNull: unique symbol = /* @__PURE__ */ Symbol.for("kern-orm.notNull")

/** Unique key of a table over column keys `Column` whose unique index is partial: the columns of the key and the predicate of the index. */
export interface UniqueKeyOptions<Column extends string = string> {
  /** Columns of the key, one or several. */
  readonly columns: readonly [Column, ...Column[]]
  /**
   * Predicate of the index, by the columns that it tests, such as `{ userId: notNull }` for `WHERE "userId" IS NOT NULL`.
   *
   * It tests only columns of the key, so that the key holds for every record: PostgreSQL allows several records with `NULL` in a unique key anyway.
   */
  readonly where: { readonly [C in Column]?: typeof notNull }
}

/** Predicate of the unique index of a key of a table. */
export interface KeyPredicate {
  /** Columns of the key, as `keys.unique` of the table lists them. */
  readonly key: KeyColumns
  /** Columns that the predicate tests to be not `NULL`, at least one. */
  readonly notNull: readonly string[]
}

const uniqueKeyOptions = {
  columns: true,
  where: true,
} satisfies KnownOptions<UniqueKeyOptions>

/** Checks that unique key `options` of table `name` is an object without unknown options; `defineKeys` checks the values of its options. */
export function checkUniqueKeyOptions(
  name: string,
  options: unknown,
): asserts options is { readonly columns: unknown; readonly where: unknown } {
  if (typeof options !== "object" || options === null) {
    throw new TypeError(
      `A unique key in the options of table "${name}" must be a list of columns or an object of columns and where`,
    )
  }
  rejectUnknownOptions(`A unique key of table "${name}"`, options, uniqueKeyOptions)
}

/**
 * Builds the predicate of the index of `key` from its option `where`, frozen; `name` and `columns` are those of the table.
 *
 * It rejects an empty `where`, a column outside the key, a value other than `notNull`, and a composite column, since `IS NOT NULL` is false for a composite value with a `NULL` field.
 * So the key holds for every record.
 */
export function createKeyPredicate(
  name: string,
  columns: ColumnShape,
  key: KeyColumns,
  where: unknown,
): KeyPredicate {
  const subject = `where of unique key (${key.map(column => `"${column}"`).join(", ")}) of table "${name}"`
  if (typeof where !== "object" || where === null) {
    throw new TypeError(`${subject} must be an object of columns, such as { ${key[0]}: notNull }`)
  }
  const tested = Object.keys(where)
  if (tested.length === 0) {
    throw new Error(`${subject} must test at least one column`)
  }
  for (const column of tested) {
    if (!key.includes(column)) {
      throw new Error(`${subject} tests "${column}", which is not a column of the key`)
    }
    if ((where as Record<string, unknown>)[column] !== notNull) {
      throw new TypeError(`${subject} takes only notNull for column "${column}"`)
    }
    if (isComposite(columns[column]!.type)) {
      throw new Error(
        `${subject} cannot test composite column "${column}", since IS NOT NULL leaves out a composite value with a NULL field`,
      )
    }
  }
  return Object.freeze({ key, notNull: Object.freeze(tested) })
}
