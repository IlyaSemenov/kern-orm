// The client and transaction classes of Knex, typed here because Knex publishes no types of its internal modules.
// The adapter extends them so that Kern owns every transaction: contributing/decisions/transactions/knex-adapter.md

import type { Knex as KnexTypes } from "knex"
import Knex from "knex"
// @ts-expect-error -- Knex publishes no types of its internal modules.
import PgTransaction from "knex/lib/dialects/postgres/execution/pg-transaction.js"
// @ts-expect-error -- Knex publishes no types of its internal modules.
import PgClient from "knex/lib/dialects/postgres/index.js"

/** Query that Knex passes to its client: its SQL with `$1` placeholders, and the response that the client adds. */
export interface KnexQuery {
  sql: string
  bindings?: readonly unknown[] | null
  /** Options of `options()` of a builder, which Knex passes to the client of PostgreSQL. */
  options?: Record<string, unknown>
  response?: unknown
}

/** `trx` of a transaction with the members that the types of Knex omit. */
export interface Transactor extends KnexTypes.Transaction {
  context: TransactionContext
}

/** Object that the methods of a Knex instance or a `trx` run on. */
export interface TransactionContext {
  /** Starts the transaction of `transaction`, without `container` for a call without a callback. */
  _transaction: (
    container: Container | null | undefined,
    ...rest: unknown[]
  ) => PromiseLike<unknown>
  /** Copies the instance with user parameters; the copy has a context of its own. */
  withUserParams: (params: Record<string, unknown>) => Pick<Transactor, "context">
}

/** Callback of a transaction. */
export type Container = (trx: Transactor) => unknown

/** Options of a transaction that Knex passes to its class. */
export interface TransactionConfig {
  isolationLevel?: string
  readOnly?: boolean
  connection?: unknown
  doNotRejectOnRollback?: boolean
}

/** Instance of the PostgreSQL client of Knex. */
export interface PgClientInstance {
  canCancelQuery: boolean
}

/** Instance of the PostgreSQL transaction of Knex, with the members that the transaction of Kern uses or replaces. */
export interface PgTransactionInstance<Self> {
  readonly txid: string
  readonly outerTx: Self | null
  readonly doNotRejectOnRollback: boolean
  /** Client of `trx`, which Knex sets once the transaction has its connection. */
  trxClient: { query: (connection: unknown, query: unknown) => Promise<unknown> }
  /** Whether the transaction has ended: Knex rejects the later queries of its `trx`. */
  _completed: boolean
  /** Resolves the callback of `acquireConnection`. */
  _resolver: (value?: unknown) => void
  /** Rejects the callback of `acquireConnection`. */
  _rejecter: (error: unknown) => void
  isCompleted(): boolean
  /** Runs the transaction, once the sibling before it in `outerTx` has ended. */
  _evaluateContainer(config: TransactionConfig, container: Container): Promise<unknown>
}

/** Modules of one version of Knex, which the client extends. */
export interface KnexInternals {
  Knex: (config: KnexTypes.Config) => KnexTypes
  PgClient: new (config: KnexTypes.Config) => PgClientInstance
  PgTransaction: new (
    client: unknown,
    container: Container,
    config: TransactionConfig,
    outerTx: unknown,
  ) => PgTransactionInstance<any>
}

/** Knex of the application, the peer dependency of the package. */
export const installedKnex: KnexInternals = { Knex, PgClient, PgTransaction }
