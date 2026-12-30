import { AsyncLocalStorage } from "node:async_hooks"

import type { Connection, Driver, DriverResult, SqlStatement } from "./driver"
import { ListenNotSupportedError } from "./driver-error"
import type { SqlFragment } from "./sql/fragment"
import { isTemplateStrings, renderTemplateText } from "./sql/fragment"
import type { SqlQueryTemplate } from "./sql/query"
import { queryOn } from "./sql/query"
import type { StatementEvent } from "./statement/events"
import { TransactionCoordinator } from "./transaction/coordinator"

/**
 * Physical database: the connections of a driver, and the ambient transactions and sessions that route statements to them.
 *
 * Disposing it, such as with `await using`, closes it.
 */
export interface Database extends AsyncDisposable {
  /** Major version of PostgreSQL that `postgresVersion` of `createDatabase` states, `19` by default. */
  readonly postgresVersion: number
  /**
   * Executes a script of statements without parameters, such as DDL separated by semicolons, in the ambient transaction or session, or on the pool outside of one; outside a transaction, PostgreSQL runs them in one implicit transaction.
   *
   * The script must not start or end transactions, which the database tracks.
   */
  script(text: string): Promise<void>
  /**
   * Executes the script of the template as `script` of its text does.
   *
   * It interpolates only SQL fragments without parameters, such as a name of `identifier` and a value of `literal`, since a script has no parameters.
   */
  script(strings: TemplateStringsArray, ...fragments: SqlFragment[]): Promise<void>
  /**
   * Starts a query of the SQL statement of the template, which resolves to the number of the rows of its command tag when awaited, such as the rows that an `UPDATE` changes; `select`, `get`, and `pluck` return the fields of its rows instead.
   *
   * It interpolates SQL fragments, such as a name of `identifier`, as SQL, and other values as parameters, as `sql` does.
   */
  query: SqlQueryTemplate
  /**
   * Executes a compiled statement, such as of `$compile` of a `Db`, in the ambient transaction or session, or on the pool outside of one unless the database was created with `test: true` and the code runs outside a test that commits.
   *
   * It passes `statement` to the driver as the same object, so that a query builder can pass fields of its own to a driver, such as the values that `getNativeParameters` of the postgres.js driver reads.
   */
  execute(statement: SqlStatement): Promise<DriverResult>
  /**
   * Runs `callback` in a transaction that queries of every bound schema join automatically.
   *
   * Inside an existing transaction, it starts a nested transaction.
   */
  transaction<T>(callback: () => PromiseLike<T>, options?: TransactionOptions): Promise<T>
  /**
   * Runs `callback` in an external transaction: a transaction that other code started on `connection` and ends itself, such as a transaction of another library, so that the statements of the callback commit or roll back with it.
   *
   * Statements of this database, also of every schema bound to it, join it automatically, as they join a transaction of `transaction`, and `transaction` in the callback starts a nested transaction.
   * The database sends no `BEGIN`, `COMMIT`, or `ROLLBACK` and does not release the connection.
   * The transaction must stay open until the returned promise settles, and its owner must roll it back when the promise rejects for a nested transaction that failed to end.
   * A physical connection must run one external transaction at a time, also through several `ExternalConnection` objects over it: the nested transactions of two that run at once take savepoints of the same connection, so that one can roll back the statements of the other.
   * It rejects for a driver, inside a transaction or a session of the database, and on a database created with `test: true`.
   */
  externalTransaction<T>(connection: ExternalConnection, callback: () => PromiseLike<T>): Promise<T>
  /**
   * Runs `callback` in the current transaction without a nested transaction, or in a new transaction outside of one.
   *
   * A rejection of a callback that joined a transaction does not undo its changes: the enclosing transaction commits them unless it fails too.
   * A test transaction is not a transaction to join: there, it starts a nested transaction where it starts a transaction in production.
   */
  ensureTransaction<T>(callback: () => PromiseLike<T>): Promise<T>
  /**
   * Runs `callback` once the current transaction has committed, such as to send a notification of its changes; a transaction or a nested transaction around the call that rolls back drops it.
   *
   * It throws where `isInTransaction()` is `false`; to add a callback in code that also runs outside a transaction, use `ensureTransaction`.
   * The callbacks run one after another in the order of the calls, outside the transaction and in the async context of the call of the outermost `transaction`, which resolves after them; a callback that should not delay it does not return its promise.
   * An error of a callback goes to `onAfterCommitError` of the database and does not reject `transaction`, whose changes are committed.
   * The callbacks do not run when `transaction` rejects, also when its connection failed during `COMMIT` and the changes may have been committed, or when the process ends before them.
   * In a test transaction, they run after the outermost transaction of the code under test, as in production, and their statements roll back with the test.
   * In an external transaction, they run when its owner runs them, and it throws when the connection of the transaction has no `afterCommit`.
   */
  afterCommit(callback: () => void | PromiseLike<unknown>): void
  /** Tells whether the code runs in a transaction, also an external one, not counting test transactions, so that code under test sees what it sees in production. */
  isInTransaction(): boolean
  /**
   * Tells whether a statement of the code runs in a transaction block of PostgreSQL, counting external transactions and test transactions, such as to choose a statement that PostgreSQL rejects there, `CREATE INDEX CONCURRENTLY`.
   *
   * It is `false` in a session outside its transactions.
   */
  isInTransactionBlock(): boolean
  /**
   * Runs `callback` in a session: on one connection outside a transaction, such as for statements that PostgreSQL rejects in a transaction block and that share a setting of the connection, such as its search path.
   *
   * Statements of every bound schema join the session automatically, each in a transaction of its own, and `transaction` in the callback starts a transaction on the connection of the session.
   * A rejection of `callback` undoes nothing.
   * It rejects inside a transaction, also a test transaction, inside another session, and on a database created with `test: true` outside the tests that commit.
   */
  session<T>(callback: () => PromiseLike<T>, options?: SessionOptions): Promise<T>
  /**
   * Opens a session that the callbacks of its `run` share until it is closed, such as to hold a lock of `tryLock` on one connection for as long as a process works.
   *
   * It rejects where `session` rejects.
   */
  openSession(options?: SessionOptions): Promise<OpenedSession>
  /**
   * Takes the advisory lock of `key` until the transaction ends, waiting while another transaction or session holds it, such as to keep processes from running the same job at once.
   *
   * It rejects where `isInTransaction()` is `false`, since outside a transaction the lock would end with its statement; in a session, take the lock with `tryLock`, which does not wait.
   * A nested transaction that rolls back releases the locks it took.
   */
  lock(key: string): Promise<void>
  /**
   * Takes the advisory lock of `key` unless another transaction or session holds it, and tells whether it took it, such as to skip a job that another process is running.
   *
   * In a transaction, it holds the lock until the transaction ends, as `lock` does; in a session outside its transactions, until the session ends.
   * It rejects outside both, since the lock would end with its statement; a test transaction alone does not count.
   */
  tryLock(key: string): Promise<boolean>
  /**
   * Takes the advisory lock of `key` in a session until the session ends, calling `tryLock` again after a pause until it takes the lock, such as to let one process at a time run statements outside a transaction.
   *
   * It rejects outside a session, and in a transaction, where `lock` waits for the lock.
   * Once `signal` of `options` aborts, such as `AbortSignal.timeout(60_000)`, it makes no more attempts and rejects with the reason of the signal, unless the attempt that is running takes the lock.
   */
  pollLock(key: string, options?: PollLockOptions): Promise<void>
  /**
   * Rolls back the open test fixtures and closes the connections of the driver once the running transactions and sessions end, including the sessions of `openSession`, which end when they are closed.
   *
   * It waits for an external transaction only when the client of the driver holds the connection of that transaction too.
   */
  close(): Promise<void>
}

