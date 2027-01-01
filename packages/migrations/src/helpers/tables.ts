import type { SqlFragment } from "kern-db"
import { identifier, joinSql, sql, sqlText, unsafeSql } from "kern-db"

import type { MigrationStep } from "../migration"
import { checkOptions } from "../options"
import { endLineComment, isSqlInput, type SqlInput, toSqlText } from "../sql"

import {
  checkColumnChange,
  type ColumnChange,
  pushColumnActions,
  renderColumnState,
} from "./column-changes"
import { createSingletonIndex } from "./indexes"
import { buildPrefixedRename } from "./prefixed-rename"
import { combineSteps, invertStep } from "./step"

/** Options of `createTable` and `dropTable`. */
export interface TableOptions {
  /** Constraints of the table by name, each a SQL definition, such as `{ form_field_position_key: "UNIQUE (form_id, position)" }`. */
  constraints?: Readonly<Record<string, SqlInput>>
  /** Keeps the table to at most one row with its singleton index, as `createSingletonIndex` of the table without `name` creates it. */
  singleton?: boolean
}

/**
 * Builds a step that creates a table, and drops it on rollback.
 *
 * `columns` gives the SQL definition of each column by its name, such as `{ name: "text NOT NULL" }`.
 */
export function createTable(
  table: string,
  columns: Readonly<Record<string, SqlInput>>,
  options: TableOptions = {},
): MigrationStep {
  checkOptions("createTable", options, { constraints: true, singleton: true })
  const lines: SqlFragment[] = []
  for (const [column, definition] of Object.entries(columns)) {
    lines.push(sql`${identifier(column)} ${unsafeSql(toSqlText(definition))}`)
  }
  for (const [name, definition] of Object.entries(options.constraints ?? {})) {
    lines.push(sql`CONSTRAINT ${identifier(name)} ${unsafeSql(toSqlText(definition))}`)
  }
  const step: MigrationStep = {
    up: sqlText`CREATE TABLE ${identifier(table)} (\n  ${joinTableClauses(lines, sql`,\n  `)}\n)`,
    down: sqlText`DROP TABLE ${identifier(table)}`,
  }
  return options.singleton ? combineSteps(step, createSingletonIndex(table)) : step
}

/**
 * Builds a step that drops a table, and creates it again on rollback as `createTable` of the same arguments does.
 *
 * Rollback restores neither the rows of the table nor its indexes and constraints that the arguments do not describe.
 */
export function dropTable(
  table: string,
  columns: Readonly<Record<string, SqlInput>>,
  options: TableOptions = {},
): MigrationStep {
  return invertStep(createTable(table, columns, options))
}

/** Options of `renameTable`. */
export interface RenameTableOptions {
  /**
   * Also renames the constraints, indexes, and extended statistics of the table and the sequences that its columns own whose names start with the name of the table and `_`, such as `form_pkey` and `form_slug_idx`, replacing that prefix with the new name of the table.
   *
   * It keeps the names of the `CHECK` and `NOT NULL` constraints that the table inherits, and of the `NOT NULL` constraints of a table with partitions or inheriting tables.
   *
   * Without it, all of them keep their names, as PostgreSQL renames the table alone.
   */
  renamePrefixed?: boolean
}

/**
 * Builds a step that renames a table, and renames it back on rollback.
 *
 * With `renamePrefixed`, it finds the table in the target schema only, and fails when an object of the table has the new prefix without the old one, which rollback would rename too, or when the new name of an object would be longer than 63 bytes.
 * It throws for a name of the table longer than 63 bytes in UTF-8.
 */
export function renameTable(
  from: string,
  to: string,
  options: RenameTableOptions = {},
): MigrationStep {
  checkOptions("renameTable", options, { renamePrefixed: true })
  const fromName = identifier(from)
  const toName = identifier(to)
  if (options.renamePrefixed) {
    return { up: buildPrefixedRename(from, to), down: buildPrefixedRename(to, from) }
  }
  return {
    up: sqlText`ALTER TABLE ${fromName} RENAME TO ${toName}`,
    down: sqlText`ALTER TABLE ${toName} RENAME TO ${fromName}`,
  }
}

/**
 * Column that `addColumn`, `addColumns`, and `alterTable` add, and that `dropColumn` and `dropColumns` drop and add again on rollback: its SQL definition, such as `"text NOT NULL"`, or an object of the definition and the options of adding it.
 */
export type ColumnDefinition =
  | SqlInput
  | {
      /** SQL definition of the column, such as `"text NOT NULL"`. */
      definition: SqlInput
      /**
       * SQL expression of the value of existing rows when the column is added, such as `literal("Acme")`, which the column does not keep as its default.
       *
       * It is the default of the column in `ADD COLUMN`, which a second `ALTER TABLE` of the step drops, so it cannot read other columns, and the definition must give no default.
       */
      initialDefault?: SqlInput
    }

