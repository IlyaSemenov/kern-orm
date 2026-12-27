import type { Database, DatabaseOptions, Driver } from "kern-db"
import { createDatabase } from "kern-db"
import type { OrchidORM, OrchidORMSetupOptions, OrmTableThunks } from "orchid-orm"
import type { PostgresJsAdapterOptions } from "orchid-orm/postgres-js"
import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"
import type { Sql } from "postgres"

import { rejectUnsupported } from "./adapter"
import { createOrchidDb } from "./orchid"
import { createOrchidPostgresJsDriver } from "./postgres-js"

/** Connection options of Orchid's postgres.js adapter that the shared pool does not support, with their replacements where they have one. */
const unsupportedConnectionOptions = {
  schema: "connection.schema; use orchid.schema",
  setConfig: "connection.setConfig; set the settings in connection.connection",
  connectRetry: "connection.connectRetry",
  types: "connection.types",
} satisfies Partial<Record<keyof PostgresJsAdapterOptions, string>>

/** Shared database and Orchid instance; close either one to close their single pool. */
export interface OrchidInterop<T extends OrmTableThunks, V extends OrmTableThunks = {}> {
  /** Kern database to bind schemas to and use for transactions and test helpers. */
  database: Database
  /** Orchid instance using the same database for queries and transactions. */
  orchid: OrchidORM<T, V>
  /**
   * Creates a driver connected to the database `name` with the options of `connection`, with a pool of its own, which closes with the driver.
   * Pass it as `connect` to `wrapTestWithCommits`: Orchid queries with values run only on such a driver.
   */
  connectToDatabase: (name: string) => Driver
}

/** Connection, database lifecycle, and Orchid query options of the shared database. */
export interface OrchidInteropOptions<V extends OrmTableThunks = {}> {
  /** postgres.js connection options, configured with Orchid's codecs. */
  connection: Omit<PostgresJsAdapterOptions, keyof typeof unsupportedConnectionOptions>
  /** Kern lifecycle options, including `test: true` for its transaction test helpers. */
  database?: Omit<DatabaseOptions, "driver">
  /** Orchid schema, logging, table, and view options. */
  orchid?: OrchidORMSetupOptions<V> & { db?: never }
}

/**
 * Opens one postgres.js pool for Kern and existing Orchid tables, with transactions owned by Kern.
 * Connects to the database before returning; close `database` or `orchid` when finished.
 * A failed initialization closes the pool; if closing fails too, it rejects with a `SuppressedError` whose `error` is the error of closing and `suppressed` the error of the initialization.
 */
export async function createOrchidInterop<T extends OrmTableThunks, V extends OrmTableThunks = {}>(
  options: OrchidInteropOptions<V>,
  tables: T,
): Promise<OrchidInterop<T, V>> {
  for (const key in unsupportedConnectionOptions) {
    if ((options.connection as Record<string, unknown>)[key] !== undefined) {
      rejectUnsupported(
        unsupportedConnectionOptions[key as keyof typeof unsupportedConnectionOptions],
      )
    }
  }
  const { connection } = options
  const client = PostgresJsAdapter.configure(connection) as Sql
  let database: Database | undefined
  try {
    database = createDatabase({ ...options.database, driver: createOrchidPostgresJsDriver(client) })
    // Connect now so that initialization fails if the database is unreachable.
    await client.unsafe("SELECT 1").execute()
    const orchid = createOrchidDb(database, client, tables, options.orchid)
    return {
      database,
      orchid,
      connectToDatabase(name) {
        const copy: PostgresJsAdapterOptions = {
          ...connection,
          database: name,
          // postgres.js prefers these startup parameters to the option, and adds `database` of the query string of the URL to them.
          connection: { ...connection.connection, database: name },
        }
        return createOrchidPostgresJsDriver(PostgresJsAdapter.configure(copy) as Sql)
      },
    }
  } catch (error) {
    try {
      await (database ? database.close() : client.end())
    } catch (cleanup) {
      throw new SuppressedError(
        cleanup,
        error,
        "Could not close the connection pool after initialization failed",
      )
    }
    throw error
  }
}
