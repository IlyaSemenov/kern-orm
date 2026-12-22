import type { Database } from "kern-db"
import { createStatement } from "kern-db"
import { isTransactionControl } from "kern-db/builder"
import type { Knex } from "knex"

import { KernConnection } from "./connection"
import { toPgError } from "./errors"
import type { Container, KnexInternals, KnexQuery, TransactionConfig } from "./knex-internals"
import { createTransactionClass } from "./transaction"
import { createUnsupportedError } from "./unsupported"
import type { TypeParsers } from "./values"
import { encodeBindings, toPgResult } from "./values"

/**
 * Creates the class of a client of Knex that executes statements on `database` and has no pool.
 *
 * Knex creates the client of each `trx` from the prototype of the class without its constructor, so the class keeps `database` and `types` in its closure rather than in fields.
 */
export function createClientClass(
  { PgClient, PgTransaction }: Pick<KnexInternals, "PgClient" | "PgTransaction">,
  database: Database,
  types: TypeParsers,
): typeof Knex.Client {
  const KernTransaction = createTransactionClass(PgTransaction, database)

  class KernClient extends PgClient {
    transaction(container: Container, config: TransactionConfig, outerTx: unknown) {
      return new KernTransaction(this, container, config, outerTx)
    }

    /** Executes a query of a builder; `connection` tells the transaction of the `trx` that runs it. */
    async _query(connection: KernConnection, query: KnexQuery): Promise<KnexQuery> {
      if (!query.sql) throw new Error("The query is empty")
      for (const option in query.options) {
        throw createUnsupportedError(`the ${option} option of a query`)
      }
      if (isTransactionControl(query.sql)) {
        throw createUnsupportedError("transaction control statements; use knex.transaction")
      }
      const statement = createStatement(query.sql, encodeBindings(query.bindings))
      const execute = () => database.execute(statement)
      let result
      try {
        result = await (connection.scope
          ? connection.scope.run(execute)
          : KernTransaction.runWithoutTrx(execute))
      } catch (error) {
        throw toPgError(error)
      }
      query.response = toPgResult(result, types)
      return query
    }

    _stream(_connection: KernConnection, _query: KnexQuery, stream: NodeJS.WritableStream) {
      const error = createUnsupportedError("streaming")
      // Knex reports only a failure to get a connection on the stream by itself.
      stream.emit("error", error)
      return Promise.reject(error)
    }

    acquireConnection(): Promise<KernConnection> {
      return Promise.resolve(new KernConnection())
    }

    releaseConnection(): Promise<void> {
      return Promise.resolve()
    }

    /** Rejects a connection that code passes to a query or a transaction, whose statements would not run on it. */
    processPassedConnection(): never {
      throw createUnsupportedError("running a query on a given connection; use a transaction")
    }

    acquireRawConnection(): Promise<never> {
      return Promise.reject(createUnsupportedError("connections of its own"))
    }

    // The database owns the connections, so there is no pool to open or to close.
    initializePool(): void {}

    destroy(callback?: (error?: unknown) => void): Promise<void> {
      callback?.()
      return Promise.resolve()
    }
  }
  // Knex then rejects `timeout` with `cancel` when the query is built.
  KernClient.prototype.canCancelQuery = false

  return KernClient as unknown as typeof Knex.Client
}
