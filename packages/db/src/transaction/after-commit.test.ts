import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"
import v8 from "node:v8"

import { getRejection, getThrownError } from "@kern-orm/test-harness/errors"
import type { RecordingDriverOptions } from "@kern-orm/test-harness/recording-driver"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"

import type { ExternalConnection } from "../database"
import { ConnectionError } from "../driver-error"

import { TransactionConnectionError } from "./connection-loss"
import { TransactionCoordinator } from "./coordinator"
import {
  createTestCoordinator,
  failOn,
  holdOn,
  markHandled,
  run,
  runLazily,
  settleCallbacks,
} from "./testing"

/** Coordinator over a recording driver whose `events` list its statements, with the connection that ran each, and the releases of connections in one order. */
function createObserved({ respond, release }: RecordingDriverOptions = {}, test = false) {
  const events: string[] = []
  const errors: unknown[] = []
  const { driver, statements } = createRecordingDriver({
    respond,
    release() {
      events.push("release")
      return release?.()
    },
  })
  const { acquire } = driver
  const observe = <T extends Pick<typeof driver, "execute">>(target: T, name: string): T => {
    const { execute } = target
    target.execute = statement => {
      events.push(`${name}: ${statement.text}`)
      return execute(statement)
    }
    return target
  }
  let acquired = 0
  observe(driver, "pool")
  driver.acquire = async () => observe(await acquire(), `${++acquired}`)
  const coordinator = new TransactionCoordinator(driver, {
    test,
    onAfterCommitError: error => errors.push(error),
  })
  /** Callback of `afterCommit` that records `name`. */
  const record = (name: string) => () => {
    events.push(name)
  }
  return { coordinator, driver, statements, events, errors, record }
}

/** Returns `events` without the statements: the callbacks and the releases of connections. */
function withoutStatements(events: readonly string[]): string[] {
  return events.filter(event => !event.includes(": "))
}

it("runs callbacks after the commit, once the connection is released, and resolves the transaction after them", async () => {
  const { coordinator, events, record } = createObserved()

  const result = await coordinator.transaction(async () => {
    coordinator.afterCommit(record("callback"))
    await run(coordinator, "inside")()
    return "done"
  })
  events.push("resolved")

  expect(result).toBe("done")
  expect(events).toEqual(["1: BEGIN", "1: inside", "1: COMMIT", "release", "callback", "resolved"])
})

it("runs callbacks only once the release of the connection completes", async () => {
  const releasing = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const { coordinator, events, record } = createObserved({
    release() {
      releasing.resolve()
      return released.promise
    },
  })

  const transaction = coordinator.transaction(async () => {
    coordinator.afterCommit(record("callback"))
    return "done"
  })
  await releasing.promise
  await settleCallbacks()
  expect(events).toEqual(["1: BEGIN", "1: COMMIT", "release"])
  released.resolve()

  expect(await transaction).toBe("done")
  expect(events).toEqual(["1: BEGIN", "1: COMMIT", "release", "callback"])
})

it("runs callbacks one after another in the order in which they were added", async () => {
  const { coordinator, events, record } = createObserved()

  await coordinator.transaction(async () => {
    coordinator.afterCommit(async () => {
      events.push("slow starts")
      await settleCallbacks()
      events.push("slow ends")
    })
    coordinator.afterCommit(record("quick"))
  })

  expect(events.slice(-3)).toEqual(["slow starts", "slow ends", "quick"])
})

it("runs the statements and transactions of a callback outside the transaction, also a statement that it returns unsent in a thenable, such as a query", async () => {
  const { coordinator, events } = createObserved()
  const context = new AsyncLocalStorage<string>()
  const seen: unknown[] = []

  await context.run("caller", () =>
    coordinator.transaction(() =>
      context.run("callback of the transaction", async () => {
        coordinator.afterCommit(() => {
          seen.push(coordinator.isInTransaction(), context.getStore())
        })
        coordinator.afterCommit(runLazily(coordinator, "query"))
        coordinator.afterCommit(() =>
          coordinator.transaction(async () => {
            coordinator.afterCommit(run(coordinator, "nested callback"))
          }),
        )
      }),
    ),
  )

  expect(seen).toEqual([false, "caller"])
  expect(events).toEqual([
    "1: BEGIN",
    "1: COMMIT",
    "release",
    "pool: query",
    "2: BEGIN",
    "2: COMMIT",
    "release",
    "pool: nested callback",
  ])
})