const columnDefinitionKeys = /* @__PURE__ */ new Set(["definition", "initialDefault"])

/** Changes of a table that `alterTable` makes, each a record of columns or constraints by name. */
export interface TableChanges {
  /** Columns to drop, with their definitions for rollback. */
  dropColumns?: Readonly<Record<string, ColumnDefinition>>
  /** Constraints to drop, with their definitions for rollback. */
  dropConstraints?: Readonly<Record<string, SqlInput>>
  /** Columns to change, each with its states before and after the change as `changeColumns` takes them. */
  changeColumns?: Readonly<Record<string, ColumnChange>>
  /** Columns to add, such as `{ slug: "text" }`. */
  addColumns?: Readonly<Record<string, ColumnDefinition>>
  /** Constraints to add, such as `{ form_price_check: "CHECK (price > 0)" }`. */
  addConstraints?: Readonly<Record<string, SqlInput>>
}

const tableChangeKeys = /* @__PURE__ */ new Set([
  "dropColumns",
  "dropConstraints",
  "changeColumns",
  "addColumns",
  "addConstraints",
])

/**
 * Builds a step that drops, changes, and adds columns and constraints of a table in one `ALTER TABLE`, and undoes them on rollback: it drops what the step adds, changes back what the step changes, and adds again what the step drops.
 *
 * It drops before it adds, so dropping and adding a constraint of the same name replaces its definition.
 * It writes the changes of `changeColumns`, as `changeColumns` builds them, after the drops and before the adds; PostgreSQL changes the types of columns before it checks the added constraints, so an added constraint checks the new type.
 * The `using` of a state reads the values before its direction: that of `to` reads the columns that the step drops but not those that it adds, and that of `from` reads the columns that the step adds but not those that rollback adds back.
 * List a column or a constraint after those of its record it depends on, such as a generated column after the columns of its expression, since the step and its rollback drop them in reverse order.
 * When the step adds or drops both a foreign key and the unique constraint that it references, list both in `addConstraints` or `dropConstraints`, the unique constraint first, rather than the foreign key as `REFERENCES` in the definition of a column, since both directions drop constraints before columns.
 * Rollback recreates the columns and constraints of `dropColumns` and `dropConstraints` from their definitions; it does not restore the values of the columns, and fills the rows with `initialDefault` of a column that gives it.
 * A column with `initialDefault` adds a second `ALTER TABLE`, which drops its default.
 * It throws for an unknown change, for an unknown property of a column, when the changes are empty, for a change that `changeColumn` rejects, and for a changed column that the step also drops or adds.
 */
export function alterTable(table: string, changes: TableChanges): MigrationStep {
  const unknownKey = Object.keys(changes).find(key => !tableChangeKeys.has(key))
  if (unknownKey !== undefined) {
    throw new Error(`Cannot alter table ${table}: unknown change ${unknownKey}`)
  }
  const up: SqlFragment[] = []
  const down: SqlFragment[] = []
  const upDefaultDrops: SqlFragment[] = []
  const downDefaultDrops: SqlFragment[] = []
  // A dropped constraint goes before a dropped column, since dropping a column drops its constraints, which would then be missing.
  // The changes of columns go after the drops, so that dropping NOT NULL follows dropping a primary key, which PostgreSQL runs in the order of the text; it changes types after all drops and before it checks the added constraints.
  pushDrops(up, "CONSTRAINT", changes.dropConstraints)
  pushDrops(up, "COLUMN", changes.dropColumns)
  pushDrops(down, "CONSTRAINT", changes.addConstraints)
  pushDrops(down, "COLUMN", changes.addColumns)
  if (changes.changeColumns !== undefined) {
    for (const [column, change] of Object.entries(changes.changeColumns)) {
      // PostgreSQL rejects a change of a column that the statement drops or adds only when the step runs.
      if (changes.dropColumns !== undefined && Object.hasOwn(changes.dropColumns, column)) {
        throw new Error(`Cannot alter table ${table}: column ${column} is both changed and dropped`)
      }
      if (changes.addColumns !== undefined && Object.hasOwn(changes.addColumns, column)) {
        throw new Error(`Cannot alter table ${table}: column ${column} is both changed and added`)
      }
      const from = renderColumnState(table, column, change[0])
      const to = renderColumnState(table, column, change[1])
      checkColumnChange(table, column, from, to)
      pushColumnActions(up, column, from, to)
      pushColumnActions(down, column, to, from)
    }
  }
  pushColumnAdds(up, upDefaultDrops, table, changes.addColumns)
  pushConstraintAdds(up, changes.addConstraints)
  pushColumnAdds(down, downDefaultDrops, table, changes.dropColumns)
  pushConstraintAdds(down, changes.dropConstraints)
  if (up.length === 0) {
    throw new Error(`Cannot alter table ${table}: the changes are empty`)
  }
  return {
    up: buildAlterTables(table, up, upDefaultDrops),
    down: buildAlterTables(table, down, downDefaultDrops),
  }
}

