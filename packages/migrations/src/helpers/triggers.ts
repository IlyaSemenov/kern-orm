import type { Database, SqlFragment } from "kern-db"
import { identifier, joinSql, literal, sql, sqlText, unsafeSql } from "kern-db"

import type { MigrationStep } from "../migration"
import { checkOptions } from "../options"
import { endLineComment, isSqlInput, type SqlInput, toSqlText } from "../sql"

import { invertStep } from "./step"

/** Event that fires a trigger: `"insert"`, `"update"`, `"delete"`, `"truncate"`, or `{ update: columns }` for an update of any of `columns`. */
export type TriggerEvent =
  | "insert"
  | "update"
  | "delete"
  | "truncate"
  | { readonly update: readonly string[] }

/** Options of a trigger: when it fires, and the function that it executes. */
export interface TriggerOptions {
  /** Whether the trigger fires before, after, or instead of the event: `"instead of"` is for a view. */
  readonly timing: "before" | "after" | "instead of"
  /** Events that fire the trigger, such as `["insert", { update: ["state"] }]`. */
  readonly events: readonly TriggerEvent[]
  /** Whether the trigger fires for each row that the statement changes or once for the statement. */
  readonly forEach: "row" | "statement"
  /** SQL condition that fires the trigger only when it is true, such as `"NEW.state = 'pending'"`; the condition of a trigger for each row can reference `NEW` on insert and update and `OLD` on update and delete, and that of a trigger for each statement neither. */
  readonly when?: SqlInput
  /** Name of the trigger function. */
  readonly function: string
  /** Arguments that the trigger function receives as strings, such as in `TG_ARGV` of PL/pgSQL. */
  readonly arguments?: readonly string[]
}

/** Definition of a trigger that the trigger helpers create and drop: its table, its name, and its options, with the condition as a string. */
export interface TriggerDefinition extends Omit<TriggerOptions, "when"> {
  readonly table: string
  readonly name: string
  /** SQL condition that fires the trigger only when it is true, as in `TriggerOptions`. */
  readonly when?: string
}

const triggerOptionKeys: readonly string[] = [
  "timing",
  "events",
  "forEach",
  "when",
  "function",
  "arguments",
]

/**
 * Defines a trigger of table `table` for the trigger helpers, such as `createTrigger`.
 *
 * Export the definition from the module of the migration that creates the trigger, so that a later migration that drops the trigger imports it.
 * It throws for an empty name and for an invalid option.
 */
export function defineTrigger(
  table: string,
  name: string,
  options: TriggerOptions,
): TriggerDefinition {
  const unknownKey = Object.keys(options).find(key => !triggerOptionKeys.includes(key))
  if (unknownKey !== undefined) {
    throw new Error(`Invalid trigger ${name} of table ${table}: unknown option ${unknownKey}`)
  }
  const { when, ...rest } = options
  // The definition keeps the condition as a string, so that a later migration that imports it reads SQL; `formatTrigger` rejects a condition of another kind.
  const definition = (
    isSqlInput(when) ? { table, name, ...rest, when: toSqlText(when) } : { table, name, ...options }
  ) as TriggerDefinition
  formatTrigger(definition)
  return definition
}

/**
 * Builds a step that creates a trigger, and drops it on rollback.
 *
 * Rollback drops only the trigger, and keeps its function and the other triggers of the table.
 * It throws for an empty name and for an invalid option.
 */
export function createTrigger(definition: TriggerDefinition): MigrationStep {
  return {
    up: sqlText`CREATE TRIGGER ${formatTrigger(definition)}`,
    down: sqlText`DROP TRIGGER ${identifier(definition.name)} ON ${identifier(definition.table)}`,
  }
}

/**
 * Builds a step that drops a trigger, and creates it again on rollback as `createTrigger` of the same definition does.
 *
 * Rollback creates the trigger enabled, so combine the step with `changeTriggerModes` to restore another mode, and restores nothing else that the definition does not describe, such as its comment.
 */
export function dropTrigger(definition: TriggerDefinition): MigrationStep {
  return invertStep(createTrigger(definition))
}

const triggerDefinitionKeys: readonly string[] = ["table", "name", ...triggerOptionKeys]

// Keywords of the options of a trigger by their values.
const timingKeywords: Readonly<Record<string, string>> = {
  before: "BEFORE",
  after: "AFTER",
  "instead of": "INSTEAD OF",
}
const eventKeywords: Readonly<Record<string, string>> = {
  insert: "INSERT",
  update: "UPDATE",
  delete: "DELETE",
  truncate: "TRUNCATE",
}
const forEachKeywords: Readonly<Record<string, string>> = {
  row: "ROW",
  statement: "STATEMENT",
}

