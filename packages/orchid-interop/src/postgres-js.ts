// Orchid statements whose values the codecs of postgres.js convert, and the driver of the pool that runs them.

import type { Database, Driver, SqlStatement } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import type postgres from "postgres"

import type { StatementRunner } from "./executor"

/** Parsers of the results of a postgres.js client by the OIDs of their types. */
type Parsers = postgres.ParsedOptions["parsers"]

/** Key of the execution of an Orchid statement. */
const orchidExecution = Symbol("orchidExecution")

/** Parameters and result parsers that the runner and the driver share for one Orchid statement. */
interface OrchidExecution {
  /** JavaScript values of the parameters, which postgres.js serializes. */
  readonly values: readonly unknown[]
  /**
   * Parsers of the client that ran the statement, which the driver sets.
   *
   * In a test that commits, it is not the client of the runner, and the OIDs of the types that a database defines differ between databases.
   */
  parsers?: Parsers
}

/** Statement of Orchid, whose parameters are JavaScript values rather than PostgreSQL text; `parameters` stays empty. */
interface OrchidStatement extends SqlStatement {
  readonly [orchidExecution]: OrchidExecution
}

/**
 * Creates a Kern driver over a postgres.js client that runs both the text statements of Kern and the statements of `createPostgresJsRunner`.
 *
 * With `postgresJsCodecs`, postgres.js serializes the values of an Orchid statement as when Orchid runs it on the client: by the types that PostgreSQL resolves for its parameters on the connection that runs it.
 * The runner takes the parsers of this client, also when the client is not its own.
 *
 * The function throws a `TypeError` for a client that transforms results.
 * Closing the driver ends the client.
 */
export function createOrchidPostgresJsDriver(client: postgres.Sql): Driver {
  const { parsers, transform } = client.options
  // `postgresJsDriver` rejects the transforms of columns and rows; it allows that of values, which it does not apply to its text results.
  if (transform.value.from) {
    // The callback can depend on table/attribute metadata that Kern's result contract does not expose.
    throw new TypeError(
      "The Kern Orchid adapter does not support the postgres.js transform of result values",
    )
  }
  return postgresJsDriver(client, {
    getNativeParameters(statement) {
      const execution = (statement as Partial<OrchidStatement>)[orchidExecution]
      if (!execution) return undefined
      // The driver asks for the values of every statement that it sends, so this tells the runner which client runs it.
      execution.parsers = parsers
      return execution.values
    },
  })
}

/**
 * Creates the runner of `postgresJsCodecs`: the configured Orchid postgres.js 4 client that runs a statement serializes its values, and its registry gives the parsers of the result.
 *
 * The database must run on the driver of `createOrchidPostgresJsDriver` over `client`, and its copies in tests that commit on such drivers over their own clients.
 * A statement that another driver or connection runs, such as that of an external transaction, takes the parsers of `client`.
 */
export function createPostgresJsRunner(database: Database, client: postgres.Sql): StatementRunner {
  const { parsers } = client.options
  return async (text, values) => {
    const execution: OrchidExecution = { values }
    const statement: OrchidStatement = { text, parameters: [], [orchidExecution]: execution }
    const result = await database.execute(statement)
    const registry = execution.parsers ?? parsers
    return { result, getParser: oid => registry[oid]! }
  }
}