it("runs callbacks that need the only connection of the pool", async () => {
  let free = Promise.resolve()
  let release = () => {}
  const { driver, statements } = createRecordingDriver({
    async acquire() {
      await free
      ;({ promise: free, resolve: release } = Promise.withResolvers<void>())
    },
    release: () => release(),
  })
  const coordinator = new TransactionCoordinator(driver)

  await coordinator.transaction(async () => {
    coordinator.afterCommit(() => coordinator.transaction(run(coordinator, "after")))
  })

  expect(statements.map(({ text }) => text)).toEqual([
    "BEGIN",
    "COMMIT",
    "BEGIN",
    "after",
    "COMMIT",
  ])
})

it("runs each callback in the async context of the transaction, also after a callback, onAfterCommitError, or onReleaseError that entered another context", async () => {
  const context = new AsyncLocalStorage<string>()
  const { driver } = createRecordingDriver()
  const { acquire } = driver
  // Throws rather than rejects, so that the handler runs in the call that ends the transaction.
  driver.acquire = async () => ({
    ...(await acquire()),
    release() {
      throw new Error("failure")
    },
  })
  const coordinator = new TransactionCoordinator(driver, {
    onAfterCommitError: () => context.enterWith("onAfterCommitError"),
    onReleaseError: () => context.enterWith("onReleaseError"),
  })
  const seen: unknown[] = []
  const see = () => {
    seen.push(context.getStore())
  }

  await context.run("caller", () =>
    coordinator.transaction(async () => {
      coordinator.afterCommit(() => {
        see()
        context.enterWith("callback")
      })
      coordinator.afterCommit(() => {
        see()
        throw new Error("failure")
      })
      coordinator.afterCommit(see)
    }),
  )

  expect(seen).toEqual(["caller", "caller", "caller"])
})

describe("nested and joined transactions", () => {
  it("runs the callbacks of released nested transactions after the outermost commit, in the order in which they were added", async () => {
    const { coordinator, events, record } = createObserved()

    await coordinator.transaction(async () => {
      coordinator.afterCommit(record("before"))
      await coordinator.transaction(async () => {
        coordinator.afterCommit(record("nested"))
        await coordinator.transaction(async () => {
          coordinator.afterCommit(record("nested twice"))
        })
        coordinator.afterCommit(record("nested again"))
      })
      coordinator.afterCommit(record("after"))
    })

    expect(withoutStatements(events)).toEqual([
      "release",
      "before",
      "nested",
      "nested twice",
      "nested again",
      "after",
    ])
  })

  // Orchid ORM 1.79.1 ran the hooks of a nested $transaction that rolled back once the outermost one committed: https://github.com/romeerez/orchid-orm/blob/pqb%400.73.61/packages/pqb/src/adapters/adapter.ts#L894-L895
  it("drops the callbacks of a nested transaction that rolls back, with those of the nested transactions released in it", async () => {
    const { coordinator, events, record } = createObserved()
    const failure = new Error("failure")

    await coordinator.transaction(async () => {
      const nested = coordinator.transaction(async () => {
        coordinator.afterCommit(record("dropped"))
        await coordinator.transaction(async () => {
          coordinator.afterCommit(record("dropped with its enclosing level"))
        })
        throw failure
      })
      await expect(nested).rejects.toBe(failure)
      coordinator.afterCommit(record("kept"))
    })

    expect(withoutStatements(events)).toEqual(["release", "kept"])
  })

  it("keeps the callbacks added by a rejected callback of ensureTransaction that joined the transaction, as its changes", async () => {
    const { coordinator, events, record } = createObserved()

    await coordinator.transaction(async () => {
      const joined = coordinator.ensureTransaction(async () => {
        coordinator.afterCommit(record("joined"))
        throw new Error("failure")
      })
      await expect(joined).rejects.toThrow("failure")
    })

    expect(events.at(-1)).toBe("joined")
  })

  it("drops the callbacks of a nested transaction whose RELEASE was running when its transaction ended", async () => {
    const release = holdOn("RELEASE SAVEPOINT kern_1")
    const { coordinator, events, record } = createObserved({ respond: release.respond })

    const transaction = markHandled(
      coordinator.transaction(async () => {
        void markHandled(
          coordinator.transaction(async () => {
            coordinator.afterCommit(record("callback"))
          }),
        )
        await release.reached
      }),
    )
    await release.reached
    await settleCallbacks()
    release.resume()

    await expect(transaction).rejects.toThrow("a nested transaction was still running")
    expect(events).not.toContain("callback")
  })
})