/** Appends to `actions` an action that adds each column of `columns`, in order, and to `defaultDrops` an action that drops the default of each column with `initialDefault`. */
function pushColumnAdds(
  actions: SqlFragment[],
  defaultDrops: SqlFragment[],
  table: string,
  columns: Readonly<Record<string, ColumnDefinition>> | undefined,
): void {
  if (columns === undefined) {
    return
  }
  for (const [column, spec] of Object.entries(columns)) {
    const { definition, initialDefault } = readColumnDefinition(table, column, spec)
    if (initialDefault === undefined) {
      actions.push(sql`ADD COLUMN ${identifier(column)} ${unsafeSql(definition)}`)
      continue
    }
    // `DEFAULT` follows the definition on its line, so a line comment at the end of the definition would comment it out.
    actions.push(
      sql`ADD COLUMN ${identifier(column)} ${unsafeSql(endLineComment(definition))} DEFAULT ${unsafeSql(initialDefault)}`,
    )
    defaultDrops.push(sql`ALTER COLUMN ${identifier(column)} DROP DEFAULT`)
  }
}

/**
 * Reads column `column` as a helper takes it, its SQL or an object of its definition and options, and returns the definition and the optional initial default as SQL strings.
 *
 * It throws for an object without `definition`, such as a fragment of another copy of `kern-db`, and for an unknown property of an object.
 */
function readColumnDefinition(
  table: string,
  column: string,
  spec: ColumnDefinition,
): { definition: string; initialDefault: string | undefined } {
  if (isSqlInput(spec)) {
    return { definition: toSqlText(spec), initialDefault: undefined }
  }
  // Reading the definition first rejects a fragment of another copy as SQL rather than for its properties.
  const definition = toSqlText(spec.definition)
  const unknownKey = Object.keys(spec).find(key => !columnDefinitionKeys.has(key))
  if (unknownKey !== undefined) {
    throw new Error(
      `Cannot alter table ${table}: unknown property ${unknownKey} of column ${column}`,
    )
  }
  return {
    definition,
    initialDefault: spec.initialDefault === undefined ? undefined : toSqlText(spec.initialDefault),
  }
}

/** Appends to `actions` an action that adds each constraint of `definitions`, in order. */
function pushConstraintAdds(
  actions: SqlFragment[],
  definitions: Readonly<Record<string, SqlInput>> | undefined,
): void {
  if (definitions === undefined) {
    return
  }
  for (const [name, definition] of Object.entries(definitions)) {
    actions.push(sql`ADD CONSTRAINT ${identifier(name)} ${unsafeSql(toSqlText(definition))}`)
  }
}

/**
 * Appends to `actions` an action that drops each column or constraint of `definitions`, in reverse order.
 *
 * PostgreSQL drops them one by one and rejects dropping one that another depends on, so the reverse order drops a dependent one first, such as a generated column before the columns of its expression.
 */
function pushDrops(
  actions: SqlFragment[],
  kind: "COLUMN" | "CONSTRAINT",
  definitions: Readonly<Record<string, unknown>> | undefined,
): void {
  if (definitions === undefined) {
    return
  }
  const names = Object.keys(definitions)
  for (let index = names.length - 1; index >= 0; index--) {
    const name = names[index]!
    actions.push(sql`DROP ${unsafeSql(kind)} ${identifier(name)}`)
  }
}

/**
 * Builds one `ALTER TABLE` of a table with its actions in their order, such as `ADD COLUMN "slug" text`, followed by a second one of `defaultDrops` when there are any.
 *
 * PostgreSQL runs `DROP DEFAULT` before `ADD COLUMN`, when the new column does not yet exist; `SET DEFAULT NULL`, which it runs after, would keep an explicit `NULL` default on a column of a domain with a default of its own.
 */
function buildAlterTables(
  table: string,
  actions: SqlFragment[],
  defaultDrops: readonly SqlFragment[],
): string {
  const statement = sqlText`ALTER TABLE ${identifier(table)} ${joinTableClauses(actions)}`
  if (defaultDrops.length === 0) {
    return statement
  }
  // The semicolon goes on a line of its own, so that a statement that ends with a line comment does not comment it out.
  return `${statement}\n;\n${sqlText`ALTER TABLE ${identifier(table)} ${joinTableClauses(defaultDrops)}`}`
}

/** Joins table clauses, placing the separator on a new line after any clause containing `--` so a trailing comment cannot hide the next clause. */
function joinTableClauses(clauses: readonly SqlFragment[], separator?: SqlFragment): SqlFragment {
  if (clauses.length === 0) {
    return sql``
  }
  const parts = clauses.map((clause, index) =>
    index < clauses.length - 1 && sqlText(clause).includes("--") ? sql`${clause}\n` : clause,
  )
  return joinSql(parts, separator)
}
