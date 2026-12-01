import type { SqlFragment } from "kern-db"
import { identifier, joinSql, sql, sqlText, unsafeSql } from "kern-db"

import type { MigrationStep } from "../migration"

import { checkColumnChange, type ColumnChange, pushColumnActions } from "./column-changes"
import { createSingletonIndex } from "./indexes"
import { combineSteps, invertStep } from "./step"

/** Options of `createTable` and `dropTable`. */
export interface TableOptions {
  /** Constraints of the table by name, each a SQL definition, such as `{ form_field_position_key: "UNIQUE (form_id, position)" }`. */
  constraints?: Readonly<Record<string, string>>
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
  columns: Readonly<Record<string, string>>,
  options: TableOptions = {},
): MigrationStep {
  const lines: SqlFragment[] = []
  for (const [column, definition] of Object.entries(columns)) {
    lines.push(sql`${identifier(column)} ${unsafeSql(definition)}`)
  }
  for (const [name, definition] of Object.entries(options.constraints ?? {})) {
    lines.push(sql`CONSTRAINT ${identifier(name)} ${unsafeSql(definition)}`)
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
  columns: Readonly<Record<string, string>>,
  options: TableOptions = {},
): MigrationStep {
  return invertStep(createTable(table, columns, options))
}

/** Builds a step that renames a table, and renames it back on rollback. */
export function renameTable(from: string, to: string): MigrationStep {
  return {
    up: sqlText`ALTER TABLE ${identifier(from)} RENAME TO ${identifier(to)}`,
    down: sqlText`ALTER TABLE ${identifier(to)} RENAME TO ${identifier(from)}`,
  }
}

/** Changes of a table that `alterTable` makes, each a record of columns or constraints by name. */
export interface TableChanges {
  /** Columns to drop, with their definitions for rollback. */
  dropColumns?: Readonly<Record<string, string>>
  /** Constraints to drop, with their definitions for rollback. */
  dropConstraints?: Readonly<Record<string, string>>
  /** Columns to change, each with its states before and after the change as `changeColumns` takes them. */
  changeColumns?: Readonly<Record<string, ColumnChange>>
  /** Columns to add, such as `{ slug: "text" }`. */
  addColumns?: Readonly<Record<string, string>>
  /** Constraints to add, such as `{ form_price_check: "CHECK (price > 0)" }`. */
  addConstraints?: Readonly<Record<string, string>>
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
 * Rollback recreates the columns and constraints of `dropColumns` and `dropConstraints` from their definitions; it does not restore the values of the columns.
 * It throws for an unknown change, when the changes are empty, for a change that `changeColumn` rejects, and for a changed column that the step also drops or adds.
 */
export function alterTable(table: string, changes: TableChanges): MigrationStep {
  const unknownKey = Object.keys(changes).find(key => !tableChangeKeys.has(key))
  if (unknownKey !== undefined) {
    throw new Error(`Cannot alter table ${table}: unknown change ${unknownKey}`)
  }
  const up: SqlFragment[] = []
  const down: SqlFragment[] = []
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
      const from = change[0]
      const to = change[1]
      checkColumnChange(table, column, from, to)
      pushColumnActions(up, column, from, to)
      pushColumnActions(down, column, to, from)
    }
  }
  pushAdds(up, "COLUMN", changes.addColumns)
  pushAdds(up, "CONSTRAINT", changes.addConstraints)
  pushAdds(down, "COLUMN", changes.dropColumns)
  pushAdds(down, "CONSTRAINT", changes.dropConstraints)
  if (up.length === 0) {
    throw new Error(`Cannot alter table ${table}: the changes are empty`)
  }
  return { up: buildAlterTable(table, up), down: buildAlterTable(table, down) }
}

/** Appends to `actions` an action that adds each column or constraint of `definitions`, in order. */
function pushAdds(
  actions: SqlFragment[],
  kind: "COLUMN" | "CONSTRAINT",
  definitions: Readonly<Record<string, string>> | undefined,
): void {
  if (definitions === undefined) {
    return
  }
  for (const [name, definition] of Object.entries(definitions)) {
    actions.push(sql`ADD ${unsafeSql(kind)} ${identifier(name)} ${unsafeSql(definition)}`)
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
  definitions: Readonly<Record<string, string>> | undefined,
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

/** Builds one `ALTER TABLE` of a table with its actions in their order, such as `ADD COLUMN "slug" text`. */
function buildAlterTable(table: string, actions: SqlFragment[]): string {
  return sqlText`ALTER TABLE ${identifier(table)} ${joinTableClauses(actions)}`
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