/**
 * Builds the SQL of a trigger that follows `CREATE TRIGGER`: its name, its timing and events, its table, and the rest of its options.
 *
 * It throws for an unknown property, such as a misspelled `when`, which the trigger would otherwise lack, and for an invalid option, such as from JavaScript or a combination that PostgreSQL rejects only when the step runs, such as on rollback of `dropTrigger`.
 */
function formatTrigger(definition: TriggerDefinition): SqlFragment {
  const { table, name } = definition
  const describe = (problem: string) =>
    new Error(`Invalid trigger ${String(name)} of table ${String(table)}: ${problem}`)
  const triggerName = identifier(name)
  const tableName = identifier(table)
  const unknownKey = Object.keys(definition).find(key => !triggerDefinitionKeys.includes(key))
  if (unknownKey !== undefined) {
    throw describe(`unknown option ${unknownKey}`)
  }
  const { timing, events, forEach, when, function: functionName } = definition
  const timingKeyword = lookUpKeyword(timingKeywords, timing)
  if (timingKeyword === undefined) {
    throw describe("timing must be before, after, or instead of")
  }
  const forEachKeyword = lookUpKeyword(forEachKeywords, forEach)
  if (forEachKeyword === undefined) {
    throw describe("forEach must be row or statement")
  }
  if (when !== undefined && !isSqlInput(when)) {
    throw describe("when must be a string or a SQL fragment")
  }
  const eventList = formatEvents(events, describe)
  if (events.includes("truncate") && forEach !== "statement") {
    throw describe("a truncate trigger must be for each statement")
  }
  if (timing === "instead of") {
    if (forEach !== "row") {
      throw describe("an instead of trigger must be for each row")
    }
    if (when !== undefined) {
      throw describe("an instead of trigger takes no when")
    }
    if (events.some(event => typeof event === "object")) {
      throw describe("an instead of trigger takes no columns of update")
    }
  }
  const lines: SqlFragment[] = [
    triggerName,
    sql`${unsafeSql(timingKeyword)} ${eventList} ON ${tableName}`,
    sql`FOR EACH ${unsafeSql(forEachKeyword)}`,
  ]
  if (when !== undefined) {
    lines.push(sql`WHEN (${unsafeSql(endLineComment(toSqlText(when)))})`)
  }
  lines.push(
    sql`EXECUTE FUNCTION ${identifier(functionName)}(${formatArguments(definition.arguments, describe)})`,
  )
  return joinSql(lines, sql`\n`)
}

/** Builds the events of a trigger joined with `OR`, such as `INSERT OR UPDATE OF "state"`, and throws for an invalid, empty, or repeated event or column. */
function formatEvents(
  events: readonly TriggerEvent[],
  describe: (problem: string) => Error,
): SqlFragment {
  if (!Array.isArray(events) || events.length === 0) {
    throw describe("events must be a non-empty array")
  }
  const seen: string[] = []
  const parts: SqlFragment[] = []
  for (const event of events) {
    const kind = typeof event === "string" ? event : "update"
    if (
      typeof event === "string"
        ? lookUpKeyword(eventKeywords, event) === undefined
        : !isUpdateOfColumns(event)
    ) {
      throw describe("each event must be insert, update, delete, truncate, or { update: columns }")
    }
    // PostgreSQL rejects a repeated event, also `update` in both forms, only when the step runs.
    if (seen.includes(kind)) {
      throw describe(`event ${kind} is repeated`)
    }
    seen.push(kind)
    if (typeof event === "string") {
      parts.push(unsafeSql(eventKeywords[event]!))
      continue
    }
    const { update: columns } = event
    if (columns.length === 0) {
      throw describe("the columns of update must be a non-empty array")
    }
    const names: SqlFragment[] = []
    for (let index = 0; index < columns.length; index++) {
      if (columns.indexOf(columns[index]!) !== index) {
        throw describe(`column ${columns[index]} of update is repeated`)
      }
      names.push(identifier(columns[index]!))
    }
    parts.push(sql`UPDATE OF ${joinSql(names)}`)
  }
  return joinSql(parts, sql` OR `)
}

/** Tells whether `event` is `{ update: columns }` with an array of columns and no other property. */
function isUpdateOfColumns(event: unknown): event is { readonly update: readonly string[] } {
  if (typeof event !== "object" || event === null) {
    return false
  }
  const keys = Object.keys(event)
  return (
    keys.length === 1 &&
    keys[0] === "update" &&
    Array.isArray((event as { update: unknown }).update)
  )
}

/** Builds the arguments of a trigger function as string literals, and throws for arguments that are not an array of strings. */
function formatArguments(
  args: readonly string[] | undefined,
  describe: (problem: string) => Error,
): SqlFragment {
  if (args === undefined || (Array.isArray(args) && args.length === 0)) {
    return sql``
  }
  if (!Array.isArray(args) || args.some(argument => typeof argument !== "string")) {
    throw describe("arguments must be an array of strings")
  }
  const literals: SqlFragment[] = []
  for (const argument of args) {
    literals.push(literal(argument))
  }
  return joinSql(literals)
}

