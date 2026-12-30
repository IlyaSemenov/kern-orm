import { AsyncLocalStorage } from "node:async_hooks"

import type { Database, IsolationLevel } from "kern-db"

import { KernConnection } from "./connection"
import { toPgError } from "./errors"
import type { Container, KnexInternals, TransactionConfig, Transactor } from "./knex-internals"
import { createUnsupportedError } from "./unsupported"

/** Creates the class of the transactions of Knex that run in transactions of `database`. */
export function createTransactionClass(
  PgTransaction: KnexInternals["PgTransaction"],
  database: Database,
) {
  /** Innermost transaction of Knex that the code runs in. */
  const current = new AsyncLocalStorage<KernTransaction>()

  /**
   * Transaction of Knex over a transaction of the database, which sends every `BEGIN`, `COMMIT`, and savepoint.
   *
   * Knex keeps what does not touch the connection: the `trx`, its events, the queue of sibling nested transactions, and the commit or rollback after the callback.
   */
  class KernTransaction extends PgTransaction {
    /** Transaction of Knex that this one runs in, also one that started it without `trx`. */
    #enclosing: KernTransaction | undefined
    /** Runs a function in the async context of the transaction. */
    #enter!: <T>(operation: () => T) => T
    /** Result of the transaction, which settles once the database has ended it and a promise passed to `commit` has settled. */
    #outcome!: Promise<unknown>
    /** Resolves once the database has ended the transaction, also when that failed. */
    #ended!: Promise<void>
    /** Error that rolls back the transaction of the database for `rollback()` without a value, which resolves. */
    #silentRollback: Error | undefined
    /** Whether the callback or `rollback` rejected the transaction, whose error then stays as it is. */
    #rejected = false
    /** Error of a transaction whose callback returned no promise, which rejects everything on its `trx`. */
    #refusal: Error | undefined

    /**
     * Runs `operation` of code without `trx`, which calls the database, in the current context.
     *
     * It throws once `commit` or `rollback` of the transaction of the context was called: the database ends the transaction only later, so a statement would still run in it.
     */
    static runWithoutTrx<T>(operation: () => T): T {
      if (current.getStore()?.isCompleted()) throw createEndedError()
      return operation()
    }

    /**
     * Runs `operation`, which calls the database, in this transaction: in the current context where it belongs to the transaction, and otherwise in the context of the transaction itself.
     *
     * The current context may be of a nested transaction, whose savepoint the statement then runs in, as in Knex.
     * Another context, such as of an event emitter or of another transaction, would route the statement to the pool or to that other transaction.
     */
    run<T>(operation: () => T): T {
      let late = false
      for (
        let transaction = current.getStore();
        transaction;
        transaction = transaction.#enclosing
      ) {
        if (transaction === this) {
          return late ? this.#enter(operation) : operation()
        }
        // Late code of a finished nested transaction runs in no savepoint any more.
        late ||= transaction.isCompleted()
      }
      return this.#enter(operation)
    }

    /**
     * Checks that a nested transaction of `trx` can start in the current context.
     *
     * It throws in a context that does not belong to the transaction, also in late code of a finished nested one: entering the transaction there, as `run` does for a statement, would replace every `AsyncLocalStorage` of the caller for the nested callback, such as the current request or a transaction of another database.
     */
    #assertCanNest(): void {
      let transaction = current.getStore()
      while (transaction && transaction !== this) {
        if (transaction.isCompleted()) throw createEndedError()
        transaction = transaction.#enclosing
      }
      if (this.isCompleted()) throw createEndedError()
      if (!transaction) {
        throw createUnsupportedError(
          "trx.transaction in code that the callback of its transaction did not start; call it in the callback",
        )
      }
    }

    override _evaluateContainer(config: TransactionConfig, container: Container) {
      // Knex calls the container only later, so it finds the outcome.
      this.#outcome = this.#evaluate(config, container)
      return this.#outcome
    }

    async #evaluate(config: TransactionConfig, container: Container): Promise<unknown> {
      const isolation = getIsolation(config)
      if (this.outerTx) {
        ;(this.outerTx as KernTransaction).#assertCanNest()
      }
      const ending = KernTransaction.runWithoutTrx(() =>
        database.transaction(
          () => {
            this.#enclosing = current.getStore()
            return current.run(this, () => {
              this.#enter = AsyncLocalStorage.snapshot()
              return super._evaluateContainer(config, trx => this.#callContainer(container, trx))
            })
          },
          // `readOnly: false` has no effect in Knex, while the database would reject it inside a read-only transaction.
          { isolation, readOnly: config.readOnly || undefined },
        ),
      )
      this.#ended = ending.then(ignore, ignore)
      try {
        const { value } = (await ending) as { value: unknown }
        // A promise in `value` resolves only here, after the transaction, as in Knex.
        return value
      } catch (error) {
        if (error === this.#silentRollback) return undefined
        // Without a rejection of the callback, it is an error of a statement of the database, such as `COMMIT`.
        throw this.#rejected ? error : toPgError(error)
      }
    }

    #callContainer(container: Container, trx: Transactor): unknown {
      // Knex sets the promise that `commit` and `rollback` settle, which here precedes the end of the transaction.
      trx.executionPromise = this.#outcome as Promise<any>
      rejectTransactionsWithoutCallback(trx)
      // `transaction.start` of Objection resolves its promise with `trx` in the callback.
      // A promise reads `then` at once and calls it later, when the result of the callback is known.
      // So when the callback returns no promise, that promise rejects with the error of the transaction, after its rollback, instead of giving `trx` to code outside the transaction.
      const thenable = trx as unknown as { then?: PromiseLike<unknown>["then"] }
      // oxlint-disable-next-line unicorn/no-thenable -- the promise of `transaction.start` must adopt `trx` as described above
      thenable.then = ((resolve: (value: unknown) => void, reject: (error: unknown) => void) =>
        this.#refusal
          ? void this.#outcome.catch(reject)
          : resolve(trx)) as PromiseLike<unknown>["then"]
      let result: unknown
      try {
        result = container(trx)
      } finally {
        delete thenable.then
      }
      if (
        typeof (result as PromiseLike<unknown> | undefined)?.then !== "function" &&
        !this._completed
      ) {
        this.#refuse(
          createUnsupportedError(
            "a transaction whose callback returns no promise: only code that the callback runs joins the transaction without trx; return a promise from the callback, and with Objection, call Model.transaction(async trx => ...) instead of Model.startTransaction() or transaction.start()",
          ),
        )
      }
      return result
    }

    /** Rolls back the transaction with `error`, which then rejects the queries and `commit` of code that kept `trx`. */
    #refuse(error: Error): void {
      this.#refusal = error
      this.trxClient.query = () => Promise.reject(error)
      void this.rollback(undefined, error)
    }

    /** Gives Knex a connection that routes the statements of `trx` to this transaction; the database holds the real one. */
    async acquireConnection(
      _config: TransactionConfig,
      callback: (connection: KernConnection) => unknown,
    ): Promise<unknown> {
      return callback(new KernConnection(this))
    }

    // The transaction of the database has started before Knex begins its own.
    begin(): Promise<void> {
      return Promise.resolve()
    }

    savepoint(): Promise<void> {
      return Promise.resolve()
    }

    commit(_connection: unknown, value: unknown): Promise<void> {
      if (this.#refusal) return Promise.reject(this.#refusal)
      // Wrapped, since a promise in `value` must not delay or prevent `COMMIT`.
      return this.#end(() => this._resolver({ value }))
    }

    /** Ends a nested transaction, as `commit` ends one that is not nested. */
    release(connection: unknown, value: unknown): Promise<void> {
      return this.commit(connection, value)
    }

    rollback(_connection: unknown, error: unknown): Promise<void> {
      return this.#end(() => {
        if (error === undefined) {
          error = new Error("Transaction rejected with non-error: undefined")
          if (this.doNotRejectOnRollback) {
            this.#silentRollback = error as Error
          }
        }
        this.#rejected = true
        this._rejecter(error)
      })
    }

    /** Rolls back a nested transaction, as `rollback` does one that is not nested. */
    rollbackTo(connection: unknown, error: unknown): Promise<void> {
      return this.rollback(connection, error)
    }

    /**
     * Ends the transaction by `settle`, unless it has ended, and resolves once the database has ended it.
     *
     * As in Knex, it resolves also when the end failed, which rejects the transaction.
     */
    #end(settle: () => void): Promise<void> {
      if (!this._completed) {
        this._completed = true
        settle()
      }
      return this.#ended
    }
  }

  return KernTransaction
}

