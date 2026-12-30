import type { Database, Driver, DriverResult, SqlFragment, SqlStatement } from "kern-db"
import {
  createDatabase,
  identifier,
  isDatabase,
  isDriver,
  joinSql,
  literal,
  queryOn,
  sql,
  sqlText,
} from "kern-db"

import type { MigrationHistory } from "./history"
import { compareMigrationNumbers, getMigrationNumber } from "./history"
import type { KnownOptions } from "./options"
import { checkNameOption, checkOptions } from "./options"
import { quoteDollar } from "./sql"

/**
 * Target of migrations: a database and a PostgreSQL schema, the target schema.
 *
 * A `Db` gives its database and its PostgreSQL schema; a `Database`, a `Driver`, or a `Db` bound without `schemaName`, targets `current_schema()`.
 * A call on a driver runs on a database that it creates over the driver, outside the transactions of any database of the application.
 */
export type MigrationTarget = Database | Driver | MigrationTargetDb

/** `Db` as a target of migrations; every `Db` fits it. */
export interface MigrationTargetDb {
  readonly $database: Database
  readonly $schemaName: string | undefined
}

/**
 * Checks whether `value` is a target of migrations: a `Db` of kern-orm, or a `Database` or a `Driver` of kern-db, such as to reject a client of PostgreSQL passed instead of its driver.
 *
 * It recognizes a `Db` by its database and the presence of `$schemaName`, which it does not read, since the schemaName callback may require the current tenant context.
 * Reading the database of a `Db` bound to a function that returns it calls that function, so the check throws what the function throws, such as outside the context that provides the database.
 */
export function isMigrationTarget(value: unknown): value is MigrationTarget {
  if (isDatabase(value) || isDriver(value)) {
    return true
  }
  const db = value as Partial<MigrationTargetDb> | null
  return (
    (typeof db === "object" || typeof db === "function") &&
    db !== null &&
    "$schemaName" in db &&
    isDatabase(db.$database)
  )
}

/**
 * Checks whether a target that `checkMigrationTarget` accepted is a `Db` rather than a `Database` or a `Driver`; it does not check that a value is a target.
 *
 * A database or a driver may also have the members of a `Db`, such as `$database`, so both take precedence wherever a call resolves the database and the PostgreSQL schema of a target.
 */
export function isMigrationTargetDb(target: MigrationTarget): target is MigrationTargetDb {
  return !isDatabase(target) && !isDriver(target)
}

/** Throws `TypeError` for a value that is not a target of migrations. */
export function checkMigrationTarget(target: unknown): asserts target is MigrationTarget {
  if (!isMigrationTarget(target)) {
    throw new TypeError(
      "The target of migrations must be a Db of kern-orm, or a Database or a driver of kern-db",
    )
  }
}

/**
 * Returns the database of a target of migrations: the database of a `Db`, a `Database` itself, or a new database over a `Driver` on each call.
 *
 * It throws `TypeError` for a value that is not a target.
 * It gives the database alone: the PostgreSQL schema of a `Db` is its `$schemaName`.
 * The database over a driver runs its statements outside the transactions of any database of the application, and must not be closed, since closing it would close the driver of the application.
 * It belongs to the copy of `kern-db` that `kern-migrations` uses, so it rejects types and SQL fragments of another copy.
 */
export function getTargetDatabase(target: MigrationTarget): Database {
  checkMigrationTarget(target)
  if (isMigrationTargetDb(target)) {
    return target.$database
  }
  // A database first, as in isMigrationTargetDb, since a database may have methods of a driver.
  return isDatabase(target) ? target : createDatabase({ driver: target })
}

/** Options of a call on a target. */
export interface MigrationTargetOptions {
  /** PostgreSQL schema of the target instead of that of its `Db`, such as the schema of a tenant that is being created. */
  schemaName?: string
}

/**
 * Checks the target of migrations first, and then the names of the options and `schemaName`, throwing `TypeError` for an invalid argument.
 *
 * The error of an unknown option names the function by `caller`, such as `migrate`.
 */
export function checkTargetArguments<Options extends MigrationTargetOptions>(
  caller: string,
  target: unknown,
  options: Options,
  known: KnownOptions<NoInfer<Options>>,
): asserts target is MigrationTarget {
  checkMigrationTarget(target)
  checkOptions(caller, options, known)
  checkNameOption("schemaName", options.schemaName)
}

