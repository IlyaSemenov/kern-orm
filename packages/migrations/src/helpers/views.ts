import type { SqlFragment } from "kern-db"
import { identifier, literal, sql, sqlText, unsafeSql } from "kern-db"

import type { MigrationStep } from "../migration"
import { checkOptions } from "../options"
import { type SqlInput, toSqlText } from "../sql"

import { invertStep } from "./step"

/** Options of a view. */
export interface ViewOptions {
  /** Rejects a row that an insert or an update through the view writes unless the condition of the view selects it: `"local"` checks the condition of this view, and `"cascaded"` also those of the views it selects from. */
  readonly checkOption?: "local" | "cascaded"
  /** Keeps the functions and operators of a query on the view that are not `LEAKPROOF` from seeing the rows that the conditions of the view hide, by applying those conditions first. */
  readonly securityBarrier?: boolean
  /** Checks the privileges and row-level security policies of the tables of the view against the user of the query rather than the owner of the view. */
  readonly securityInvoker?: boolean
}

/** Definition of a view that the view helpers create, drop, and replace: its name, its SQL query, and its options. */
export interface ViewDefinition {
  readonly name: string
  /** SQL query of the view, such as `"SELECT id, name FROM form WHERE published"`. */
  readonly query: string
  readonly options: ViewOptions
}

/** Options of `replaceView`. */
export interface ReplaceViewOptions {
  /**
   * How rollback restores the view of `from`: `"replace"`, by default, replaces the query and the options as `up` replaces them, which keeps the view; `"recreate"` drops the view and creates it again, for a change that PostgreSQL cannot replace back, such as when `to` appends columns.
   *
   * Recreating the view loses what the definition does not describe, such as its grants, comment, and triggers, and fails when other views depend on it.
   */
  readonly rollback?: "replace" | "recreate"
}

/**
 * Defines a view for the view helpers, such as `createView`.
 *
 * `query` is the SQL query of the view, such as `"SELECT id, name FROM form WHERE published"`.
 *
 * Export the definition from the module of the migration that creates or replaces the view, so that a later migration that replaces or drops the view imports its last definition.
 * It throws for an empty name and for unknown options or invalid option values.
 */
export function defineView(
  name: string,
  query: SqlInput,
  options: ViewOptions = {},
): ViewDefinition {
  identifier(name)
  formatViewParameters(name, options)
  return { name, query: toSqlText(query), options }
}

/**
 * Builds a step that creates a view, and drops it on rollback.
 *
 * Rollback fails when other views depend on the view.
 * It throws for an empty name and for unknown options or invalid option values.
 */
export function createView(definition: ViewDefinition): MigrationStep {
  return {
    up: sqlText`CREATE VIEW ${formatView(definition)}`,
    down: sqlText`DROP VIEW ${identifier(definition.name)}`,
  }
}

/**
 * Builds a step that drops a view, and creates it again on rollback as `createView` of the same definition does.
 *
 * The query of `definition` must give the columns that the view has.
 * When the view was created of `*` and the table has gained columns since, pass a definition whose query lists the columns of the view.
 * Rollback restores neither the grants on the view nor anything else that the definition does not describe, such as its comment and triggers.
 */
export function dropView(definition: ViewDefinition): MigrationStep {
  return invertStep(createView(definition))
}

/**
 * Builds a step that replaces a view of definition `from` with definition `to` by `CREATE OR REPLACE VIEW`, and restores `from` on rollback as `rollback` chooses.
 *
 * Replacing keeps the grants on the view, its comment, and its triggers, and requires the query of `to` to give the columns of the view with the same names, types, and collations in the same order, followed by any new columns.
 * To change the columns otherwise, drop the view with `dropView` and create it with `createView`.
 * `from` and `to` must give the same name, and the query of `from` must give the columns that the view has.
 * When the view was created of `*` and the table has gained columns since, pass as `from` a definition whose query lists the columns of the view.
 *
 * Each direction sets the options of the view to those of its definition, since `CREATE OR REPLACE VIEW` replaces the options that the view has, so `from` must give every option that the view has.
 * It throws for an unknown `rollback`, for definitions of different names, and for unknown options or invalid option values.
 */
export function replaceView(
  from: ViewDefinition,
  to: ViewDefinition,
  options: ReplaceViewOptions = {},
): MigrationStep {
  checkOptions("replaceView", options, { rollback: true })
  const { rollback = "replace" } = options
  if (rollback !== "replace" && rollback !== "recreate") {
    throw new Error(`Cannot replace view ${from.name}: unknown rollback ${String(rollback)}`)
  }
  if (from.name !== to.name) {
    throw new Error(
      `Cannot replace view ${from.name}: the definition that replaces it names view ${to.name}, and must name the same view`,
    )
  }
  // `CREATE OR REPLACE VIEW` creates a missing view, such as of a name with a typo, rather than failing as `DROP VIEW` does, so the cast first fails for a relation missing from the target schema.
  const check = sql`SELECT pg_catalog.format('%I.%I', pg_catalog.current_schema(), ${literal(from.name)})::pg_catalog.regclass\n;\n`
  return {
    up: sqlText`${check}CREATE OR REPLACE VIEW ${formatView(to)}`,
    down:
      rollback === "replace"
        ? sqlText`${check}CREATE OR REPLACE VIEW ${formatView(from)}`
        : sqlText`DROP VIEW ${identifier(from.name)}\n;\nCREATE VIEW ${formatView(from)}`,
  }
}

/** Builds the SQL of a view that follows `CREATE VIEW` or `CREATE OR REPLACE VIEW`: its name, its options, and its query. */
function formatView(definition: ViewDefinition): SqlFragment {
  return sql`${identifier(definition.name)}${unsafeSql(formatViewParameters(definition.name, definition.options))} AS ${unsafeSql(definition.query)}`
}

// Options of a view that take a Boolean, with the parameters of PostgreSQL that set them.
const booleanParameters = [
  ["securityBarrier", "security_barrier"],
  ["securityInvoker", "security_invoker"],
] as const

/**
 * Builds the `WITH` list of the options of view `name`, with the space before it, or an empty string when it gives none.
 *
 * It throws for unknown options and invalid option values, including those of a definition written as an object rather than with `defineView`.
 */
function formatViewParameters(name: string, options: ViewOptions): string {
  checkOptions(`view ${name}`, options, {
    checkOption: true,
    securityBarrier: true,
    securityInvoker: true,
  })
  const parameters: string[] = []
  const { checkOption } = options
  if (checkOption !== undefined) {
    if (checkOption !== "local" && checkOption !== "cascaded") {
      throw new Error(`Invalid options of view ${name}: checkOption must be local or cascaded`)
    }
    parameters.push(`check_option = '${checkOption}'`)
  }
  for (const [option, parameter] of booleanParameters) {
    const value = options[option]
    if (value !== undefined) {
      if (typeof value !== "boolean") {
        throw new Error(`Invalid options of view ${name}: ${option} must be a Boolean`)
      }
      parameters.push(`${parameter} = ${value}`)
    }
  }
  // The options go in `WITH` before the query rather than in `WITH CHECK OPTION` after it, which a query that ends with a line comment would comment out.
  return parameters.length === 0 ? "" : ` WITH (${parameters.join(", ")})`
}
