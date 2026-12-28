// External transactions of kern-db over the current transaction of a native Orchid ORM instance on postgres.js, which Orchid keeps owning.

import type { Database, ExternalConnection } from "kern-db"
import { runInExternalTransaction } from "kern-db"
import { postgresJsConnection } from "kern-db/postgres-js"
import type { Adapter, Query } from "orchid-orm"
import type { TransactionSql } from "postgres"

import type { CommitScope } from "./orchid-types"

/** Orchid ORM instance whose current transaction `runInOrchidTransaction` joins, such as of `createDb` or `orchidORM` of `orchid-orm/postgres-js`. */
export interface OrchidTransactionSource {
  /** Returns the adapter of the current transaction of Orchid, or the adapter of the pool outside one. */
  $getAdapter(): Adapter
}

/** Versions whose private transaction state `readTransactionClient` was tested with. */
const testedVersions = "Orchid ORM 1.79.3 (pqb 0.73.63) on postgres.js 4.4.0"

/**
 * Runs `callback` with a database that `runInExternalTransaction` of kern-db creates for the call, in the current transaction of the native Orchid ORM instance `orchid` on postgres.js, by the rules of the form that takes a database, such as to apply the migrations of a package in an application without a database of kern-db.
 *
 * The callback receives that database as its argument: it has no connections of its own, closes when the call settles, and schemas bound to another database do not join the transaction.
 */
export function runInOrchidTransaction<T>(
  orchid: OrchidTransactionSource,
  callback: (database: Database) => PromiseLike<T>,
): Promise<T>
/**
 * Runs `callback` in an external transaction of `database` over the current transaction of the native Orchid ORM instance `orchid` on postgres.js, so that the statements of kern-db in it commit or roll back with that transaction, which Orchid keeps owning.
 *
 * It joins the innermost transaction, savepoint, or test transaction of `orchid` that is running, such as of `$transaction` of an instance of `orchidORM`, `transaction` of an instance of `createDb`, or `testTransaction` of `orchid-orm`; `orchid` must be the instance that started it, such as the one passed to `testTransaction.start`.
 * The statements of `database` run on the postgres.js client of the current scope of Orchid, read for each statement, and those of Orchid in the callback keep running through Orchid.
 * After a statement of `database` failed on the client of the scope that runs the call, that scope can only roll back, also when the callback caught the error or a nested transaction of `database` rolled the statement back: postgres.js then rolls it back when it ends, and `$transaction` of Orchid rejects.
 * So that the code after the call does not continue in such a scope, `runInOrchidTransaction` rejects after a callback that resolved although such a statement failed, once the statements that the callback sent have settled; a callback that rejects keeps its error.
 * A failed statement that the callback of a nested `$transaction` of Orchid awaited, when that transaction started in `callback`, rolls back and rejects the nested transaction, and the enclosing scope can continue when `callback` catches that rejection.
 * A statement that fails after the callback of the nested `$transaction` resolved fails the enclosing scope, which then rolls back at its end, although `runInOrchidTransaction` may resolve.
 * The callbacks of `afterCommit` of `database` run once the outermost transaction of Orchid has committed, which resolves without waiting for them.
 * A callback added in a `$transaction` of Orchid that rolls back inside a nested transaction of `database` still runs if that nested transaction succeeds.
 * In a test transaction of Orchid with no `$transaction` around the call, `afterCommit` throws, since the code under test has no transaction that commits.
 * It rejects outside a transaction of Orchid with `TypeError`, and for an instance of `createOrchidInterop`, another driver of Orchid, or a version of Orchid whose private transaction state it does not recognize, with an `Error` that names the tested versions.
 */