/** Target whose PostgreSQL schema a call resolved at its start. */
export interface ResolvedTarget {
  readonly database: Database
  readonly schemaName: string
  readonly tableName: string
  /** Name of the table of versions qualified by the target schema, quoted. */
  readonly table: SqlFragment
  /** Search path of the migrations, as `createMigrationSearchPath` gives it. */
  readonly searchPath: readonly string[]
}

/**
 * Creates the search path of the migrations of PostgreSQL schema `schemaName`: the schema, followed by `laterSchemas`, the schemas of the history, and by `pg_temp`, the schema of the temporary objects of the session.
 *
 * PostgreSQL searches `pg_temp` first unless the search path lists it, so a temporary table of the session would take the place of a table of `schemaName` in a migration.
 * `pg_temp` among `laterSchemas` keeps its place, since PostgreSQL takes the first place of a schema listed twice.
 */
export function createMigrationSearchPath(
  schemaName: string,
  laterSchemas: readonly string[],
): string[] {
  return [schemaName, ...laterSchemas, "pg_temp"]
}

/** Versions of a target as a statement read them. */
export interface TargetVersions {
  readonly schemaExists: boolean
  readonly tableExists: boolean
  /** Keys that the table of versions has, in the order of their numbers, followed by keys of another form; none without the table. */
  readonly applied: readonly string[]
}

/** Target as the first read of a call found it. */
export interface OpenedTarget {
  readonly target: ResolvedTarget
  readonly versions: TargetVersions
  /** Isolation level of the transaction of the first read, such as `serializable`: of the enclosing transaction in a transaction block, and the default of the database outside one. */
  readonly isolation: string
}

/**
 * Resolves the PostgreSQL schema of `target` and reads its versions, outside a transaction of its own.
 *
 * It checks that the table of versions exists before reading it, since a failed statement would abort an enclosing transaction.
 */
export async function openTarget(
  target: MigrationTarget,
  history: MigrationHistory,
  options: MigrationTargetOptions,
): Promise<OpenedTarget> {
  const isDb = isMigrationTargetDb(target)
  const database = getTargetDatabase(target)
  // The function of `schemaName` of a Db is called once, so that the call keeps one schema.
  const schemaName = options.schemaName ?? (isDb ? target.$schemaName : undefined)
  const state = await readState(database, schemaName ?? null, history.tableName)
  const resolved: ResolvedTarget = {
    database,
    schemaName: state.schemaName,
    tableName: history.tableName,
    table: identifier(state.schemaName, history.tableName),
    searchPath: createMigrationSearchPath(state.schemaName, history.searchPath),
  }
  return {
    target: resolved,
    versions: await readApplied(resolved, state),
    isolation: state.isolation,
  }
}

/** Reads the versions of a resolved target again, such as after locking it. */
export async function readVersions(target: ResolvedTarget): Promise<TargetVersions> {
  const state = await readState(target.database, target.schemaName, target.tableName)
  return await readApplied(target, state)
}

/**
 * Creates the target schema and the table of versions that `versions` lacks.
 *
 * `IF NOT EXISTS` keeps a statement from failing when another process has created them meanwhile, which would abort an enclosing transaction.
 * Checking `versions` first keeps PostgreSQL from sending a notice of an existing schema, which postgres.js logs by default.
 */