/** Gives the keyword of `value` in `keywords`, or `undefined` for a value that it lacks, such as `"toString"`. */
function lookUpKeyword<T extends string>(
  keywords: Readonly<Record<string, T>>,
  value: unknown,
): T | undefined {
  return typeof value === "string" && Object.hasOwn(keywords, value) ? keywords[value] : undefined
}

/**
 * Mode of a trigger, which tells whether it fires by the setting `session_replication_role`: `"enabled"` in the modes `origin` and `local`, the default, `"replica"` in the mode `replica`, `"always"` in every mode, and `"disabled"` in none.
 *
 * `pg_trigger.tgenabled` gives the modes as `O`, `R`, `A`, and `D`.
 */
export type TriggerMode = "enabled" | "replica" | "always" | "disabled"

// Actions of `ALTER TABLE` that set each mode of a trigger.
const modeActions: Readonly<Record<string, string>> = {
  enabled: "ENABLE",
  replica: "ENABLE REPLICA",
  always: "ENABLE ALWAYS",
  disabled: "DISABLE",
}

/** Options of `buildTriggerModesSql` and `readTriggerModes`. */
export interface TriggerModesOptions {
  /** PostgreSQL schema that qualifies the name of the table, for code that runs outside the search path of a migration; without it, the table resolves by the search path. */
  readonly schema?: string
}

/**
 * Builds the SQL text of one `ALTER TABLE` that sets the modes of the triggers of table `table`, such as `{ job_inserted: "enabled", job_updated: "enabled" }`, and changes no other trigger.
 *
 * Run it with `script` of a database, such as in a transaction of the application.
 * The statement locks the table in mode `SHARE ROW EXCLUSIVE` until its transaction ends, which blocks writes to the table, and requires that the role own the table.
 * On a partitioned table, it also sets the modes of the clones of the triggers on the partitions.
 * It throws for empty modes and for an unknown mode.
 */
export function buildTriggerModesSql(
  table: string,
  modes: Readonly<Record<string, TriggerMode>>,
  options: TriggerModesOptions = {},
): string {
  checkOptions("buildTriggerModesSql", options, { schema: true })
  const describe = (problem: string) =>
    new Error(`Cannot set the modes of the triggers of table ${table}: ${problem}`)
  const { schema } = options
  const tableName = schema === undefined ? identifier(table) : identifier(schema, table)
  const actions: SqlFragment[] = []
  for (const [trigger, mode] of Object.entries(modes)) {
    const action = lookUpKeyword(modeActions, mode)
    if (action === undefined) {
      throw describe(
        `mode ${String(mode)} of trigger ${trigger} must be enabled, replica, always, or disabled`,
      )
    }
    actions.push(sql`${unsafeSql(action)} TRIGGER ${identifier(trigger)}`)
  }
  if (actions.length === 0) {
    throw describe("the modes are empty")
  }
  return sqlText`ALTER TABLE ${tableName} ${joinSql(actions)}`
}

// Modes of a trigger by the letters of `pg_trigger.tgenabled`.
const modesOfLetters: Readonly<Record<string, TriggerMode>> = {
  O: "enabled",
  R: "replica",
  A: "always",
  D: "disabled",
}

// Reads the kind of the relation of a name and its triggers: no row when the name does not resolve, and one row without a trigger when the relation has none.
// It takes the first relation with that name, regardless of its kind, as PostgreSQL resolves the name of `ALTER TABLE`, so that an index that hides a table of a later schema is not skipped.
// It names the functions and types of `pg_catalog` with their schema, so that a function or a type of the same name in a schema that the search path lists before `pg_catalog`, such as the type of a table `name`, does not replace them.
// `current_schemas(true)` gives the search path in the order of PostgreSQL, with `pg_catalog` and the temporary schema of the session where it searches them, and `pg_temp` names the temporary schema of the session.
// The casts to `name` truncate a long name as PostgreSQL truncates an identifier.
const readTriggerModesText = `SELECT relation.relkind::pg_catalog.text, trigger.tgname, trigger.tgenabled::pg_catalog.text
FROM (
  SELECT class.oid, class.relkind
  FROM (
    SELECT CASE
      WHEN $1::pg_catalog.name IS NULL THEN pg_catalog.current_schemas(true)
      WHEN $1::pg_catalog.name = 'pg_temp' THEN ARRAY(SELECT nspname FROM pg_catalog.pg_namespace WHERE oid = pg_catalog.pg_my_temp_schema())
      ELSE ARRAY[$1::pg_catalog.name]
    END AS names
  ) AS path
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.nspname = ANY (path.names)
  JOIN pg_catalog.pg_class AS class ON class.relnamespace = namespace.oid AND class.relname = $2::pg_catalog.name
  ORDER BY pg_catalog.array_position(path.names, namespace.nspname)
  LIMIT 1
) AS relation
LEFT JOIN pg_catalog.pg_trigger AS trigger ON trigger.tgrelid = relation.oid AND NOT trigger.tgisinternal`

