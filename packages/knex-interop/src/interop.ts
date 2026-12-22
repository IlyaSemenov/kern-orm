import type { Database } from "kern-db"
import type { Knex } from "knex"
import pg from "pg"

import { createClientClass } from "./client"
import type { KnexInternals, Transactor } from "./knex-internals"
import { installedKnex } from "./knex-internals"
import { rejectTransactionsWithoutCallback } from "./transaction"
import { createUnsupportedError } from "./unsupported"
import type { TypeParsers } from "./values"

/** Options of Knex that configure its own connections. */
const connectionOptions = [
  "client",
  "dialect",
  "connection",
  "pool",
  "searchPath",
  "acquireConnectionTimeout",
] as const satisfies (keyof Knex.Config)[]

/** Options of `createKnexInterop`. */
export interface KnexInteropOptions {
  /**
   * Parsers of the values of results, `types` of `pg` by default, with the parsers that `setTypeParser` set.
   *
   * Pass the `types` of your copy of `pg` when the package resolves another one.
   */
  types?: TypeParsers
  /** Options of Knex, such as `postProcessResponse` and `wrapIdentifier`, apart from those of its connections, which the database has. */
  knex?: Omit<Knex.Config, (typeof connectionOptions)[number]>
}

/**
 * Creates a Knex instance whose queries and transactions run on `database`, such as for `Model.knex()` of Objection.
 *
 * It opens no connections, so destroying it does not close the database.
 */
export function createKnexInterop(database: Database, options: KnexInteropOptions = {}): Knex {
  return createInterop(installedKnex, database, options)
}

/** Creates the instance of `createKnexInterop` from the Knex of `internals`, so that the tests can run several versions of Knex. */
export function createInterop(
  internals: KnexInternals,
  database: Database,
  { types = pg.types, knex: config = {} }: KnexInteropOptions,
): Knex {
  for (const option of [...connectionOptions, "connectionPool"]) {
    if ((config as Record<string, unknown>)[option] !== undefined) {
      throw createUnsupportedError(
        `the ${option} option of Knex; configure the driver of the database`,
      )
    }
  }
  const knex = internals.Knex({ ...config, client: createClientClass(internals, database, types) })
  rejectTransactionsWithoutCallback(knex as unknown as Transactor)
  return knex
}
