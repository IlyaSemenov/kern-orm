import { createUnsupportedError } from "./unsupported"

/** Transaction of Knex that runs the statements of its connection. */
export interface StatementScope {
  readonly txid: string
  run<T>(operation: () => T): T
}

let connections = 0

/**
 * Connection that Knex passes with its queries, which stands for the connection that the database chooses for each statement.
 *
 * It has no methods of a client of PostgreSQL, so that code that borrows it from Knex learns that it cannot use it.
 */
export class KernConnection {
  /** Identifier of the connection in the events of Knex. */
  readonly __knexUid = `kern${++connections}`
  /** Identifier of the transaction in the events of Knex, `undefined` outside a transaction of Knex. */
  __knexTxId: string | undefined

  /** `scope` is the transaction of a connection of `trx`; the database routes the statements of a connection without one by their async context. */
  constructor(readonly scope?: StatementScope) {
    this.__knexTxId = scope?.txid
  }

  query(): never {
    throw createUnsupportedError("queries of a connection of its client; use knex.raw")
  }
}
