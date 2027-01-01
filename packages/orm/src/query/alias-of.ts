// Aliases of tables in SQL text: a table or view under an alias of a statement of SQL text, such as of `$query`, which names the table with its alias and its columns qualified by the alias.

import type { NameNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { AnyDb } from "../execution/db"
import type { AnyDeclaredSource, AnyRowSource } from "../table/table"
import { isDeclaredRows, isDeclaredSource } from "../table/table"

import { AliasedSource } from "./aliased-source"
import type { QueryBinding } from "./binding"
import type { ColumnShapeRefs } from "./column-refs"
import { isTableQuery } from "./node"
import { RowsName } from "./rows-of"
import { SelectQuery } from "./select"
import type { QueryStateOf } from "./state"

/** Key of the table or view of an alias, for type inference only; absent at runtime. */
declare const aliasedSource: unique symbol

/** Name of the table or view of an alias with the alias, such as `"job" AS "r"`, which SQL text interpolates. */
interface AliasedNameNode extends NameNode {
  readonly object: AnyDeclaredSource
  readonly alias: string
}

/**
 * Table or view `T` under an alias of SQL text: SQL text interpolates it as the name of the table with the alias.
 *
 * Its instance has a reference to each column as an own property, which its type does not declare: `TableAlias` types them.
 */
export class AliasedTable<out T extends AnyRowSource> extends AliasedSource<AliasedNameNode> {
  /** Table or view of the alias, for type inference; absent at runtime. */
  declare readonly [aliasedSource]: T

  /** Creates the alias of the name `node` with a reference to each column of its table. */
  constructor(node: AliasedNameNode) {
    super(node, node.object.columns)
  }
}

/**
 * Table or view `T` under an alias of SQL text, such as `r` of `FROM job r`, which `aliasOf` returns: interpolated into a template, such as of `$query`, it becomes the name of the table with its alias, and its property of each column is an expression of the column qualified by the alias.
 */
export type TableAlias<T extends AnyRowSource> = AliasedTable<T> & ColumnShapeRefs<T["columns"]>

/**
 * Returns a table or view under an alias of a statement of SQL text, such as of `$query`, for the conditions and expressions that the statement writes with its columns.
 *
 * Interpolate it into the statement where the statement names the table, such as after `FROM`, `JOIN`, or `UPDATE`, to name the table with the alias, such as `"job" AS "r"`.
 * Its property of each column, by the key of the column, is an expression of the type of the column that names the column by its physical name qualified by the alias, such as `"r"."run_at"` for `r.runAt`, and has the operators of the type.
 * `columnNameOf` gives the name of the column alone, such as for the column list of `INSERT INTO`.
 * Pass it to `columnsOf` for the columns of its rows that a statement selects.
 *
 * `source` is a table of a `Db`, such as `db.job`, or the declaration of a table or view.
 * A reference to a column interpolated into the statement, such as in a condition, must be where the alias is visible.
 */
export function aliasOf<T extends AnyDeclaredSource>(
  source: T | SelectQuery<QueryStateOf<T>, QueryBinding>,
  alias: string,
): TableAlias<T> {
  const { table, db } = toTableSource(source, "aliasOf")
  if (typeof alias !== "string" || alias === "") {
    throw new TypeError("aliasOf takes an alias as a non-empty string")
  }
  return new AliasedTable(
    createNode<AliasedNameNode>({ kind: "name", object: table, db, regclass: false, alias }),
  ) as TableAlias<T>
}

/**
 * Returns the table or view of `source` of `caller`, such as of `columnsOf`, and the `Db` of its table: of a query of a table without clauses, or the definition itself.
 *
 * It rejects another query of the table, whose rows the statement does not have, a table of `aliasOf`, and rows of `declareRows`, also of `rowsOf`, which are no table.
 */
export function toTableSource(
  source: unknown,
  caller: string,
): { readonly table: AnyDeclaredSource; readonly db: AnyDb | undefined } {
  if (source instanceof AliasedTable) {
    throw new TypeError(`${caller} takes a table, such as db.form, not a table of aliasOf`)
  }
  if (source instanceof RowsName) {
    throw new TypeError(`${caller} takes a table, such as db.form, not rows of rowsOf`)
  }
  if (isDeclaredRows(source)) {
    // Only `aliasOf` is called to name a source of SQL text, which `rowsOf` does for declared rows.
    throw new TypeError(
      `${caller} takes a table, such as db.form, not rows of declareRows${caller === "aliasOf" ? "; rowsOf gives them their name" : ""}`,
    )
  }
  if (source instanceof SelectQuery) {
    // The columns of a query differ from those of its table once it selects fields, and the statement does not have its rows.
    if (!isTableQuery(source.node)) {
      throw new TypeError(
        `${caller} takes a table, such as db.form, not a query of its records; pass the table and keep the conditions of the query in the statement`,
      )
    }
    return { table: source.table as AnyDeclaredSource, db: source.db }
  }
  if (isDeclaredSource(source)) {
    return { table: source, db: undefined }
  }
  throw new TypeError(`${caller} takes a table or view, such as db.form or its declaration`)
}
