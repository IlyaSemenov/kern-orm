// Aliases of tables in SQL text: a table or view under an alias of a statement of SQL text, such as of `$query`, which names the table with its alias and its columns qualified by the alias.

import type { AliasColumnNode, NameNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { AnyDb } from "../execution/db"
import { toExpression } from "../expression/expression"
import type { AnyRowSource } from "../table/table"

import type { ColumnRefs } from "./column-refs"
import type { SelectQueryKind } from "./kind"
import { isTableQuery } from "./node"
import { SelectQuery } from "./select"
import type { QueryStateOf } from "./state"

/** Key of the table or view of an alias, for type inference only; absent at runtime. */
declare const aliasedSource: unique symbol

/** Name of the table or view of an alias with the alias, such as `"job" AS "r"`, which SQL text interpolates. */
interface AliasedNameNode extends NameNode {
  readonly object: AnyRowSource
  readonly alias: string
}

/**
 * Table or view `T` under an alias of SQL text, without the references to its columns, which `TableAlias` adds.
 *
 * Each own property is the reference to a column under the key of the column.
 * Its node of the name is a private field, which also makes its type nominal, so that types reject a spread of the references, which `instanceof` does not tell as an alias.
 */
export class AliasedTable<out T extends AnyRowSource> {
  /** Table or view of the alias, for type inference; absent at runtime. */
  declare readonly [aliasedSource]: T
  readonly #node: AliasedNameNode

  /** Creates the alias of the name `node` with a reference to each column of its table. */
  constructor(node: AliasedNameNode) {
    this.#node = node
    const { object: table, alias } = node
    for (const key of Object.keys(table.columns)) {
      const column = table.columns[key]!
      ;(this as Record<string, unknown>)[key] = toExpression(
        createNode<AliasColumnNode>({
          kind: "aliasColumn",
          alias,
          name: column.attributes.name ?? key,
        }),
        column.type,
      )
    }
    Object.freeze(this)
  }

  /** Returns the name of the table of `alias` with the alias. */
  static getNode(alias: AliasedTable<AnyRowSource>): AliasedNameNode {
    return alias.#node
  }
}

/**
 * Table or view `T` under an alias of SQL text, such as `r` of `FROM job r`, which `aliasOf` returns: interpolated into a template, such as of `$query`, it becomes the name of the table with its alias, and its property of each column is an expression of the column qualified by the alias.
 */
export type TableAlias<T extends AnyRowSource> = AliasedTable<T> & ColumnRefs<T>

/**
 * Returns a table or view under an alias of a statement of SQL text, such as of `$query`, for the conditions and expressions that the statement writes with its columns.
 *
 * Interpolate it into the statement where the statement names the table, such as after `FROM`, `JOIN`, or `UPDATE`, to name the table with the alias, such as `"job" AS "r"`.
 * Its property of each column, by the key of the column, is an expression of the type of the column that names the column by its physical name qualified by the alias, such as `"r"."run_at"` for `r.runAt`, and has the operators of the type.
 * Pass it to `columnsOf` for the columns of its rows that a statement selects.
 *
 * `source` is a table of a `Db`, such as `db.job`, or the declaration of a table or view.
 * The statement must name the table by the alias, and a reference to a column, such as in a condition, must be where the alias is visible.
 */
export function aliasOf<T extends AnyRowSource>(
  source: T | SelectQuery<QueryStateOf<T>, SelectQueryKind>,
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
 * It rejects another query of the table, whose rows the statement does not have.
 */
export function toTableSource(
  source: unknown,
  caller: string,
): { readonly table: AnyRowSource; readonly db: AnyDb | undefined } {
  if (source instanceof AliasedTable) {
    throw new TypeError(`${caller} takes a table, such as db.form, not a table of aliasOf`)
  }
  if (source instanceof SelectQuery) {
    // The columns of a query differ from those of its table once it selects fields, and the statement does not have its rows.
    if (!isTableQuery(source.node)) {
      throw new TypeError(
        `${caller} takes a table, such as db.form, not a query of its records; pass the table and keep the conditions of the query in the statement`,
      )
    }
    return { table: source.table, db: source.db }
  }
  // A definition has no class or brand, so it is told by its members.
  if (
    typeof source === "object" &&
    source !== null &&
    "columns" in source &&
    "keys" in source &&
    "name" in source
  ) {
    return { table: source as AnyRowSource, db: undefined }
  }
  throw new TypeError(`${caller} takes a table or view, such as db.form or its declaration`)
}