/** Rejects the calls of `transaction` of `knex` or `trx`, and of its copies of `withUserParams`, without a callback, before they start a transaction. */
export function rejectTransactionsWithoutCallback(knex: Pick<Transactor, "context">): void {
  const { context } = knex
  const { withUserParams } = context
  context.withUserParams = function (params) {
    const copy = withUserParams.call(this, params)
    rejectTransactionsWithoutCallback(copy)
    return copy
  }
  const start = context._transaction
  context._transaction = function (container, ...rest) {
    return typeof container === "function"
      ? start.call(this, container, ...rest)
      : Promise.reject(
          createUnsupportedError(
            "a transaction without a callback: only code that a callback runs joins the transaction without trx; pass a callback to transaction",
          ),
        )
  }
}

/** Returns the isolation level of the options of a transaction, and throws for an option that the database does not have. */
function getIsolation(config: TransactionConfig): IsolationLevel | undefined {
  if (config.connection) {
    throw createUnsupportedError("the connection option of a transaction")
  }
  const { isolationLevel } = config
  if (
    isolationLevel === undefined ||
    isolationLevel === "read committed" ||
    isolationLevel === "repeatable read" ||
    isolationLevel === "serializable"
  ) {
    return isolationLevel
  }
  throw createUnsupportedError(`the isolation level ${isolationLevel}`)
}

/** Error of an operation that would run in a transaction whose `commit` or `rollback` was called. */
function createEndedError(): Error {
  return new Error(
    "Cannot run a query or a transaction: its transaction has been ended by commit or rollback",
  )
}

function ignore(): void {}
