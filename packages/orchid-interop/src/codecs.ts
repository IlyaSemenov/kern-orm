import type { Database } from "kern-db"
import type { Adapter } from "orchid-orm"
import type { Sql } from "postgres"

import type { StatementRunner } from "./executor"

/** Key of the definition of codecs, which keeps it out of the public API. */
const definition = Symbol("orchidCodecs")

/** Definition of codecs: how Orchid builds queries for them, and how the adapter converts the values of statements. */
export interface CodecsDefinition {
  /** Driver adapter of Orchid that converts values in the same way, whose metadata tells Orchid how to build queries, such as whether the driver encodes JSON. */
  readonly driverAdapter: Adapter["driverAdapter"]
  /** Creates the runner that converts the values of the statements of `database`; `client` is the postgres.js client of its pool. */
  createRunner(database: Database, client: Sql): StatementRunner
}

/** Codecs of the parameters and results of Orchid queries, for the `codecs` option of `createOrchidInterop`: those of `postgresJsCodecs` or `nodePostgresCodecs`. */
export interface OrchidCodecs {
  readonly [definition]: CodecsDefinition
}

/** Creates codecs from their definition. */
export function createCodecs(codecs: CodecsDefinition): OrchidCodecs {
  return { [definition]: codecs }
}

/** Returns the definition of the `codecs` option, or throws a `TypeError` that names the factories when the value is not from one of them, such as when JavaScript code leaves the option out. */
export function readCodecs(codecs: OrchidCodecs): CodecsDefinition {
  const value = (codecs as OrchidCodecs | undefined)?.[definition]
  if (!value) {
    throw new TypeError(
      "createOrchidInterop() requires codecs: pass postgresJsCodecs() of @kern-orm/orchid-interop/codecs/postgres-js if the application used orchid-orm/postgres-js, or nodePostgresCodecs() of @kern-orm/orchid-interop/codecs/node-postgres if it used orchid-orm/node-postgres. With the wrong codecs, queries can store and compare wrong JSON values without an error.",
    )
  }
  return value
}