/**
 * Connection of an external transaction: it runs the statements and scripts of the database in a transaction that other code started and ends, by the contract of `execute` and `executeScript` of a `Connection`.
 *
 * It sends parameters as text without a declared type and returns values as text, runs its statements and scripts one at a time in the order of calls, and rejects with `QueryError` and `ConnectionError`, as a connection of a driver does.
 */
export interface ExternalConnection extends Pick<Connection, "execute" | "executeScript"> {
  /**
   * Takes a function that runs a callback of `afterCommit` of the database, for the owner to call once its transaction has committed; without this method, `afterCommit` throws in the external transaction.
   *
   * The owner must call each function once, and never when the work of the callback rolled back, also to a savepoint of the owner that was running when it took the function.
   * It must call them outside the transaction one after another in the order in which it took them, awaiting each, once the connection of the transaction is free: a callback may need a connection of the same pool.
   * A function runs its callback in the async context of its call, and never rejects.
   * When the method throws, `afterCommit` throws, or the nested transaction that passes the callback on fails, after which the external transaction can only roll back.
   */
  afterCommit?(callback: () => Promise<void>): void | undefined
  /**
   * Opens a savepoint of the client of the transaction for a nested transaction of the database, whose statements then run on the connection of the savepoint.
   *
   * Implement it when the client would still roll back its transaction after `ROLLBACK TO SAVEPOINT` undid a failed statement, as postgres.js does.
   * Without this method, nested transactions run on this connection, in savepoints of SQL text.
   * The database calls it inside a savepoint that it takes by SQL text and ends after this one, so the client may leave its savepoint open in PostgreSQL after `release`.
   * When `openSavepoint` rejects, the nested transaction ends as if its callback had rejected with that error.
   * An object that wraps `execute` and `executeScript` of another connection must wrap those of its savepoints too, or leave this method out.
   */
  openSavepoint?(): Promise<ExternalSavepoint>
}