describe("commit and rollback outcomes", () => {
  it("drops the callbacks when the callback of the transaction rejects", async () => {
    const { coordinator, events, record } = createObserved()

    const transaction = coordinator.transaction(async () => {
      coordinator.afterCommit(record("callback"))
      throw new Error("failure")
    })

    await expect(transaction).rejects.toThrow("failure")
    expect(events).toEqual(["1: BEGIN", "1: ROLLBACK", "release"])
  })

  it("drops the callbacks when PostgreSQL rolls back on COMMIT", async () => {
    const { coordinator, events, record } = createObserved({
      respond: ({ text }) => (text === "COMMIT" ? { command: "ROLLBACK" } : {}),
    })

    const transaction = coordinator.transaction(async () => {
      coordinator.afterCommit(record("callback"))
    })

    await expect(transaction).rejects.toThrow("Transaction was rolled back")
    expect(events).not.toContain("callback")
  })

  it("drops the callbacks when the connection fails during COMMIT, which may have committed", async () => {
    const { coordinator, events, record } = createObserved({
      respond: failOn("COMMIT", new ConnectionError("lost")),
    })

    const error = await getRejection(
      coordinator.transaction(async () => {
        coordinator.afterCommit(record("callback"))
      }),
    )

    expect(error).toBeInstanceOf(TransactionConnectionError)
    expect(events).not.toContain("callback")
  })

  it("runs the callbacks when COMMIT succeeds after a late ConnectionError of a statement that the callback did not await", async () => {
    const commit = holdOn("COMMIT")
    const { coordinator, driver, events, record } = createObserved({ respond: commit.respond })
    const late = Promise.withResolvers<never>()
    const { acquire } = driver
    driver.acquire = async () => {
      const connection = await acquire()
      const { execute } = connection
      connection.execute = statement =>
        statement.text === "late" ? late.promise : execute(statement)
      return connection
    }

    const transaction = coordinator.transaction(async () => {
      void markHandled(run(coordinator, "late")())
      coordinator.afterCommit(record("callback"))
    })
    await commit.reached
    late.reject(new ConnectionError("refused"))
    await settleCallbacks()
    commit.resume()
    await transaction

    expect(events.at(-1)).toBe("callback")
  })

  it("rejects the statements of a callback once closing the database is requested", async () => {
    const commit = holdOn("COMMIT")
    const { coordinator, errors } = createObserved({ respond: commit.respond })

    const transaction = coordinator.transaction(async () => {
      coordinator.afterCommit(run(coordinator, "after"))
    })
    await commit.reached
    const closing = coordinator.close()
    commit.resume()
    await transaction
    await closing

    expect(errors).toMatchObject([{ message: "Cannot execute a query: the database is closed" }])
  })
})

// Bun has no `queryObjects`.
it.skipIf(!!process.versions.bun)(
  "retains no callbacks in the async context of late code, such as a timer, once they ran, were dropped, or were passed to an enclosing level",
  async () => {
    class Captured {}
    // Declared outside `add`, whose functions all keep its variables.
    const doNothing = () => {}
    const { coordinator } = createObserved()
    const timers: ReturnType<typeof setTimeout>[] = []
    /** Adds a callback that refers to a new object, and starts a timer that keeps the async context. */
    const add = () => {
      const captured = new Captured()
      coordinator.afterCommit(() => void captured)
      timers.push(setTimeout(doNothing, 60_000))
    }
    const failure = new Error("failure")

    let retained: number
    try {
      await coordinator.transaction(async () => {
        add()
        await coordinator.transaction(async () => add())
        const nested = coordinator.transaction(async () => {
          add()
          throw failure
        })
        await expect(nested).rejects.toBe(failure)
      })
      const transaction = coordinator.transaction(async () => {
        add()
        throw failure
      })
      await expect(transaction).rejects.toBe(failure)
      // `queryObjects` collects garbage first.
      retained = v8.queryObjects(Captured, { format: "count" })
    } finally {
      for (const timer of timers) {
        clearTimeout(timer)
      }
    }

    expect(timers).toHaveLength(4)
    expect(retained).toBe(0)
  },
)

