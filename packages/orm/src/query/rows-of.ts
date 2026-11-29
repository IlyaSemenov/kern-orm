import type { AliasNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { DeclaredRows } from "../table/table"
import { isDeclaredRows } from "../table/table"

import { AliasedSource } from "./aliased-source"
import type { ColumnShapeRefs } from "./column-refs"

/** Key that tells named rows from a table of `aliasOf` in types; absent at runtime. */
declare const namedRows: unique symbol

/**
 * Name that SQL text gives rows: SQL text interpolates it as the name alone.
 *
 * Its instance has a reference to each column as an own property, which its type does not declare: `NamedRows` types them.
 */
export class RowsName extends AliasedSource<AliasNode> {
  /** Tells named rows from a table of `aliasOf` in types, which interpolates as the name of its table with the alias; absent at runtime. */
  declare readonly [namedRows]: true
}

/**
 * Declared rows `R` under the name that SQL text gives them, such as `s` of `WITH s AS (...)`, which `rowsOf` returns: interpolated into a template, such as of `$query`, it becomes the name alone, and its property of each column is an expression of the column qualified by the name.
 *
 * As the type of a parameter, it takes the rows of every declaration that has, under the key of each column of `R`, a reference assignable to the reference to that column, such as rows of more columns, and no table of `aliasOf`.
 */
export type NamedRows<R extends DeclaredRows> = RowsName & ColumnShapeRefs<R["columns"]>

/**
 * Returns rows of `declareRows` under the name that a statement of SQL text, such as of `$query`, gives them, such as the rows of a common table expression or of a derived table.
 *
 * Interpolate it into the statement wherever the statement writes the name, also where it defines it, such as `WITH ${s} AS (...)`, `FROM ${s}`, and `(...) AS ${s}`, so that every place writes one name: it becomes the name alone, such as `"s"`, without a PostgreSQL schema.
 * Its property of each column, by the key of the column, is an expression of the type of the column that names the column by its physical name qualified by the name of the rows, such as `"s"."run_at"` for `s.runAt`, and has the operators of the type.
 * `columnNameOf` gives the name of the column alone, such as for the name after `AS` in the list of `RETURNING` that gives the rows the column.
 *
 * A reference to a column interpolated into the statement must be where the name is visible.
 * For another name of rows of the same columns, such as an alias of the common table expression in `FROM ${s} AS ${r}`, call `rowsOf` with the declaration again.
 */
export function rowsOf<R extends DeclaredRows>(rows: R, name: string): NamedRows<R> {
  if (rows instanceof RowsName) {
    throw new TypeError(
      "rowsOf takes rows of declareRows, not rows of rowsOf; pass their declaration again for another name",
    )
  }
  if (!isDeclaredRows(rows)) {
    throw new TypeError("rowsOf takes rows of declareRows")
  }
  if (typeof name !== "string" || name === "") {
    throw new TypeError("rowsOf takes a name as a non-empty string")
  }
  return new RowsName(
    createNode<AliasNode>({ kind: "alias", alias: name }),
    rows.columns,
  ) as NamedRows<R>
}