export async function createVersionsTable(
  target: ResolvedTarget,
  versions: TargetVersions,
): Promise<void> {
  if (!versions.schemaExists) {
    await execute(target.database, buildCreateSchema(target.schemaName))
  }
  if (!versions.tableExists) {
    await execute(
      target.database,
      sqlText`CREATE TABLE IF NOT EXISTS ${target.table} (key text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    )
  }
}

/**
 * Builds a statement that creates schema `schemaName` unless it exists, checking it again under a transaction-level advisory lock of the schema.
 *
 * Histories of one target do not share the lock of the target, and `IF NOT EXISTS` misses a schema that another transaction has created and not committed, so without this lock a history that creates the schema while another one does fails on the unique index of `pg_namespace` once the other commits.
 * The lock lasts until the transaction of the statement ends, and the check under it sees a schema that another history committed meanwhile under `READ COMMITTED`, since each statement of the block takes a new snapshot.
 * The key of the lock includes the schema, so that targets of different schemas, such as new tenants, do not wait for each other.
 */
function buildCreateSchema(schemaName: string): string {
  const name = literal(schemaName)
  const lockKey = literal(`kern-migrations schema ${schemaName}`)
  return `DO ${quoteDollar(
    sqlText`BEGIN PERFORM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0)); IF NOT EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname = ${name}) THEN CREATE SCHEMA IF NOT EXISTS ${identifier(schemaName)}; END IF; END`,
  )}`
}

/** Records `keys` as applied in one statement, such as the key of a migration, or the keys that a baseline replaces. */
export async function insertVersions(
  target: ResolvedTarget,
  keys: readonly string[],
): Promise<void> {
  const values = joinSql(keys.map(key => sql`(${key})`))
  // The target may reject the table fragment from the migrator's copy of `kern-db`, so compile it with that copy.
  await queryOn(target.database)`INSERT INTO ${target.table} (key) VALUES ${values}`
}

/** Records `keys` as not applied in one statement. */
export async function deleteVersions(
  target: ResolvedTarget,
  keys: readonly string[],
): Promise<void> {
  // The target may reject the table fragment from the migrator's copy of `kern-db`, so compile it with that copy.
  await queryOn(target.database)`DELETE FROM ${target.table} WHERE key IN (${joinSql(keys)})`
}

/** Existence of the target schema and its table of versions, and the isolation level of the transaction that read it. */
interface TargetState {
  readonly schemaName: string
  readonly schemaExists: boolean
  readonly tableExists: boolean
  readonly isolation: string
}

/**
 * Resolves `schemaName`, or `current_schema()` when it is `null`, checks that the schema and its table of versions exist, and reads the isolation level of the transaction, in one statement.
 *
 * It reads `pg_catalog` rather than calling `to_regclass`, whose lookups in the catalog cache of the connection miss a schema that another transaction committed while this one waited for the lock of the target.
 * It rejects a schema or table name longer than `max_identifier_length` bytes, which PostgreSQL would truncate, so that the check never misses a schema or a table that the migrator created.
 */
async function readState(
  database: Database,
  schemaName: string | null,
  tableName: string,
): Promise<TargetState> {
  const { rows } = await execute(
    database,
    `SELECT target.name, namespace.oid IS NOT NULL, EXISTS (SELECT FROM pg_catalog.pg_class WHERE relnamespace = namespace.oid AND relname = $2::text), current_setting('max_identifier_length'), octet_length(target.name), octet_length($2::text), current_setting('transaction_isolation') FROM (SELECT coalesce($1::text, current_schema()) AS name) AS target LEFT JOIN pg_catalog.pg_namespace AS namespace ON namespace.nspname = target.name`,
    [schemaName, tableName],
  )
  const [name, schemaExists, tableExists, maxLength, schemaLength, tableLength, isolation] =
    rows[0]!
  if (name === null || name === undefined) {
    throw new Error(
      "Cannot resolve the target schema: current_schema() is NULL, since no schema of the search path exists; pass schemaName",
    )
  }
  const limit = Number(maxLength)
  for (const [kind, value, length] of [
    ["schema", name, schemaLength],
    ["table", tableName, tableLength],
  ] as const) {
    if (Number(length) > limit) {
      throw new Error(
        `Cannot use ${kind} name ${value}: it is longer than ${limit} bytes, and PostgreSQL would truncate it`,
      )
    }
  }
  return {
    schemaName: name,
    schemaExists: schemaExists === "t",
    tableExists: tableExists === "t",
    isolation: isolation!,
  }
}

/** Reads the applied keys of a target whose table of versions `state` found. */
async function readApplied(target: ResolvedTarget, state: TargetState): Promise<TargetVersions> {
  if (!state.tableExists) {
    return { schemaExists: state.schemaExists, tableExists: false, applied: [] }
  }
  const { rows } = await execute(target.database, sqlText`SELECT key FROM ${target.table}`)
  const applied = rows.map(row => row[0]!)
  applied.sort(compareKeys)
  return { schemaExists: true, tableExists: true, applied }
}

/** Compares migration keys by their numbers, putting keys of another form last. */
function compareKeys(left: string, right: string): number {
  const leftNumber = getMigrationNumber(left)
  const rightNumber = getMigrationNumber(right)
  if (leftNumber !== undefined && rightNumber !== undefined) {
    return compareMigrationNumbers(leftNumber, rightNumber)
  }
  if (leftNumber !== rightNumber) {
    return leftNumber === undefined ? 1 : -1
  }
  return left < right ? -1 : left > right ? 1 : 0
}

/** Executes a statement of the migrator; `execute` gives its values as text, which the migrator decodes without the types of `kern-db/types`. */
function execute(
  database: Database,
  text: string,
  parameters: SqlStatement["parameters"] = [],
): Promise<DriverResult> {
  return database.execute({ text, parameters })
}