describe("errors of callbacks", () => {
  const originalConsoleError = console.error
  let logged: unknown[][]
  beforeEach(() => {
    logged = []
    console.error = (...values: unknown[]) => logged.push(values)
  })
  afterEach(() => {
    console.error = originalConsoleError
  })

  const thrown = new Error("thrown")
  const rejected = new Error("rejected")

  /** Adds a callback that throws, one that rejects, and one that records its call in `calls`. */
  function addFailing(coordinator: TransactionCoordinator, calls: string[]) {
    coordinator.afterCommit(() => {
      throw thrown
    })
    coordinator.afterCommit(() => Promise.reject(rejected))
    coordinator.afterCommit(() => {
      calls.push("later")
    })
    return Promise.resolve("done")
  }

  it("resolves the transaction, runs the later callbacks, and passes the errors to onAfterCommitError", async () => {
    const { coordinator, errors } = createObserved()
    const calls: string[] = []

    expect(await coordinator.transaction(() => addFailing(coordinator, calls))).toBe("done")

    expect(calls).toEqual(["later"])
    expect(errors).toEqual([thrown, rejected])
    expect(logged).toEqual([])
  })

  it("writes the errors to console.error without onAfterCommitError", async () => {
    const { driver } = createRecordingDriver()
    const coordinator = new TransactionCoordinator(driver)
    const calls: string[] = []

    expect(await coordinator.transaction(() => addFailing(coordinator, calls))).toBe("done")

    expect(calls).toEqual(["later"])
    expect(logged).toEqual([
      ["kern-db: a callback of afterCommit failed", thrown],
      ["kern-db: a callback of afterCommit failed", rejected],
    ])
  })

  it("writes the error to console.error with that of an onAfterCommitError that throws", async () => {
    const { driver } = createRecordingDriver()
    const handlerError = new Error("handler")
    const coordinator = new TransactionCoordinator(driver, {
      onAfterCommitError() {
        throw handlerError
      },
    })

    await coordinator.transaction(async () => {
      coordinator.afterCommit(() => Promise.reject(rejected))
    })

    expect(logged).toEqual([
      ["kern-db: onAfterCommitError failed", handlerError],
      ["kern-db: a callback of afterCommit failed", rejected],
    ])
  })
})

describe("code that cannot add a callback", () => {
  it("throws outside a transaction, in a session, and in a callback after the commit", async () => {
    const { coordinator, errors } = createObserved()
    const add = () => coordinator.afterCommit(() => {})
    const message = "Cannot run a callback after the commit outside a transaction"

    expect(add).toThrow(message)
    await coordinator.session(async () => {
      expect(add).toThrow(message)
    })
    await coordinator.transaction(async () => {
      coordinator.afterCommit(add)
    })
    expect(errors).toMatchObject([{ message: expect.stringContaining(message) }])
  })

  it("throws beside a running nested transaction, and in late code of a finished transaction", async () => {
    const { coordinator } = createObserved()
    const add = () => coordinator.afterCommit(() => {})

    const { promise: finished, resolve: finish } = Promise.withResolvers<void>()
    let late: Promise<void> | undefined
    await coordinator.transaction(async () => {
      late = finished.then(add)
      const { promise: held, resolve: release } = Promise.withResolvers<void>()
      const nested = coordinator.transaction(() => held)
      expect(add).toThrow(
        "Cannot add a callback of afterCommit: a nested transaction is running; await it first",
      )
      release()
      await nested
    })
    finish()

    await expect(late!).rejects.toThrow(
      "Cannot add a callback of afterCommit: its transaction is already finished",
    )
  })
})

