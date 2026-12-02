// The subscriptions of `listen` are disposable, so the declarations of drivers need the types of `using` in consumers whose `lib` lacks them.
/// <reference lib="esnext.disposable" preserve="true" />

/** PostgreSQL text representation of a value, as a driver sends a parameter and returns a value of a result; `null` is SQL `NULL`. */
export type TextValue = string | null

/** SQL statement ready for a driver. */
export interface SqlStatement {
  readonly text: string
  /** Text representations of the parameters; PostgreSQL infers their types from the statement text. */
  readonly parameters: readonly TextValue[]
  /**
   * Whether a driver may run the statement as a prepared statement of its connection, which later executions of the same text reuse without parsing and planning it again.
   *
   * It is a hint: a driver that does not prepare statements, or whose client is configured not to, runs the statement unprepared.
   */
  readonly prepare?: boolean
}

/** Options of `createStatement`. */
export interface StatementOptions {
  /** Whether a driver may run the statement as a prepared statement of its connection, as `prepare` of `SqlStatement` describes. */
  readonly prepare?: boolean
}

/** Creates a statement from SQL text and the text representations of its parameters, such as `createStatement("BEGIN")`. */
export function createStatement(
  text: string,
  parameters: readonly TextValue[] = [],
  options?: StatementOptions,
): SqlStatement {
  // An unprepared statement has no field, so that it equals a statement written as `{ text, parameters }`.
  return options?.prepare === true ? { text, parameters, prepare: true } : { text, parameters }
}

/** Metadata of a result column, as PostgreSQL reports it, also when the statement returns no rows. */
export interface DriverColumn {
  /** Name of the result column. */
  readonly name: string
  /** PostgreSQL type OID of the result column; an array reports its array type OID, not its element type OID. */
  readonly type: number
}

/** Result of a statement. */
export interface DriverResult {
  /** Command of the tag that PostgreSQL completed the statement with, such as `SELECT` or `ROLLBACK` for a `COMMIT` of a failed transaction; a driver may give only the first word of a tag of several words, such as `CREATE` of `CREATE TABLE`; `null` for a statement that PostgreSQL completes without a tag, such as an empty text or only a comment. */
  readonly command: string | null
  /** Number of rows that the command tag reports, such as the rows that an `UPDATE` changes, also without `RETURNING`; `0` when PostgreSQL reports none, such as for `BEGIN` or a statement without a command tag. */
  readonly count: number
  /** Metadata of the result columns in their order, also when the statement returns no rows; empty for a statement without result columns, such as `BEGIN` or an `UPDATE` without `RETURNING`. */
  readonly columns: readonly DriverColumn[]
  /** Rows as PostgreSQL text representations of their values, in the order of the result columns. */
  readonly rows: readonly (readonly TextValue[])[]
}

/**
 * Object that executes statements: a `Database`, a `Driver`, a `Connection`, or an object with `execute` of its own, such as a wrapper of a connection that records the time of each statement.
 *
 * `queryOn` starts a query of SQL text on it.
 */
export interface StatementExecutor {
  /** Executes a statement and returns its result with values as text, as `execute` of a `Connection` does. */
  execute(statement: SqlStatement): Promise<DriverResult>
}

/**
 * Physical database access: transport, pooling, and connections.
 *
 * A driver sends parameters as text without a declared type, so that the statement text alone determines their types, and returns values as text without parsing them.
 * It rejects with `QueryError` a statement or script that PostgreSQL rejected, whose connection stays usable, and with `ConnectionError` any other failure of a statement, a script, or a connection.
 * The driver sets `unsent` of a `ConnectionError` to `true` when it knows that the statement or script was not sent, such as after a failure to get a connection, and only then.
 */
