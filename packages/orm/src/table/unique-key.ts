// Unique keys whose index has a predicate, as the options of a table declare them.

import { isComposite } from "kern-db/builder"

import type { KnownOptions } from "../utils/options"
import { rejectUnknownOptions } from "../utils/options"

import { getColumnName } from "./column"
import type { ColumnShape, KeyColumns } from "./table"

// A symbol of `Symbol.for`, so that every copy of the package has one marker.
/** Test that a column is not `NULL`, `IS NOT NULL`, for `where` of a unique key of a table. */
export const notNull: unique symbol = /* @__PURE__ */ Symbol.for("kern-orm.notNull")

/** Unique key of a table over column keys `Column` whose unique index is partial: the columns of the key and the predicate of the index. */
export interface UniqueKeyOptions<Column extends string = string> {
  /** Columns of the key, one or several. */
  readonly columns: readonly [Column, ...Column[]]
  /**
   * Predicate of the index, by the columns that it tests:
   *
   * - `notNull` for a column of the key, such as `{ userId: notNull }` for `WHERE "userId" IS NOT NULL`;
   * - `null` for the column of `softDelete`, such as `{ deletedAt: null }` for `WHERE "deletedAt" IS NULL`, for a key that is unique only among the records that are not deleted.
   */
  readonly where: { readonly [C in Column]?: KeyTest }
}

/** Test of a column in the predicate of a unique key: `notNull` for `IS NOT NULL`, or `null` for `IS NULL`. */
export type KeyTest = typeof notNull | null

/** Predicate of the unique index of a key of a table. */
export interface KeyPredicate {
  /** Columns of the key, as `keys.unique` of the table lists them. */
  readonly key: KeyColumns
  /** Tests of the predicate by the keys of their columns, at least one. */
  readonly tests: KeyTests
}

/** Tests of a predicate by the keys of their columns. */
export type KeyTests = Readonly<Record<string, KeyTest>>

const uniqueKeyOptions = {
  columns: true,
  where: true,
} satisfies KnownOptions<UniqueKeyOptions>

/** Returns the columns of `key` as messages name them, such as `("formId", "userId")`. */
export function formatKey(key: readonly string[]): string {
  return `(${key.map(column => `"${column}"`).join(", ")})`
}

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
 * Builds the predicate of the index of `key` from its option `where`, frozen; `name`, `columns`, and `softDelete` are those of the table.
 *
 * It rejects an empty `where`, and takes only tests with which queries can rely on the key:
 *
 * - `notNull` of a column of the key, with which the key holds for every record, since PostgreSQL allows several records with `NULL` in a unique key anyway; not of a composite column, since `IS NOT NULL` is false for a composite value with a `NULL` field;
 * - `null` of the column of `softDelete`, with which the key holds among the records that queries read by default; not when the key has that column, since its `NULL` makes every indexed row distinct.
 */
export function createKeyPredicate(
  name: string,
  columns: ColumnShape,
  key: KeyColumns,
  where: unknown,
  softDelete: string | undefined,
): KeyPredicate {
  const subject = `where of unique key ${formatKey(key)} of table "${name}"`
  if (typeof where !== "object" || where === null) {
    throw new TypeError(`${subject} must be an object of columns, such as { ${key[0]}: notNull }`)
  }
  const tests: Record<string, KeyTest> = {}
  const tested = Object.keys(where)
  if (tested.length === 0) {
    throw new Error(`${subject} must test at least one column`)
  }
  for (const column of tested) {
    const test = (where as Record<string, unknown>)[column]
    if (test === null) {
      if (column !== softDelete) {
        throw new Error(
          `${subject} takes null only for the column of the softDelete option, not for "${column}"`,
        )
      }
      const columnName = getColumnName(columns[column]!, column)
      if (key.some(other => getColumnName(columns[other]!, other) === columnName)) {
        throw new Error(
          `${subject} cannot test "${column}" to be NULL, since a unique index allows several records with NULL in a column of the key`,
        )
      }
      tests[column] = null
      continue
    }
    if (!key.includes(column)) {
      throw new Error(`${subject} tests "${column}", which is not a column of the key`)
    }
    if (test !== notNull) {
      throw new TypeError(`${subject} takes only notNull for column "${column}"`)
    }
    if (isComposite(columns[column]!.type)) {
      throw new Error(
        `${subject} cannot test composite column "${column}", since IS NOT NULL leaves out a composite value with a NULL field`,
      )
    }
    tests[column] = notNull
  }
  return Object.freeze({ key, tests: Object.freeze(tests) })
}