/**
 * Savepoint of the client of an external transaction, see `openSavepoint` of `ExternalConnection`.
 *
 * The database ends it once, by `release` or `rollback`, and may do so while statements sent on its connection still run: the end must take effect after them, and before the statements that the database sends next on the enclosing connection.
 * When `release` or `rollback` rejects, the enclosing transaction, which may be a nested one too, can only roll back.
 */
export interface ExternalSavepoint {
  /** Connection that runs the statements of the nested transaction, and opens the savepoints of those nested in it. */
  readonly connection: Omit<ExternalConnection, "afterCommit">
  /**
   * Ends the savepoint and keeps its changes.
   *
   * It rejects when the client did not keep them, such as after a failed statement whose error the nested transaction caught.
   * It need not wait for the statements that still run: when PostgreSQL rejects one of them, it also rejects the `RELEASE` that the database sends next.
   */
  release(): Promise<void>
  /** Undoes the changes of the savepoint and ends it, also after a failed statement. */
  rollback(): Promise<void>
}

/** Isolation level of a transaction in PostgreSQL. */
export type IsolationLevel = "read committed" | "repeatable read" | "serializable"

/** Options of `transaction` of a `Database` and `$transaction` of a `Db`. */
export interface TransactionOptions {
  /**
   * Isolation level of the transaction, such as `serializable`.
   *
   * A nested transaction runs at the level of its transaction: given another level, it rejects.
   */
  isolation?: IsolationLevel
  /**
   * Whether the transaction is read-only, so that PostgreSQL rejects its writes, except to the rows of existing temporary tables.
   *
   * It applies to the statements of the callback, including those of its nested transactions, until the transaction ends.
   * A nested transaction can be read-only on its own: once it ends, the enclosing transaction can write again.
   * Given `false` inside a read-only transaction, a nested transaction rejects without running its callback, since PostgreSQL does not let it write.
   */
  readOnly?: boolean
  /**
   * Whether a serializable read-only transaction waits for a snapshot with which it can neither fail with a serialization failure nor cause one, such as for a long report.
   *
   * PostgreSQL ignores it for any other transaction.
   * A nested transaction ignores it too, since PostgreSQL sets it only for a whole transaction.
   */
  deferrable?: boolean
  /**
   * PostgreSQL schemas where the unqualified names of the statements of the transaction resolve, in their order, such as the schema of a tenant followed by the schema of extensions.
   *
   * It applies to the statements of the callback, including those of its nested transactions, until the transaction ends; a nested transaction with its own `searchPath` then restores the search path of the enclosing transaction.
   */
  searchPath?: readonly string[]
  /**
   * Longest time in milliseconds that a statement of the transaction waits for each lock that it takes, such as of a row or a table, before it fails with the error `lock_not_available`; `0` disables the timeout.
   *
   * It applies to the statements of the callback, including those of its nested transactions, until the transaction ends; a nested transaction with its own `lockTimeout` then restores the lock timeout of the enclosing transaction.
   * The transaction rejects without a statement when `lockTimeout` is not an integer from `0` to `2147483647`.
   */
  lockTimeout?: number
}