// Kinds of the relations that can have triggers: tables, partitioned tables, views, and foreign tables.
const triggerRelationKinds: readonly string[] = ["r", "p", "v", "f"]

/**
 * Reads the modes of the triggers of table `table` by their names, such as `{ job_inserted: "disabled", job_updated: "enabled" }`, in the shape that `buildTriggerModesSql` takes.
 *
 * It runs in the current transaction of the database, if any, also on a database of another copy of `kern-db`.
 * It reads the catalog of PostgreSQL alone, so the role needs no privilege on the table, and it waits for no lock of the table, also while an `ALTER TABLE` of another session waits for one.
 * It leaves out the internal triggers of PostgreSQL, such as those of foreign keys, and on a partitioned table, the clones of its triggers on the partitions.
 * The record has no prototype, so it keeps a trigger named `__proto__` and gives `undefined` for a name that no trigger has, such as `toString`.
 * Check whether the record has a trigger with `Object.hasOwn(modes, trigger)` or `trigger in modes`: it has no `hasOwnProperty` method.
 * It throws when the table does not exist, or when its name resolves to a relation of another kind, such as an index, after a statement that succeeds, so that an enclosing transaction stays usable.
 */
export async function readTriggerModes(
  database: Database,
  table: string,
  options: TriggerModesOptions = {},
): Promise<Record<string, TriggerMode>> {
  checkOptions("readTriggerModes", options, { schema: true })
  const { schema } = options
  // `execute` gives the values as text and runs on a database of any copy of `kern-db`, as the statements of the migrator do.
  const { rows } = await database.execute({
    text: readTriggerModesText,
    parameters: [schema ?? null, table],
  })
  const tableName = schema === undefined ? table : `${schema}.${table}`
  if (rows.length === 0) {
    throw new Error(
      `Cannot read the modes of the triggers of table ${tableName}: the table does not exist`,
    )
  }
  if (!triggerRelationKinds.includes(rows[0]![0]!)) {
    throw new Error(
      `Cannot read the modes of the triggers of table ${tableName}: the name does not resolve to a table, view, or foreign table`,
    )
  }
  const modes: Record<string, TriggerMode> = Object.create(null)
  for (const row of rows) {
    const name = row[1]!
    // The row of a relation without triggers.
    if (name === null) {
      continue
    }
    const letter = row[2]
    const mode = lookUpKeyword(modesOfLetters, letter)
    if (mode === undefined) {
      throw new Error(
        `Cannot read the mode of trigger ${name} of table ${tableName}: unknown mode ${String(letter)}`,
      )
    }
    modes[name] = mode
  }
  return modes
}

/** Change of the mode of a trigger that `changeTriggerModes` makes: its mode before and after the change. */
export type TriggerModeChange = readonly [from: TriggerMode, to: TriggerMode]

/**
 * Builds a step that changes the modes of the triggers of table `table` in one `ALTER TABLE`, and changes them back on rollback.
 *
 * `changes` gives the modes of each trigger before and after the change by its name, such as `{ job_inserted: ["enabled", "disabled"] }`; it changes no other trigger.
 * On a partitioned table, it also changes the clones of the triggers on the partitions, and rollback gives them the mode before the change of their trigger.
 * It throws for empty changes, for an unknown mode, and for a change to the same mode.
 */
export function changeTriggerModes(
  table: string,
  changes: Readonly<Record<string, TriggerModeChange>>,
): MigrationStep {
  // Records without a prototype keep a trigger named `__proto__`, which an assignment to a plain object would drop.
  const from: Record<string, TriggerMode> = Object.create(null)
  const to: Record<string, TriggerMode> = Object.create(null)
  for (const [trigger, change] of Object.entries(changes)) {
    if (!Array.isArray(change) || change.length !== 2) {
      throw new Error(
        `Cannot change the mode of trigger ${trigger} of table ${table}: give its modes before and after the change`,
      )
    }
    if (change[0] === change[1]) {
      throw new Error(
        `Cannot change the mode of trigger ${trigger} of table ${table}: it changes from mode ${String(change[0])} to the same mode`,
      )
    }
    from[trigger] = change[0]
    to[trigger] = change[1]
  }
  return { up: buildTriggerModesSql(table, to), down: buildTriggerModesSql(table, from) }
}
