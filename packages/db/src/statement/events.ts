// Events of the statements that a database sends, observed between the database and its driver, see `onStatement` of `createDatabase`.

import type { ExternalSavepoint } from "../database"
import type { Connection, Driver, SqlStatement } from "../driver"
import { TransactionStatement } from "../transaction/control"
import { callHandler, logError } from "../utils/handler"

/** Fields that the events of completed and failed statements share. */
interface StatementEventFields {
  /**
   * What the database sent:
   *
   * - `query`: a statement, such as of `database.query`, `database.execute`, or a query of kern-orm, and one that the database sends for an advisory lock or a setting, such as `searchPath` of a transaction;
   * - `script`: a script of `database.script`;
   * - `transaction`: a statement that the database sends to start or end a transaction or a nested one, such as `BEGIN`, `COMMIT`, or `SAVEPOINT kern_1`.
   *
   * A minor version may add a kind, so handle others too, such as in the `default` of a `switch`.
   */
  readonly kind: "query" | "script" | "transaction"
  /** SQL text of the statement or the script. */
  readonly text: string
  /**
   * Parameters as the driver sends them: PostgreSQL text and `null`, or the values that the client serializes, such as of a query of Orchid ORM through `@kern-orm/orchid-interop` with `postgresJsCodecs`.
   *
   * They may hold personal data and secrets.
   */
  readonly parameters: readonly unknown[]
  /**
   * Milliseconds from passing the statement to the driver until its result or error, with a fraction.
   *
   * It includes the wait for a connection of the pool, outside a transaction and a session, and for the earlier statements on the same connection, and excludes decoding the rows.
   */
  readonly duration: number
}

/** Event of a statement or a script that completed. */
export interface CompletedStatementEvent extends StatementEventFields {
  /** Command of the tag that PostgreSQL completed the statement with, such as `SELECT`; `null` for a script and for a statement without a command, such as an empty text. */
  readonly command: string | null
  /** Number of rows that the command tag reports, such as the rows that an `UPDATE` changes; `null` for a script. */
  readonly count: number | null
  readonly error?: undefined
}

/** Event of a statement or a script that failed. */
export interface FailedStatementEvent extends StatementEventFields {
  /**
   * Error that the driver rejected the statement with: `QueryError` when PostgreSQL rejected it, and otherwise `ConnectionError`, such as when no connection could be opened.
   *
   * Its message and `cause` may hold values of the statement.
   */
  readonly error: Error
  readonly command?: undefined
  readonly count?: undefined
}

/** Event that `onStatement` of `createDatabase` receives when a statement or a script completes or fails; only a failed one has `error`. */
export type StatementEvent = CompletedStatementEvent | FailedStatementEvent

/** Receives the event of each statement, see `onStatement` of `createDatabase`. */
export type StatementHandler = (event: StatementEvent) => void

/**
 * Wraps `driver` so that `onStatement` receives an event of each statement and script on its pool and on its reserved connections.
 *
 * A database without a handler uses its driver as it is, so that its statements cost nothing more.
 * It observes the driver rather than the coordinator, since only the driver gets every statement, see contributing/decisions/drivers/statement-events.md.
 *
 * `watched` tells whether every reserved connection gets a `ConnectionWatch`, as in a database that is not created for tests, see `observeStatements`.
 */
export function observeDriver(
  driver: Driver,
  onStatement: StatementHandler,
  watched: boolean,
): Driver {
  const getParameters = (statement: SqlStatement) => readDriverParameters(driver, statement)
  return {
    ...observeStatements(driver, onStatement, getParameters, false),
    async acquire() {
      const connection = await driver.acquire()
      return {
        ...observeStatements(connection, onStatement, getParameters, watched),
        release: () => connection.release(),
      }
    },
    close: () => driver.close(),
    listen: (channel, handlers) => driver.listen(channel, handlers),
  }
}

/**
 * Wraps the connection of an external transaction, and the connections of its savepoints, so that `onStatement` receives an event of each statement and script on them.
 *
 * Such a connection sends the text parameters of a statement.
 */
export function observeExternalConnection(
  connection: ExternalSavepoint["connection"],
  onStatement: StatementHandler,
): ExternalSavepoint["connection"] {
  const observed: ExternalSavepoint["connection"] = observeStatements(
    connection,
    onStatement,
    statement => statement.parameters,
    false,
  )
  if (connection.openSavepoint) {
    observed.openSavepoint = async () => {
      const savepoint = await connection.openSavepoint!()
      return {
        connection: observeExternalConnection(savepoint.connection, onStatement),
        release: () => savepoint.release(),
        rollback: () => savepoint.rollback(),
      }
    }
  }
  return observed
}

/** Returns the parameters that `driver` sends for `statement`. */
function readDriverParameters(driver: Driver, statement: SqlStatement): readonly unknown[] {
  try {
    return driver.getNativeParameters?.(statement) ?? statement.parameters
  } catch {
    // The statement already has its result or error, which the event must still report.
    return statement.parameters
  }
}

/**
 * Wraps the statements and scripts of `target`, a driver or a connection.
 *
 * With `watched`, for a connection that a `ConnectionWatch` wraps, they return the promise of `target` itself: one that settles later would let a transaction send `COMMIT` before the watch records a failure.
 * The events handle the rejection of that promise, so otherwise, where no watch gives the caller another promise, they return one of their own, so that a rejection that nothing handles stays unhandled.
 */
function observeStatements(
  target: Pick<Connection, "execute" | "executeScript">,
  onStatement: StatementHandler,
  getParameters: (statement: SqlStatement) => readonly unknown[],
  watched: boolean,
): Pick<Connection, "execute" | "executeScript"> {
  /**
   * Passes the event of `run` to the handler once its promise settles, before the caller gets the result.
   *
   * The reactions run in the async context of the call, so the handler reads the `AsyncLocalStorage` of the caller.
   */
  function observe<T>(
    run: () => Promise<T>,
    describe: () => Pick<StatementEvent, "kind" | "text" | "parameters">,
    getCompletion: (result: T) => Pick<CompletedStatementEvent, "command" | "count">,
  ): Promise<T> {
    const start = performance.now()
    const report = (
      outcome:
        | Pick<CompletedStatementEvent, "command" | "count">
        | Pick<FailedStatementEvent, "error">,
    ) => {
      const duration = performance.now() - start
      callHandler(
        () => onStatement({ ...describe(), duration, ...outcome }),
        error => logError("onStatement failed", error),
      )
    }
    const running = run()
    void running.then(
      result => report(getCompletion(result)),
      // A driver rejects with `QueryError` or `ConnectionError`.
      (error: Error) => report({ error }),
    )
    return watched ? running : running.then()
  }

  return {
    execute: statement =>
      observe(
        () => target.execute(statement),
        () => ({
          kind: statement instanceof TransactionStatement ? "transaction" : "query",
          text: statement.text,
          parameters: getParameters(statement),
        }),
        ({ command, count }) => ({ command, count }),
      ),
    executeScript: text =>
      observe(
        () => target.executeScript(text),
        () => ({ kind: "script", text, parameters: [] }),
        () => ({ command: null, count: null }),
      ),
  }
}