/** Options of `session` and `openSession` of a `Database` and `$session` of a `Db`. */
export interface SessionOptions {
  /**
   * PostgreSQL schemas where the unqualified names of the statements of the session resolve, in their order, such as the schema of a tenant followed by the schema of extensions.
   *
   * It applies to the statements of the session, including those of its transactions, until the session ends, which restores the search path that its connection had.
   */
  searchPath?: readonly string[]
  /**
   * Longest time in milliseconds that a statement of the session waits for each lock that it takes, such as of a table, before it fails with the error `lock_not_available`; `0` disables the timeout.
   *
   * It applies to the statements of the session, including those of its transactions, until the session ends, which restores the lock timeout that its connection had.
   * The session rejects without a statement when `lockTimeout` is not an integer from `0` to `2147483647`.
   */
  lockTimeout?: number
}

/**
 * Open session of `openSession` of a `Database`: one connection outside a transaction that the callbacks of `run` share until the session is closed.
 *
 * Disposing it, such as with `await using`, closes it.
 */
export interface OpenedSession extends AsyncDisposable {
  /**
   * Runs `callback` in the session, as the callback of `session` runs: its statements run on the connection of the session, `transaction` starts a transaction on it, and `tryLock` outside such a transaction holds its lock until the session is closed.
   *
   * It can be called any number of times, also from code that did not open the session, such as a timer.
   * It rejects without calling `callback` once the session is closed, after a `ConnectionError` on its connection, while a transaction of the session runs, and inside a transaction or another session.
   * While the session is closing, it rejects too, unless a callback that is still running calls it.
   * `tryLock` of a key that the session holds answers without a statement, so it does not tell that the connection is lost, and the lock with it; a statement in the session does.
   */
  run<T>(callback: () => PromiseLike<T>): Promise<T>
  /**
   * Closes the session: waits for the callbacks of `run` that are running, then releases its locks, restores its settings, and returns its connection to the pool.
   *
   * A callback must settle for the session to close, so give a wait in it an end, such as a `signal` of `pollLock`; until then, the session keeps its connection, and the closing of the database waits for it.
   * Call it outside the callbacks of `run`: inside a callback that is running, it rejects, since it would wait for that callback.
   * Otherwise it never rejects, and its failures go to `onReleaseError` of the database, as those of `session` do: a failure to release the locks or to restore the settings, unless it is a `ConnectionError`, and a failure to release the connection, whatever its error.
   * A transaction of the session that no callback awaited rolls back and rejects, unless its own end has started, such as its `COMMIT`, whose result the closing then waits for.
   * A repeated call returns the first closing.
   */
  close(): Promise<void>
}

/** Options of `pollLock` of a `Database` and `$pollLock` of a `Db`. */
export interface PollLockOptions {
  /** Signal that stops waiting for the lock, such as `AbortSignal.timeout(60_000)`: once it aborts, `pollLock` makes no more attempts. */
  signal?: AbortSignal
}

