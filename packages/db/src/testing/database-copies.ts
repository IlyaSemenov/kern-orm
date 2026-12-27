// Copies of the database of the tests, one for each test whose transactions commit: a template that is prepared once, and the copies in which the tests run.

import type { Driver } from "../driver"
import { createStatement } from "../driver"
import type { TransactionCoordinator } from "../transaction/coordinator"
import type { Rejection } from "../transaction/level/rejection"
import { suppress } from "../transaction/level/rejection"
import { settleUnlessAborted } from "../transaction/test-levels/abort"

import type { TemporaryDatabase } from "./temporary-database"
import { createTemporaryDatabase } from "./temporary-database"

/** Options of `wrapTestWithCommits`: how its tests connect to their databases, and what the databases hold. */
export interface CommitTestOptions {
  /**
   * Creates a driver connected to the database `name` on the server of the tests, with a client of its own, which closes with the driver.
   *
   * A test rejects before `prepare` or its body runs when the driver is connected to another database.
   */
  connect(name: string): Driver
  /**
   * Fills an empty database, which every test then gets a copy of, such as by applying your migrations.
   *
   * It runs once before the first test, and the database of the test helpers runs its statements and transactions in the new database meanwhile.
   */
  prepare(): PromiseLike<unknown>
}

/** Copies of a database created with `test: true`, in which its statements run instead of on its own connections. */
export interface DatabaseCopies {
  /**
   * Runs `callback` in a new copy, where transactions commit and run on connections of their own, and drops the copy once `callback` resolves and its transactions end.
   *
   * When `callback` rejects, `signal` aborts, or `close` is called, it drops the copy without waiting for the statements still running in it, and rejects, after an abort with the reason of the signal.
   */
  run<T>(callback: () => PromiseLike<T>, signal?: AbortSignal): Promise<T>
  /**
   * Ends the tests still running in copies and drops the copies and the template, which the next `run` prepares again.
   *
   * It tries again to drop those whose dropping failed, and rejects when it fails again, since the result of a test that has already ended reports nothing.
   * A call while nothing was created since the last one returns the same closing.
   */
  close(): Promise<void>
}

/** Databases created from the first test that commits until `close`. */
interface Generation {
  /** Aborts the preparation and the tests of the generation. */
  readonly controller: AbortController
  readonly template: Promise<TemporaryDatabase>
  /** The template and every copy, also the dropped ones, whose `drop` does nothing. */
  readonly databases: TemporaryDatabase[]
  /** Calls of `run` that have not settled. */
  readonly running: Set<Promise<unknown>>
}

/** Drivers of the copies in which tests run, without those that fill a template, by the coordinators that run their statements. */
const testDrivers = /* @__PURE__ */ new WeakMap<TransactionCoordinator, Driver>()

/** Returns the driver of the copy in which the current test of the database of `coordinator` runs, whichever `DatabaseCopies` created it; it throws outside of one. */
export function findCommitTestDriver(coordinator: TransactionCoordinator): Driver {
  const copy = coordinator.getCopy()
  const driver = copy && testDrivers.get(copy)
  if (!driver) {
    throw new Error("getCommitTestDriver works only in a test of wrapTestWithCommits")
  }
  return driver
}

