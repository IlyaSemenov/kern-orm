// Columns of a table in SQL text: the columns of the rows of a table or view for a statement of SQL text, such as of `$query`, which selects them in its text and reads their records from its result.

import type { SqlColumns } from "kern-db"
import type { GuaranteedColumnKeys, PickSelectedColumns } from "kern-db/builder"
import type { SqlColumn } from "kern-db/builder"
import { createSqlColumns } from "kern-db/builder"

import { getColumnName } from "../table/column"
import type { AnyDeclaredSource, AnyRowSource, KeyColumns, TableKeys } from "../table/table"
import { findColumn } from "../table/table"
import type { TypeOutput } from "../type/type"
import type { Simplify } from "../utils/type-helpers"

import { AliasedTable, toTableSource } from "./alias-of"
import type { QueryBinding } from "./binding"
import type { SelectQuery } from "./select"
import type { QueryStateOf } from "./state"

/** Options of `columnsOf`: the prefix of the result columns. */
export interface ColumnsOfOptions {
  /**
   * Prefix of the names of the result columns, such as `job` for `job__id`; the result columns of several tables of one statement must have different names.
   *
   * It is the alias of a table of `aliasOf` by default; without both, a result column has the key of its column as its name.
   */
  readonly prefix?: string
}

/** Record of the columns of keys `K` of table `T`, with the values that their types return. */
export type ColumnsRecord<T extends AnyRowSource, K extends keyof T["columns"]> = {
  [P in K]: TypeOutput<T["columns"][P]["type"]>
}

/** Tells whether columns `K`, a union of column keys, include the primary key of table `T`; `boolean` when the type of `T` does not tell its keys. */
export type IncludesPrimaryKey<T extends AnyRowSource, K> =
  T["keys"] extends TableKeys<infer PrimaryKey, infer _UniqueKey>
    ? PrimaryKey extends KeyColumns
      ? [PrimaryKey[number]] extends [K]
        ? true
        : false
      : false
    : boolean

/**
 * Returns the columns of the rows of a table or view for a statement of SQL text, such as of `$query`: interpolate them into its text, such as after `SELECT` or `RETURNING`, and pass them to `select` of the query as a field, which is the record of the row, with the keys and the types of its columns.
 *
 * `source` is a table of a `Db`, such as `db.form`, the declaration of a table or view, or a table of `aliasOf`, whose alias qualifies the columns.
 * `columns` is `"*"` for all the columns of the table, or an array of the keys of the columns in their order.
 * The record requires a column of a list only when the list guarantees its key, as `select` of a query by keys does: the column of a key that is a union of keys, a key of a spread array, or a key typed as `string` is optional, and a key of one known column written before or after a spread is guaranteed.
 * When the statement gives the table an alias, pass the table of `aliasOf` with the alias; the result columns of several tables whose columns the statement selects must have different names, such as by an alias of each.
 */
export function columnsOf<
  T extends AnyDeclaredSource,
  const C extends "*" | readonly (keyof T["columns"] & string)[],
>(
  source: T | SelectQuery<QueryStateOf<T>, QueryBinding> | AliasedTable<T>,
  columns: C,
  options?: ColumnsOfOptions,
  // `NoInfer`, so that a call in a field of `select` does not infer `C` from the type of the field too, which triples the instantiations of such a query; contributing/decisions/sql-queries/columns-of-return-type.md measures it and the alternatives.
): NoInfer<
  SqlColumns<
    // Distributive, so that a union of `"*"` and a list makes a union of their records.
    C extends "*"
      ? ColumnsRecord<T, keyof T["columns"] & string>
      : Simplify<
          PickSelectedColumns<ColumnsRecord<T, keyof T["columns"] & string>, Exclude<C, "*">>
        >,
    // All the columns include the primary key, whereas a list of keys typed as `string` may leave it out.
    IncludesPrimaryKey<
      T,
      [C] extends ["*"] ? keyof T["columns"] : GuaranteedColumnKeys<Exclude<C, "*">>
    >
  >
>
export function columnsOf(
  source: unknown,
  columns: unknown,
  options: ColumnsOfOptions = {},
): unknown {
  const aliased = source instanceof AliasedTable ? AliasedTable.getNode(source) : undefined
  const table = aliased?.object ?? toTableSource(source, "columnsOf").table
  const keys = columns === "*" ? Object.keys(table.columns) : columns
  if (!Array.isArray(keys)) {
    throw new TypeError('columnsOf takes "*" or an array of column keys as its second argument')
  }
  const sqlColumns: SqlColumn[] = []
  for (const key of keys as unknown[]) {
    const column = typeof key === "string" ? findColumn(table, key) : undefined
    if (column === undefined) {
      throw new Error(`${table.kind} "${table.name}" has no column "${String(key)}"`)
    }
    sqlColumns.push({
      key: key as string,
      name: getColumnName(column, key as string),
      type: column.type,
    })
  }
  const { primaryKey } = table.keys
  return createSqlColumns(sqlColumns, {
    alias: aliased?.alias,
    prefix: options.prefix,
    // Columns without the whole primary key have no key that tells a missing row.
    key: primaryKey?.every(key => keys.includes(key)) ? primaryKey : undefined,
  })
}