/** Options of `createDatabase`. */
export interface DatabaseOptions {
  driver: Driver
  /**
   * Major version of the PostgreSQL server, `17` or later, by which a query builder such as kern-orm chooses SQL that the server supports.
   *
   * It is `19` by default; the database does not detect it.
   */
  postgresVersion?: number
  /**
   * Rejects queries and transactions outside the test transactions and the seeds of test fixtures of `kern-db/testing`, so that every statement of the tests runs in a transaction that rolls back.
   *
   * Only the tests that commit, of `wrapTestWithCommits`, run without such a transaction, each in a temporary database of its own.
   */
  test?: boolean
  /**
   * Receives a failure to release the connection of a transaction or a session, or to release the advisory locks or restore the settings of a session, such as to log it; the failure does not change the result or error of the transaction or session.
   *
   * Without it, the failure goes to `console.error`.
   */
  onReleaseError?: (error: unknown) => void
  /**
   * Receives an error of a callback of `afterCommit`, such as to log it; the error does not reject the transaction, which is committed, and the later callbacks run.
   *
   * Without it, the error goes to `console.error`.
   */
  onAfterCommitError?: (error: unknown) => void
  /**
   * Writes each statement to the console once it completed or failed, with its duration and parameters, and with the error if it failed, such as to see the queries while debugging: `log: true`.
   *
   * The parameters may hold personal data and secrets, so use it in development only; to choose what to log and where, use `onStatement`.
   */
  log?: boolean
  /**
   * Receives an event of each statement and script that the database passed to its driver, or to the connection of an external transaction, once it completed or failed, such as to pass it to a logger of the application.
   *
   * It also receives the statements that the database sends by itself, such as `BEGIN`, whose `kind` is `transaction`; it receives none that the database rejected before passing it on, such as of a finished transaction, and none that the driver sends by itself, such as `LISTEN`.
   * It runs in the async context of the code that ran the statement, before that code gets the result, and is not awaited.
   * An error that it throws or rejects with goes to `console.error` and changes neither the result of the statement nor its transaction.
   * It must not run statements on the same database, which it would receive too.
   */
  onStatement?: (event: StatementEvent) => void
}

/** Marks a database of `createDatabase` of any copy of kern-db, which `isDatabase` of another copy recognizes. */
const databaseBrand = /* @__PURE__ */ Symbol.for("kern-db.Database")

/**
 * Checks whether `value` is a database of `createDatabase`, also of another copy of kern-db, such as to reject a client of PostgreSQL or a `Db` of kern-orm passed instead of a database.
 *
 * It checks the brand that `createDatabase` sets, so it rejects a spread copy of a database.
 */
export function isDatabase(value: unknown): value is Database {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[databaseBrand] === true
  )
}

// The coordinator of each database, which `Database` does not expose, so that its type does not depend on the private members of the class of one copy of the module; the test helpers find it here.
const coordinators = new WeakMap<Database, TransactionCoordinator>()

/**
 * Returns the transaction coordinator of a database of `createDatabase`, such as for the test helpers.
 *
 * It throws for another object, such as a copy of a database or a database of another copy of this module, which has no coordinator here.
 */
export function getCoordinator(database: Database): TransactionCoordinator {
  const coordinator = coordinators.get(database)
  if (coordinator === undefined) {
    throw new TypeError(
      "The database was not created by createDatabase of this copy of the package",
    )
  }
  return coordinator
}

/** Oldest major version of PostgreSQL that `postgresVersion` of `createDatabase` takes. */
const minPostgresVersion = 17

/** Major version of PostgreSQL of a database whose `postgresVersion` is not given, the same in every 1.x (contributing/architecture/compatibility.md). */
const defaultPostgresVersion = 19

/**
 * Creates a database over a driver.
 *
 * It throws for a `postgresVersion` that is not a major version from 17.
 */