/** Creates the copies of the database of `coordinator`, whose driver creates and drops them on its server. */
export function createDatabaseCopies(
  coordinator: TransactionCoordinator,
  { connect, prepare }: CommitTestOptions,
): DatabaseCopies {
  // The database passes its operations to the copy, so that the application does not pass the copy to the code under test: contributing/decisions/testing/temporary-databases.md
  const server = coordinator.driver
  let generation: Generation | undefined
  let closing = Promise.resolve()

  /**
   * Runs `callback` with the statements of the database in `copy`, which must be connected to database `name`, and closes `copy` after the transactions that `callback` started.
   *
   * After a failure or an abort, it does not wait for the transactions, which may wait for each other, or for a test that has ended, forever: the caller must drop the database under them.
   */
  async function runIn<T>(
    copy: TransactionCoordinator,
    name: string,
    callback: () => PromiseLike<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const start = async () => {
      await checkDatabase(copy.driver, name)
      // An abort during the check has already rejected the run, so the callback must not start.
      signal.throwIfAborted()
      return coordinator.runInCopy(copy, callback)
    }
    try {
      const result = await rejectOnAbort(start, signal)
      await rejectOnAbort(() => copy.close(), signal)
      return result
    } catch (error) {
      // From now on, the statements of the callback reject; the closing fails with the connections that dropping the database ends.
      copy.close().catch(() => {})
      throw error
    }
  }

  async function createTemplate(
    databases: TemporaryDatabase[],
    signal: AbortSignal,
  ): Promise<TemporaryDatabase> {
    const database = await createTemporaryDatabase(server)
    databases.push(database)
    try {
      signal.throwIfAborted()
      // Closed before it is copied, since PostgreSQL does not copy a database while something is connected to it.
      await runIn(coordinator.createCopy(connect(database.name)), database.name, prepare, signal)
      return database
    } catch (error) {
      // A failure to drop the database suppresses the error in a `SuppressedError`.
      await using _dropped = database
      throw error
    }
  }

  function startGeneration(): Generation {
    const controller = new AbortController()
    const databases: TemporaryDatabase[] = []
    const template = createTemplate(databases, controller.signal)
    // The tests report the failure, which stays for those that follow, since another attempt would only repeat it.
    template.catch(() => {})
    return { controller, template, databases, running: new Set() }
  }

  async function runInCopy<T>(
    { controller, template, databases }: Generation,
    callback: () => PromiseLike<T>,
    testSignal: AbortSignal | undefined,
  ): Promise<T> {
    const signal = testSignal ? AbortSignal.any([testSignal, controller.signal]) : controller.signal
    // An aborted test leaves the preparation to the tests that follow.
    const { name } = await rejectOnAbort(() => template, signal)
    await using database = await createTemporaryDatabase(server, { template: name })
    databases.push(database)
    signal.throwIfAborted()
    const driver = connect(database.name)
    const copy = coordinator.createCopy(driver)
    testDrivers.set(copy, driver)
    try {
      return await runIn(copy, database.name, callback, signal)
    } finally {
      // Code of the test that is still running keeps its async context.
      testDrivers.delete(copy)
    }
  }

  async function closeGeneration({
    controller,
    template,
    databases,
    running,
  }: Generation): Promise<void> {
    controller.abort(
      new Error(
        "The test did not end before the hooks after the tests or the closing of the database",
      ),
    )
    await Promise.allSettled([template, ...running])
    let rejection: Rejection | undefined
    for (const dropping of await Promise.allSettled(databases.map(database => database.drop()))) {
      if (dropping.status === "rejected") {
        rejection = suppress(
          dropping.reason,
          rejection,
          "Dropping several databases of the tests that commit failed",
        )
      }
    }
    if (rejection) {
      throw rejection.error
    }
  }

  return {
    async run(callback, signal) {
      signal?.throwIfAborted()
      generation ??= startGeneration()
      const { running } = generation
      const result = runInCopy(generation, callback, signal)
      running.add(result)
      try {
        return await result
      } finally {
        running.delete(result)
      }
    },
    close() {
      if (generation) {
        closing = closeGeneration(generation)
        generation = undefined
      }
      return closing
    },
  }
}

/** Checks that `driver` opened database `name`, so that code of the application cannot commit changes to the wrong database. */
async function checkDatabase(driver: Driver, name: string): Promise<void> {
  const { rows } = await driver.execute(createStatement("SELECT current_database()::text"))
  const connected = rows[0]?.[0]
  if (connected !== name) {
    throw new Error(
      `wrapTestWithCommits expected database ${name}, but connect opened ${connected}. Check whether the client URL overrides the database name.`,
    )
  }
}

/** Runs `start` and settles as its promise, or rejects with the reason of `signal` when it aborts first. */
function rejectOnAbort<T>(start: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return signal.aborted
    ? Promise.reject(signal.reason)
    : settleUnlessAborted(start, signal, () => true)
}
