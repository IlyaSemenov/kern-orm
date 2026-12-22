// Failures of the connection of a transaction of `transaction`: the error that tells their phase, and the watch of the statements that records them.

import type { Connection, DriverResult, SqlStatement } from "../driver"
import { ConnectionError, isInstance, setBrand } from "../driver-error"

/** Marks an instance of `TransactionConnectionError` of any copy of kern-db. */
const transactionConnectionErrorBrand = /* @__PURE__ */ Symbol.for(
  "kern-db.TransactionConnectionError",
)

/** Phase of a transaction in which its connection failed. */
type TransactionPhase = TransactionConnectionError["phase"]

/** Message of a transaction whose connection failed in each phase. */
const phaseMessages: Record<TransactionPhase, string> = {
  begin: "Transaction did not start: its connection failed",
  transaction: "Transaction was rolled back: its connection failed",
  commit: "Transaction may have been committed: its connection failed during COMMIT",
}

/**
 * Error of a transaction whose connection failed, which tells whether the transaction may have been committed.
 *
 * Its `cause` is the error that the transaction would reject with otherwise, such as the error of the callback, or a `SuppressedError` of a failed rollback that keeps it.
 */
export class TransactionConnectionError extends ConnectionError {
  override readonly name: string = "TransactionConnectionError"
  /**
   * Phase of the transaction in which its connection failed:
   *
   * - `begin`: before the callback, such as getting the connection or `BEGIN`, so the transaction applied nothing;
   * - `transaction`: in the callback or its rollback, so the transaction was rolled back;
   * - `commit`: during `COMMIT`, so whether the transaction was committed is unknown.
   */
  readonly phase: "begin" | "transaction" | "commit"

  constructor(phase: TransactionPhase, options?: { cause?: unknown }) {
    super(phaseMessages[phase], options)
    this.phase = phase
    setBrand(this, transactionConnectionErrorBrand)
  }

  /** Tells whether `value` is an instance of the class, including one of `TransactionConnectionError` of another copy of kern-db. */
  static override [Symbol.hasInstance]<T>(
    this: abstract new (...args: never) => T,
    value: unknown,
  ): value is T {
    return isInstance(this, TransactionConnectionError, transactionConnectionErrorBrand, value)
  }
}

/**
 * Tells whether the outcome of an operation that rejected with `error` is unknown, since its connection failed.
 *
 * Pass it the error that a whole operation rejected with: `execute` or `query` of a database outside a transaction, a statement in a session, or a whole `transaction`.
 * A `ConnectionError` of a statement caught in the callback of a transaction is not such an error: the transaction rolls back anyway, and its own error tells its outcome.
 *
 * - `TransactionConnectionError` of phase `commit` gives `true`, since `COMMIT` may have succeeded.
 * - `TransactionConnectionError` of another phase gives `false`, since the transaction was not committed.
 * - A `ConnectionError` whose `unsent` is `true`, such as after a failure to get a connection or of a closed driver, gives `false`, since the statement was not sent.
 * - Another `ConnectionError` gives `true`, since a statement outside a transaction may have run before its connection failed.
 * - Any other error gives `false`, such as a `QueryError`, or a `ResultDecodeError` of a statement that has run: `false` does not mean that the operation applied nothing.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  if (error instanceof TransactionConnectionError) {
    return error.phase === "commit"
  }
  // A `ConnectionError` of a copy of kern-db without `unsent` may have been sent.
  return error instanceof ConnectionError && error.unsent !== true
}

/** First `ConnectionError` on the connection of a transaction, with the phase of the transaction when its watch recorded it. */
interface ConnectionFailure {
  readonly error: unknown
  readonly phase: TransactionPhase
}

/**
 * Reserved connection of a transaction of `transaction` that records the first `ConnectionError` of its statements and scripts, including those of its nested levels.
 *
 * A failure that it records before `COMMIT` is sent makes the transaction roll back rather than commit, since the statement may not have run.
 * A transaction that rejects after a failure rejects with `TransactionConnectionError` of its phase, while one whose `COMMIT` succeeded resolves.
 * The watch of a session records the first failure across all its statements and scripts, including those of its transactions.
 */
export class ConnectionWatch implements Connection {
  /** Phase of the transaction, which its root advances to `transaction` before the callback and to `commit` before `COMMIT`. */
  phase: TransactionPhase = "begin"
  /** First `ConnectionError`; a later statement that succeeds changes nothing. */
  failure: ConnectionFailure | undefined
  readonly #connection: Connection
  /** Watch of the session around the transaction, if any. */
  readonly #session: ConnectionWatch | undefined
  // One handler for every statement of the transaction keeps a statement from allocating more than the promise that observes it.
  readonly #observe = (error: unknown): never => {
    if (error instanceof ConnectionError) {
      this.#record(error)
      if (this.#session) {
        this.#session.#record(error)
      }
    }
    throw error
  }

  /** Watches `connection`: a reserved connection, or the watch of a session for a transaction of it. */
  constructor(connection: Connection) {
    if (connection instanceof ConnectionWatch) {
      // Observes the connection under the watch of the session: the promises of that watch settle later than those of the connection, so the transaction would send COMMIT before it learns of a failure.
      this.#session = connection
      this.#connection = connection.#connection
    } else {
      this.#connection = connection
    }
  }

  #record(error: ConnectionError): void {
    // The phase is the one when the watch learns of the rejection rather than when the statement was sent: a client that pipelines may have sent a later COMMIT before the connection failed, and then rejects every statement it queued.
    this.failure ??= { error, phase: this.phase }
  }

  execute(statement: SqlStatement): Promise<DriverResult> {
    return this.#connection.execute(statement).catch(this.#observe)
  }

  executeScript(text: string): Promise<void> {
    return this.#connection.executeScript(text).catch(this.#observe)
  }

  release(): void | Promise<void> {
    return this.#connection.release()
  }
}