export interface Driver {
  /**
   * Executes a statement on any pooled connection.
   *
   * It rejects a statement that leaves its connection in a transaction, such as `BEGIN`, with `ConnectionError`, and leaves no transaction open on the pool.
   */
  execute(statement: SqlStatement): Promise<DriverResult>
  /**
   * Executes a script of statements without parameters, such as DDL separated by semicolons, on any pooled connection, where PostgreSQL runs them in one implicit transaction.
   *
   * It rejects a script that leaves its connection in a transaction as `execute` rejects such a statement.
   * A script whose statement PostgreSQL rejected in that transaction may reject with that `QueryError` instead.
   * Either way, no transaction stays open on the pool.
   */
  executeScript(text: string): Promise<void>
  /**
   * Reserves a dedicated connection, such as for a transaction or a session.
   *
   * It rejects a failure to get a connection with `ConnectionError` whose `unsent` is `true`.
   */
  acquire(): Promise<Connection>
  /**
   * Closes the connections once the statements on the pool and the transactions and sessions on reserved connections end.
   *
   * From the call, it rejects a new statement or script on the pool and a new connection with `ConnectionError` whose `unsent` is `true`.
   * It also stops every subscription of `listen` at once, so that no handler runs after the call, and ends the listening connection.
   */
  close(): Promise<void>
  /**
   * Subscribes to the notifications of a PostgreSQL channel, which `NOTIFY` and `pg_notify` send, on a connection of the driver outside its pool.
   *
   * It returns the subscription at once, also while the server is unreachable, and keeps it until `close` of the subscription or of the driver: it retries a failed connection or `LISTEN` after a delay and listens again after a lost connection.
   * `onListening` of the handlers runs each time the subscription takes effect, so that the caller reads what changed before it or while the connection was lost; a driver may run it again without a change.
   * The subscriptions of a driver share one connection, which the first subscription opens and the last one closes.
   * It throws a `TypeError` for a channel that is empty, contains a NUL character or an unpaired surrogate, or is longer than 63 bytes when each ASCII character counts 1 and any other 4, the most that a server encoding takes, so that PostgreSQL never truncates it; and `ConnectionError` whose `unsent` is `true` once the driver is closing.
   *
   * A driver that cannot listen, such as of a client without notifications or a double of a test, throws `ListenNotSupportedError`.
   *
   * @param channel Name of the channel, compared exactly as `pg_notify` takes it: an unquoted name in `NOTIFY` folds to lower case.
   */
  listen(channel: string, handlers: ListenHandlers): ListenSubscription
}

/** Handlers of a subscription of `listen` of a driver. */
export interface ListenHandlers {
  /**
   * Receives the payload of each notification on the channel while the subscription is in effect, `""` for a notification without one.
   *
   * PostgreSQL delivers the notifications of a transaction when it commits, and folds identical notifications of one transaction into one.
   * It delivers nothing sent while the connection was lost.
   */
  onNotification(payload: string): void
  /** Runs each time the subscription takes effect: after its first `LISTEN`, after each reconnection, and when it joins a channel that the driver already listens to. */
  onListening?(): void
  /**
   * Receives an error of the subscription: `ConnectionError` or `QueryError` of a failed attempt to connect or `LISTEN`, and `ConnectionError` of a lost connection, when the driver observes them, and an error that `onNotification` or `onListening` throws or whose promise rejects.
   *
   * The driver keeps retrying after a failure to connect or `LISTEN`; an error that `onError` throws or whose promise rejects is ignored.
   */
  onError?(error: unknown): void
}

/** Subscription of `listen` of a driver, which `using` closes at the end of its scope. */
export interface ListenSubscription extends Disposable {
  /** Stops the subscription at once, so that none of its handlers runs after the call, and stops listening to its channel when no other subscription of the driver has it; calling it again does nothing. */
  close(): void
  /** Closes the subscription, as `close`. */
  [Symbol.dispose](): void
}

/**
 * Checks whether `value` is a driver: an object with the methods of `Driver`, such as to reject a client of PostgreSQL passed instead of its driver.
 *
 * It checks the methods rather than a brand, since an application may write a driver of its own.
 */
export function isDriver(value: unknown): value is Driver {
  const driver = value as Partial<Driver> | null
  return (
    (typeof driver === "object" || typeof driver === "function") &&
    driver !== null &&
    typeof driver.execute === "function" &&
    typeof driver.executeScript === "function" &&
    typeof driver.acquire === "function" &&
    typeof driver.close === "function" &&
    typeof driver.listen === "function"
  )
}

/** Connection reserved by a driver, such as for a transaction or a session. */
export interface Connection {
  /**
   * Executes a statement on the connection.
   *
   * Statements and scripts run one at a time in the order of calls, so a statement sent before `COMMIT` or `ROLLBACK` completes before it.
   * A connection that is lost rejects every later statement and script with `ConnectionError`, in a transaction and outside one, rather than running it on a new connection.
   */
  execute(statement: SqlStatement): Promise<DriverResult>
  /** Executes a script of statements without parameters on the connection, in the order of calls with its statements. */
  executeScript(text: string): Promise<void>
  /**
   * Returns the connection to the pool once its statements complete, if PostgreSQL reported an idle transaction status after the last statement; otherwise the driver closes it, which rolls back a transaction left on it.
   *
   * The driver tells by itself how the statements on the connection ended.
   * After a `ConnectionError`, a statement may still run or the connection may be lost, so the driver closes the connection, unless its client refused the statement without breaking the exchange of messages and still reads the status, such as postgres.js 4 for a statement of too many parameters.
   */
  release(): void | Promise<void>
}