describe("sessions", () => {
  it("runs the callbacks of a transaction of a session on its connection, also while the database closes", async () => {
    const { coordinator, events } = createObserved()

    let closing: Promise<void> | undefined
    const commits = async () => {
      await coordinator.transaction(async () => {
        coordinator.afterCommit(run(coordinator, "after"))
      })
    }
    await using session = await coordinator.openSession()
    await session.run(commits)
    const { promise: held, resolve: resume } = Promise.withResolvers<void>()
    const running = coordinator.session(() => held.then(commits))
    await settleCallbacks()
    closing = coordinator.close()
    resume()
    await running
    await session.close()
    await closing

    expect(events).toEqual([
      "1: BEGIN",
      "1: COMMIT",
      "1: after",
      "2: BEGIN",
      "2: COMMIT",
      "2: after",
      "release",
      "release",
    ])
  })

  it("runs the callbacks of a transaction whose session ended during its COMMIT, whose statements then reject", async () => {
    const commit = holdOn("COMMIT")
    const { coordinator, errors, events, record } = createObserved({ respond: commit.respond })

    let transaction: Promise<void> | undefined
    const session = markHandled(
      coordinator.session(async () => {
        transaction = coordinator.transaction(async () => {
          coordinator.afterCommit(record("callback"))
          coordinator.afterCommit(run(coordinator, "after"))
        })
        await commit.reached
      }),
    )
    await commit.reached
    await settleCallbacks()
    commit.resume()

    await expect(session).rejects.toThrow("a transaction of it was still running")
    await transaction
    expect(events).toContain("callback")
    expect(errors).toMatchObject([
      { message: "Cannot execute a query: its session is already finished" },
    ])
  })
})

describe("test transactions", () => {
  it("runs the callbacks after the outermost transaction of the code under test, and rolls back their statements and transactions with the test", async () => {
    const { coordinator, events } = createObserved({}, true)

    await coordinator.testTransaction(async () => {
      await coordinator.transaction(async () => {
        await coordinator.transaction(async () => {
          coordinator.afterCommit(run(coordinator, "after"))
          coordinator.afterCommit(() => coordinator.transaction(run(coordinator, "transaction")))
        })
        await run(coordinator, "inside")()
      })
      events.push("resolved")
    })

    expect(events).toEqual([
      "1: BEGIN",
      "1: SAVEPOINT kern_1",
      "1: SAVEPOINT kern_2",
      "1: RELEASE SAVEPOINT kern_2",
      "1: inside",
      "1: RELEASE SAVEPOINT kern_1",
      "1: SAVEPOINT kern_1",
      "1: after",
      "1: RELEASE SAVEPOINT kern_1",
      "1: SAVEPOINT kern_1",
      "1: transaction",
      "1: RELEASE SAVEPOINT kern_1",
      "resolved",
      "1: ROLLBACK",
      "release",
    ])
  })

  it("throws in a test transaction, a nested one, and the seed of a test fixture alone, as outside a transaction in production", async () => {
    const { coordinator } = createObserved({}, true)
    const messages: string[] = []
    const add = async () => {
      messages.push((getThrownError(() => coordinator.afterCommit(() => {})) as Error).message)
    }

    await using _fixture = await coordinator.createTestFixture(add)
    await coordinator.testTransaction(async () => {
      await add()
      await coordinator.testTransaction(add)
    })

    const message =
      "Cannot run a callback after the commit outside a transaction; a test transaction alone does not count"
    expect(messages).toEqual([message, message, message])
  })

  it("runs the callbacks of a transaction in the seed of a test fixture and in an open test transaction", async () => {
    const { coordinator, events, record } = createObserved({}, true)
    const commits = (name: string) => () =>
      coordinator.transaction(async () => {
        coordinator.afterCommit(record(name))
      })

    await using _fixture = await coordinator.createTestFixture(commits("seed"))
    await using opened = await coordinator.openTestTransaction()
    await opened.run(commits("open test transaction"))

    expect(withoutStatements(events)).toEqual(["seed", "open test transaction"])
  })

  it("does not wait for the callbacks of a transaction that the test did not await, whose later statements reject", async () => {
    const { coordinator, errors, events } = createObserved({}, true)
    const { promise: ended, resolve: end } = Promise.withResolvers<void>()

    let transaction: Promise<void> | undefined
    await coordinator.testTransaction(async () => {
      transaction = coordinator.transaction(async () => {
        coordinator.afterCommit(async () => {
          await ended
          await run(coordinator, "after")()
        })
      })
    })
    end()
    await transaction

    expect(events).toEqual([
      "1: BEGIN",
      "1: SAVEPOINT kern_1",
      "1: RELEASE SAVEPOINT kern_1",
      "1: ROLLBACK",
      "release",
    ])
    expect(errors).toMatchObject([
      { message: "Cannot execute a query: its transaction is already finished" },
    ])
  })

  it("drops the callbacks of a test transaction inside a transaction, which always rolls back", async () => {
    const { coordinator, events, record } = createObserved({}, true)

    await coordinator.testTransaction(() =>
      coordinator.transaction(async () => {
        await coordinator.testTransaction(async () => {
          coordinator.afterCommit(record("test transaction"))
          await coordinator.transaction(async () => {
            coordinator.afterCommit(record("nested in it"))
          })
        })
        coordinator.afterCommit(record("transaction"))
      }),
    )

    expect(withoutStatements(events)).toEqual(["transaction", "release"])
  })

  it("drops the callbacks of a transaction that the end of its test rolls back, by its abort or by the rejection of its callback", async () => {
    const { coordinator, events, record } = createObserved({}, true)
    const controller = new AbortController()
    const reason = new Error("timeout")
    const started: Promise<unknown>[] = []
    /** Starts a transaction with a callback that runs until the test ends. */
    const start = async () => {
      const { promise: held, resolve } = Promise.withResolvers<void>()
      started.push(
        markHandled(
          coordinator.transaction(async () => {
            coordinator.afterCommit(record("callback"))
            resolve()
            await settleCallbacks()
          }),
        ),
      )
      await held
    }

    const aborted = markHandled(
      coordinator.testTransaction(
        async () => {
          await start()
          controller.abort(reason)
        },
        { signal: controller.signal },
      ),
    )
    await expect(aborted).rejects.toBe(reason)
    const failed = coordinator.testTransaction(async () => {
      await start()
      throw new Error("failure")
    })
    await expect(failed).rejects.toThrow("failure")

    const outcomes = await Promise.allSettled(started)
    expect(outcomes.map(({ status }) => status)).toEqual(["rejected", "rejected"])
    expect(events).not.toContain("callback")
  })

  it("drops the callbacks of a transaction that its preempted test transaction rolls back", async () => {
    const calls: string[] = []
    const { coordinator } = createTestCoordinator()

    await using _fixture = await coordinator.createTestFixture(() => Promise.resolve())
    const { promise: started, resolve: start } = Promise.withResolvers<void>()
    const { promise: held, resolve: finish } = Promise.withResolvers<void>()
    const preempted = markHandled(
      coordinator.testTransaction(() =>
        coordinator.transaction(async () => {
          coordinator.afterCommit(() => {
            calls.push("callback")
          })
          start()
          await held
        }),
      ),
    )
    await started
    await coordinator.testTransaction(run(coordinator, "next"))
    finish()

    await expect(preempted).rejects.toThrow("its test fixture started another level")
    expect(calls).toEqual([])
  })
})