export function createDatabase({
  driver,
  postgresVersion = defaultPostgresVersion,
  ...options
}: DatabaseOptions): Database {
  if (!(Number.isInteger(postgresVersion) && postgresVersion >= minPostgresVersion)) {
    throw new TypeError(
      `postgresVersion takes a major version of PostgreSQL from ${minPostgresVersion}, such as 18, not ${String(postgresVersion)}`,
    )
  }
  const coordinator = new TransactionCoordinator(driver, options)
  // The copy of a test that commits runs the operations of the database there; only a database created for tests has copies, so others skip the lookup on every statement.
  const getCurrent = options.test ? () => coordinator.getCopy() ?? coordinator : () => coordinator
  const database: Database = {
    postgresVersion,
    // An async function, so that a template that it rejects rejects the promise.
    async script(script: string | TemplateStringsArray, ...fragments: SqlFragment[]) {
      // Fragments after the text would otherwise be dropped without a word.
      if (typeof script === "string" && fragments.length === 0) {
        return getCurrent().executeScript(script)
      }
      // A fragment alone is what `sqlText` takes, but a script is its text or a template, so it is not passed to `sqlText`.
      if (!isTemplateStrings(script, fragments.length)) {
        throw new TypeError(
          "database.script() takes SQL text alone as a string or is a template tag",
        )
      }
      return getCurrent().executeScript(renderTemplateText(script, fragments))
    },
    // The query calls `execute` of the database when it runs, so that it also runs through an `execute` that the application has replaced, such as to record statements.
    query: queryOn({ execute: statement => database.execute(statement) }),
    execute: statement => getCurrent().execute(statement),
    transaction: (callback, options) => getCurrent().transaction(callback, options),
    // The connection of an external transaction is not of the copy, so a database created for tests rejects it in a copy too.
    externalTransaction: (connection, callback) =>
      coordinator.externalTransaction(connection, callback),
    ensureTransaction: callback => getCurrent().ensureTransaction(callback),
    afterCommit: callback => getCurrent().afterCommit(callback),
    isInTransaction: () => getCurrent().isInTransaction(),
    isInTransactionBlock: () => getCurrent().isInTransactionBlock(),
    session: (callback, options) => getCurrent().session(callback, options),
    openSession: options => getCurrent().openSession(options),
    lock: key => getCurrent().lock(key),
    tryLock: key => getCurrent().tryLock(key),
    pollLock: (key, options) => getCurrent().pollLock(key, options),
    close: () => getCurrent().close(),
    [Symbol.asyncDispose]: () => getCurrent().close(),
  }
  // Not enumerable, so that spreading a database does not copy its brand.
  Object.defineProperty(database, databaseBrand, { value: true })
  coordinators.set(database, coordinator)
  return database
}

/**
 * Runs `callback` in an external transaction on `connection`, as `externalTransaction` of a `Database` does, with a database created for the call, such as to apply migrations in a transaction of another library in an application without a database of kern-db.
 *
 * The database has no connections of its own: the statements of the callback run in the external transaction, others reject, and the database closes when the call settles.
 * Schemas bound to another database do not join the transaction; bind them to the database of the callback, or call `externalTransaction` of that other database instead.
 * Set `postgresVersion` for a server older than PostgreSQL 19, as in `createDatabase`.
 */
export async function runInExternalTransaction<T>(
  connection: ExternalConnection,
  callback: (database: Database) => PromiseLike<T>,
  { postgresVersion }: Pick<DatabaseOptions, "postgresVersion"> = {},
): Promise<T> {
  const database = createDatabase({ driver: externalTransactionDriver, postgresVersion })
  try {
    // Restores the async context of the caller, in which the storage of the coordinator of each call would otherwise leave a key on Node.js: contributing/decisions/transactions/external-transactions.md
    return await AsyncLocalStorage.snapshot()(() =>
      database.externalTransaction(connection, () => callback(database)),
    )
  } finally {
    await database.close()
  }
}

/** Driver of the databases of `runInExternalTransaction`, which have no pool: its statements and connections reject, `listen` throws, and closing it does nothing. */
const externalTransactionDriver: Driver = {
  execute: () => Promise.reject(createNoPoolError("execute a query")),
  executeScript: () => Promise.reject(createNoPoolError("execute a script")),
  acquire: () => Promise.reject(createNoPoolError("acquire a connection")),
  close: () => Promise.resolve(),
  listen() {
    throw new ListenNotSupportedError(
      "Cannot listen with the driver of runInExternalTransaction, which has no connections of its own",
    )
  },
}

/** Creates the error of `operation` of a database of `runInExternalTransaction` outside its external transaction, such as of code that left the async context of the callback. */
function createNoPoolError(operation: string): Error {
  return new Error(
    `Cannot ${operation} outside the external transaction: the database of runInExternalTransaction has no connections of its own`,
  )
}
