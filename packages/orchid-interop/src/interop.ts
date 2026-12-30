import type { Database, DatabaseOptions, Driver } from "kern-db"
import { createDatabase } from "kern-db"
import type { OrchidORM, OrchidORMSetupOptions, OrmTableThunks } from "orchid-orm"
import type { PostgresJsAdapterOptions } from "orchid-orm/postgres-js"
import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"
import type { Sql } from "postgres"

import { rejectUnsupported } from "./adapter"
import type { OrchidCodecs } from "./codecs"
import { readCodecs } from "./codecs"
import { createOrchidDb } from "./orchid"
import { createOrchidPostgresJsDriver } from "./postgres-js"

/** Connection options of Orchid's postgres.js adapter that the shared pool does not support, with their replacements where they have one. */
const unsupportedConnectionOptions = {
  schema: "connection.schema; use the schema option of the Orchid instance",
  setConfig: "connection.setConfig; set the settings in connection.connection",
  connectRetry: "connection.connectRetry",
  types: "connection.types",
} satisfies Partial<Record<keyof PostgresJsAdapterOptions, string>>

/** Options of the shared database, its connection, and the codecs of Orchid queries. */
export interface OrchidInteropOptions {
  /** postgres.js connection options. */
  connection: Omit<PostgresJsAdapterOptions, keyof typeof unsupportedConnectionOptions>
  /**
   * Codecs of the parameters and results of Orchid queries, by the driver that the application used Orchid with:
   *
   * - `orchid-orm/postgres-js`: `postgresJsCodecs()` of `@kern-orm/orchid-interop/codecs/postgres-js`;
   * - `orchid-orm/node-postgres`: `nodePostgresCodecs()` of `@kern-orm/orchid-interop/codecs/node-postgres`.
   *
   * With the wrong codecs, queries can store and compare wrong JSON values without an error.
   */
  codecs: OrchidCodecs
  /** Kern lifecycle options, including `test: true` for its transaction test helpers. */
  database?: Omit<DatabaseOptions, "driver">
}

/** Options of an Orchid instance: schema, logging, table, and view options. */
export type OrchidInstanceOptions<V extends OrmTableThunks = {}> = OrchidORMSetupOptions<V> & {
  db?: never
}

/** Shared database and the function that creates Orchid instances over it. */
export interface OrchidInterop {
  /** Kern database to bind schemas to and use for transactions and test helpers; close it to close the pool. */
  database: Database
  /**
   * Creates an Orchid instance that uses the database for queries and transactions.
   * `$close` of the instance rejects, since other instances may use the same pool: close `database` instead.
   */
  createOrchid: <T extends OrmTableThunks, V extends OrmTableThunks = {}>(
    tables: T,
    options?: OrchidInstanceOptions<V>,
  ) => OrchidORM<T, V>
  /**
   * Creates a driver connected to the database `name` with the options of `connection`, with a pool of its own, which closes with the driver.
   * Pass it as `connect` to `wrapTestWithCommits`: with `postgresJsCodecs`, Orchid queries with values run only on such a driver.
   */
  connectToDatabase: (name: string) => Driver
}

/**
 * Opens one postgres.js pool for Kern and Orchid instances, with transactions owned by Kern.
 * Connects to the database before returning; close `database` when finished.
 * A failed initialization closes the pool; if closing fails too, it rejects with a `SuppressedError` whose `error` is the error of closing and `suppressed` the error of the initialization.
 */
export async function createOrchidInterop(options: OrchidInteropOptions): Promise<OrchidInterop> {
  for (const key in unsupportedConnectionOptions) {
    if ((options.connection as Record<string, unknown>)[key] !== undefined) {
      rejectUnsupported(
        unsupportedConnectionOptions[key as keyof typeof unsupportedConnectionOptions],
      )
    }
  }
  const codecs = readCodecs(options.codecs)
  const { connection } = options
  const client = PostgresJsAdapter.configure(connection) as Sql
  let database: Database | undefined
  try {
    database = createDatabase({ ...options.database, driver: createOrchidPostgresJsDriver(client) })
    // Connect now so that initialization fails if the database is unreachable.
    await client.unsafe("SELECT 1").execute()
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
  return {
    database,
    createOrchid: (tables, options) => createOrchidDb(database, client, codecs, tables, options),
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
}