describe("external transactions", () => {
  /** Coordinator and the connection of an external transaction whose owner keeps the functions of `afterCommit` in `taken`. */
  async function createExternal() {
    const observed = createObserved()
    const { execute, executeScript } = await observed.driver.acquire()
    const taken: (() => Promise<void>)[] = []
    const connection: ExternalConnection = {
      execute,
      executeScript,
      afterCommit(callback) {
        observed.events.push("taken")
        taken.push(callback)
      },
    }
    return { ...observed, connection, taken }
  }

  it("passes a callback to the owner when it is added or its nested transaction is released, and the owner runs it", async () => {
    const { coordinator, connection, events, record, taken } = await createExternal()

    await coordinator.externalTransaction(connection, async () => {
      coordinator.afterCommit(record("callback"))
      await coordinator.transaction(async () => {
        coordinator.afterCommit(run(coordinator, "nested"))
      })
    })
    events.push("committed")
    for (const callback of taken) {
      await callback()
    }

    expect(events).toEqual([
      "taken",
      "1: SAVEPOINT kern_1",
      "1: RELEASE SAVEPOINT kern_1",
      "taken",
      "committed",
      "callback",
      "pool: nested",
    ])
  })

  it("passes no callback of a nested transaction that rolls back, and keeps the passed ones when the callback rejects, since the owner may still commit", async () => {
    const { coordinator, connection, events, record, taken } = await createExternal()
    const failure = new Error("failure")

    const external = coordinator.externalTransaction(connection, async () => {
      coordinator.afterCommit(record("callback"))
      const nested = coordinator.transaction(async () => {
        coordinator.afterCommit(record("nested"))
        throw new Error("nested")
      })
      await expect(nested).rejects.toThrow("nested")
      throw failure
    })
    await expect(external).rejects.toBe(failure)
    await Promise.all(taken.map(callback => callback()))

    expect(events.at(-1)).toBe("callback")
    expect(events).not.toContain("nested")
  })

  it("runs a callback in the async context in which the owner calls its function, outside the transaction, and leaves that context unchanged", async () => {
    const { coordinator, connection, errors } = await createExternal()
    const context = new AsyncLocalStorage<string>()
    const seen: unknown[] = []
    const { promise: committed, resolve: commit } = Promise.withResolvers<void>()
    const callbacks: Promise<void>[] = []
    /** What the owner sees before and after it calls the function, and once the callback settled. */
    const owner: unknown[][] = []
    // The reaction of a promise runs in the context where it was added, which is inside the external transaction.
    connection.afterCommit = callback => {
      callbacks.push(
        committed.then(() =>
          context.run("owner", async () => {
            const read = () => [context.getStore(), coordinator.isInTransaction()]
            owner.push(read())
            const running = callback()
            owner.push(read())
            await running
            owner.push(read())
          }),
        ),
      )
    }

    await context.run("external", () =>
      coordinator.externalTransaction(connection, () =>
        context.run("registration", async () => {
          coordinator.afterCommit(async () => {
            seen.push(context.getStore(), coordinator.isInTransaction())
            context.enterWith("callback")
            await run(coordinator, "after")()
          })
        }),
      ),
    )
    commit()
    await Promise.all(callbacks)

    expect(seen).toEqual(["owner", false])
    expect(owner).toEqual([
      ["owner", true],
      ["owner", true],
      ["owner", true],
    ])
    expect(errors).toEqual([])
  })

  it("resolves the function of a callback that fails, whose error goes to onAfterCommitError", async () => {
    const { coordinator, connection, errors, taken } = await createExternal()
    const failure = new Error("failure")

    await coordinator.externalTransaction(connection, async () => {
      coordinator.afterCommit(() => Promise.reject(failure))
    })
    await taken[0]!()

    expect(errors).toEqual([failure])
  })

  it("throws, also in a nested transaction, when the connection has no afterCommit", async () => {
    const { coordinator, connection } = await createExternal()
    const { afterCommit: _, ...withoutAfterCommit } = connection
    const add = async () => {
      expect(() => coordinator.afterCommit(() => {})).toThrow("whose connection has no afterCommit")
    }

    await coordinator.externalTransaction(withoutAfterCommit, async () => {
      await add()
      await coordinator.transaction(add)
    })
  })

  it("throws the error of afterCommit of the connection, after which the external transaction goes on", async () => {
    const { coordinator, connection, events } = await createExternal()
    const failure = new Error("not taken")
    connection.afterCommit = () => {
      throw failure
    }

    await coordinator.externalTransaction(connection, async () => {
      expect(getThrownError(() => coordinator.afterCommit(() => {}))).toBe(failure)
      await run(coordinator, "later")()
    })

    expect(events).toEqual(["1: later"])
  })

  it("can only roll back when afterCommit of the connection throws for a released nested transaction", async () => {
    const { coordinator, connection } = await createExternal()
    const failure = new Error("not taken")
    connection.afterCommit = () => {
      throw failure
    }

    const external = coordinator.externalTransaction(connection, async () => {
      const nested = coordinator.transaction(async () => {
        coordinator.afterCommit(() => {})
      })
      await expect(nested).rejects.toBe(failure)
    })

    await expect(external).rejects.toThrow("External transaction can only roll back")
  })

  it("fails as when afterCommit of the connection throws when it returns a promise, whose rejection it handles", async () => {
    const { coordinator, connection } = await createExternal()
    // The type rejects an async method, which code without types may still pass.
    connection.afterCommit = (() => Promise.reject(new Error("not taken"))) as never
    const message =
      "afterCommit of the connection of an external transaction must take the callback synchronously"

    const external = coordinator.externalTransaction(connection, async () => {
      expect(() => coordinator.afterCommit(() => {})).toThrow(message)
      const nested = coordinator.transaction(async () => {
        coordinator.afterCommit(() => {})
      })
      await expect(nested).rejects.toThrow(message)
    })

    await expect(external).rejects.toThrow("External transaction can only roll back")
  })
})