export function runInOrchidTransaction<T>(
  orchid: OrchidTransactionSource,
  database: Database,
  callback: () => PromiseLike<T>,
): Promise<T>
export async function runInOrchidTransaction<T>(
  orchid: OrchidTransactionSource,
  ...rest: [(database: Database) => PromiseLike<T>] | [Database, () => PromiseLike<T>]
): Promise<T> {
  // The form tells by the number of its arguments rather than by the type of the second, which a callable object could fit either way.
  const runExternal: (connection: ExternalConnection) => Promise<T> =
    rest.length === 1
      ? connection => runInExternalTransaction(connection, rest[0])
      : connection => rest[0].externalTransaction(connection, rest[1])
  const scope = readTransactionClient(orchid)
  let failure: { error: unknown } | undefined
  let currentClient = scope
  let currentConnection = postgresJsConnection(scope)
  /** Statements sent on the connection that have not settled. */
  const pending = new Set<Promise<unknown>>()

  /** Runs `run` on the connection of the current client of Orchid's transaction, and records its failure on the client of the scope. */
  async function runStatement<R>(run: (connection: ExternalConnection) => Promise<R>): Promise<R> {
    // Orchid replaces the client of its transaction while one of its savepoints runs, and postgres.js remembers a failed statement on the client that sent it, so a statement sent on the client of the transaction during a savepoint would fail the transaction after the savepoint rolled it back.
    const client = readTransactionClient(orchid)
    if (client !== currentClient) {
      currentClient = client
      currentConnection = postgresJsConnection(client)
    }
    const result = run(currentConnection)
    pending.add(result)
    try {
      return await result
    } catch (error) {
      // A failure on the client of a savepoint of Orchid that started in the callback is not recorded: when it fails before the callback of the nested `$transaction` resolves, postgres.js rejects that savepoint, and Orchid rejects the nested `$transaction` by itself.
      if (client === scope) failure ??= { error }
      throw error
    } finally {
      pending.delete(result)
    }
  }

  const commitScope = readCommitScope(orchid)
  const result = await runExternal({
    execute: statement => runStatement(connection => connection.execute(statement)),
    executeScript: text => runStatement(connection => connection.executeScript(text)),
    // A test transaction alone commits nothing; without the method, `afterCommit` of the database throws where the code calls it.
    ...(commitScope && {
      afterCommit: (callback: () => Promise<void>) =>
        // A `$transaction` of Orchid that runs in the callback has a scope of its own.
        addCommitCallback(readCommitScope(orchid) ?? commitScope, callback),
    }),
  })
  // The external transaction stops accepting statements when its callback settles, so no statement joins `pending` after it, but it does not wait for those already sent, such as of a promise that the callback did not await.
  await Promise.allSettled(pending)
  if (failure) {
    throw new Error(
      "runInOrchidTransaction(): a statement failed in the transaction or savepoint of Orchid ORM that runs the call, which can therefore only roll back, also after a nested transaction rolled the statement back",
      { cause: failure.error },
    )
  }
  return result
}

/** Last callback that runs or waits after the commit of a transaction of Orchid, by the list of hooks of the transaction, which its nested ones share. */
const lastCallbacks = new WeakMap<object, Promise<void>>()

/**
 * Adds a hook to the transaction or savepoint of Orchid of `scope` that runs `callback`, which never rejects, after those of the earlier hooks that this function added to the same outermost transaction.
 *
 * Each callback has a hook of its own, since Orchid drops a hook by the scope that added it; Orchid starts the remaining hooks at once, in the order in which they were added.
 */
function addCommitCallback(scope: CommitScope, callback: () => Promise<void>): void {
  const { hooks } = scope
  hooks.push({
    scope,
    hook: () => {
      const last = (lastCallbacks.get(hooks) ?? Promise.resolve()).then(callback)
      lastCallbacks.set(hooks, last)
      return last
    },
  })
}

/**
 * Returns the after-commit scope of the innermost transaction of `orchid` that runs the code, read from a private field of Orchid, or `undefined` in a test transaction alone and for an object that only wraps `$getAdapter` of an instance.
 *
 * `$isInTransaction` of Orchid does not serve for it: in a test transaction, it also tells of a transaction that runs beside the code.
 */
function readCommitScope(orchid: OrchidTransactionSource): CommitScope | undefined {
  // An instance of `orchidORM` keeps its query builder in `$qb`, and that of `createDb` is one itself.
  const { $qb } = orchid as { $qb?: Query }
  const query: Partial<Query> = $qb ?? (orchid as unknown as Query)
  let scope = query.internal?.asyncStorage.afterCommitScope.getStore()
  // Code that a nested transaction started may outlive it, and belongs to the transaction around it, as in Orchid.
  while (scope?.ended) scope = scope.parent
  return scope
}

/** Returns the postgres.js client of the innermost scope of the current transaction of Orchid, read from private fields of Orchid that have no public accessor. */
function readTransactionClient(orchid: OrchidTransactionSource): TransactionSql {
  let adapter: unknown = orchid.$getAdapter()
  if (!(adapter as Adapter).isInTransaction()) {
    throw new TypeError(
      "runInOrchidTransaction() must run in a transaction of Orchid ORM, such as in the callback of $transaction or in a test transaction",
    )
  }
  // A test transaction wraps the adapter of its transaction in a `TestTransactionAdapter`, under `adapter`, and the test transaction of each further instance that shares the connection wraps it once more.
  // The adapter of a transaction, `TransactionAdapterClass`, also has `adapter`, the adapter of the pool, and keeps its client in `client`.
  while (isObject(adapter) && !("client" in adapter) && "trx" in adapter) {
    adapter = adapter.adapter
  }
  const client = isObject(adapter) ? adapter.client : undefined
  // A client of postgres.js is a function, its tagged template, and only the client of a transaction or a savepoint has `savepoint`.
  if (
    typeof client !== "function" ||
    typeof (client as Partial<TransactionSql>).savepoint !== "function"
  ) {
    throw new Error(
      `runInOrchidTransaction() did not recognize the postgres.js client in the transaction of Orchid ORM: it requires a native instance of Orchid ORM on postgres.js, not an instance of createOrchidInterop, whose transactions belong to kern-db. Tested with ${testedVersions}.`,
    )
  }
  return client as unknown as TransactionSql
}

/** Tells whether `value` is an object whose properties can be read. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}
