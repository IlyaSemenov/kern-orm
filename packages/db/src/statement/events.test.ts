import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"

import { getRejection } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"

import type { Database, DatabaseOptions, ExternalSavepoint } from "../database"
import { createDatabase, getCoordinator } from "../database"
import type { Connection, SqlStatement } from "../driver"
import { ConnectionError, QueryError } from "../driver-error"
import { failOn, markHandled, settleCallbacks } from "../transaction/testing"

import type { StatementEvent } from "./events"

const failure = new QueryError("rejected", { code: "42601", constraint: undefined })

/** Creates a database over a recording driver that collects the events of its statements. */
function createObservedDatabase(
  recordingOptions?: Parameters<typeof createRecordingDriver>[0],
  options?: Partial<DatabaseOptions>,
) {
  const events: StatementEvent[] = []
  const recording = createRecordingDriver(recordingOptions)
  const database = createDatabase({
    driver: recording.driver,
    onStatement: event => void events.push(event),
    ...options,
  })
  return { ...recording, database, events }
}

/** Kind and text of each event, with `failed` for one with an error. */
function summarize(events: readonly StatementEvent[]): string[] {
  return events.map(({ kind, text, error }) => `${kind}: ${text}${error ? " failed" : ""}`)
}

describe("events", () => {
  it("has the text, the parameters, the duration, the command, and the row count of a statement on the pool, without its rows", async () => {
    const { database, events } = createObservedDatabase({
      respond: () => ({ command: "UPDATE", count: 2, rows: [["secret"]] }),
    })

    await database.query`UPDATE form SET name = ${"Survey"}`

    expect(events).toEqual([
      {
        kind: "query",
        text: "UPDATE form SET name = $1",
        parameters: ["Survey"],
        duration: expect.any(Number),
        command: "UPDATE",
        count: 2,
      },
    ])
  })

  it("has the error of a failed statement on the pool, which rejects with it", async () => {
    const { database, events } = createObservedDatabase({ respond: failOn("SELECT $1", failure) })

    const error = await getRejection(
      database.execute({ text: "SELECT $1", parameters: ["Survey"] }),
    )

    expect(error).toBe(failure)
    expect(events).toEqual([
      {
        kind: "query",
        text: "SELECT $1",
        parameters: ["Survey"],
        duration: expect.any(Number),
        error: failure,
      },
    ])
    expect(events[0]!.error).toBe(failure)
  })

  it("has null as the command and the row count of a script", async () => {
    const { database, events } = createObservedDatabase()

    await database.script("SELECT 1; SELECT 2")

    expect(events).toEqual([
      {
        kind: "script",
        text: "SELECT 1; SELECT 2",
        parameters: [],
        duration: expect.any(Number),
        command: null,
        count: null,
      },
    ])
  })

  it("has the error of a failed script", async () => {
    const { database, events } = createObservedDatabase({ respond: failOn("SELEC", failure) })

    expect(await getRejection(database.script("SELEC"))).toBe(failure)
    expect(events).toMatchObject([{ kind: "script", text: "SELEC", error: failure }])
  })

  it("measures the duration until the driver answers", async () => {
    const { database, events } = createObservedDatabase({
      async respond() {
        await new Promise(resolve => setTimeout(resolve, 30))
        return {}
      },
    })

    await database.query`SELECT 1`

    // A timer may fire up to a millisecond early.
    expect(events[0]!.duration).toBeGreaterThanOrEqual(28)
  })

  it("has the parameters that the driver sends in place of the text", async () => {
    const { driver } = createRecordingDriver()
    const { database, events } = createObservedDatabase(undefined, {
      driver: {
        ...driver,
        getNativeParameters: ({ text }) => (text === "SELECT $1" ? [{ name: "Kern" }] : undefined),
      },
    })

    await database.execute({ text: "SELECT $1", parameters: [] })
    await database.transaction(async () => {
      await database.execute({ text: "SELECT $1", parameters: [] })
      await database.execute({ text: "SELECT $1::text", parameters: ["1"] })
    })

    expect(
      events.filter(({ kind }) => kind === "query").map(({ parameters }) => parameters),
    ).toEqual([[{ name: "Kern" }], [{ name: "Kern" }], ["1"]])
  })

  it("has the error of a statement whose parameters the driver fails to read", async () => {
    const unsent = new ConnectionError("no values", { unsent: true })
    const { driver } = createRecordingDriver({ respond: failOn("SELECT $1", unsent) })
    const { database, events } = createObservedDatabase(undefined, {
      driver: {
        ...driver,
        getNativeParameters() {
          throw new Error("no values")
        },
      },
    })

    expect(await getRejection(database.execute({ text: "SELECT $1", parameters: [] }))).toBe(unsent)
    expect(events).toMatchObject([{ text: "SELECT $1", parameters: [], error: unsent }])
  })
})

describe("statements", () => {
  it("reports a transaction with its nested transactions, whose control statements have a kind of their own", async () => {
    const { database, events, statements } = createObservedDatabase({
      respond: failOn("SELECT 3", failure),
    })

    await database.transaction(async () => {
      await database.query`SELECT 1`
      await database.transaction(async () => {
        await database.query`SELECT 2`
      })
      await getRejection(
        database.transaction(async () => {
          await database.query`SELECT 3`
        }),
      )
      await database.script("SELECT 4")
    })

    expect(summarize(events)).toEqual([
      "transaction: BEGIN",
      "query: SELECT 1",
      "transaction: SAVEPOINT kern_1",
      "query: SELECT 2",
      "transaction: RELEASE SAVEPOINT kern_1",
      "transaction: SAVEPOINT kern_1",
      "query: SELECT 3 failed",
      "transaction: ROLLBACK TO SAVEPOINT kern_1",
      "transaction: RELEASE SAVEPOINT kern_1",
      "script: SELECT 4",
      "transaction: COMMIT",
    ])
    expect(statements.every(({ connection }) => connection === 1)).toBe(true)
  })

  it.each([undefined, "serializable"] as const)(
    "reports the start and the rollback of a transaction at isolation level %s",
    async isolation => {
      const { database, events } = createObservedDatabase()

      await getRejection(database.transaction(() => Promise.reject(failure), { isolation }))

      expect(summarize(events)).toEqual([
        isolation ? "transaction: BEGIN ISOLATION LEVEL SERIALIZABLE" : "transaction: BEGIN",
        "transaction: ROLLBACK",
      ])
    },
  )

  it("reports the statements of advisory locks and settings as queries", async () => {
    const { database, events } = createObservedDatabase()

    await database.transaction(() => database.lock("job"), { lockTimeout: 100 })

    expect(events.map(({ kind, parameters }) => [kind, parameters])).toEqual([
      ["transaction", []],
      ["query", ["lock_timeout", "100"]],
      ["query", ["job"]],
      ["transaction", []],
    ])
  })

  it("reports the statement of the access mode of a nested transaction as a query", async () => {
    const { database, events } = createObservedDatabase()

    await database.transaction(() =>
      database.transaction(() => Promise.resolve(), { readOnly: true }),
    )

    expect(summarize(events)).toEqual([
      "transaction: BEGIN",
      "transaction: SAVEPOINT kern_1",
      "query: SELECT set_config('transaction_read_only', 'on', true)",
      "transaction: RELEASE SAVEPOINT kern_1",
      "transaction: COMMIT",
    ])
  })

  it("reports the statements of a session, of its transactions, and of an open session", async () => {
    const { database, events } = createObservedDatabase()

    await database.session(async () => {
      await database.query`SELECT 1`
      await database.transaction(async () => {
        await database.query`SELECT 2`
      })
    })
    await using session = await database.openSession()
    await session.run(async () => {
      await database.query`SELECT 3`
    })

    expect(summarize(events)).toEqual([
      "query: SELECT 1",
      "transaction: BEGIN",
      "query: SELECT 2",
      "transaction: COMMIT",
      "query: SELECT 3",
    ])
  })

  it("reports the statements of an external transaction with the text parameters that its connection sends", async () => {
    const { driver } = createRecordingDriver()
    const { database, events } = createObservedDatabase(undefined, {
      driver: { ...driver, getNativeParameters: () => ["native"] },
    })
    const { execute, executeScript } = await createRecordingDriver().driver.acquire()

    await database.externalTransaction({ execute, executeScript }, async () => {
      await database.query`SELECT ${"text"}`
      await database.transaction(() => database.script("SELECT 1"))
    })

    expect(summarize(events)).toEqual([
      "query: SELECT $1",
      "transaction: SAVEPOINT kern_1",
      "script: SELECT 1",
      "transaction: RELEASE SAVEPOINT kern_1",
    ])
    expect(events[0]!.parameters).toEqual(["text"])
  })

  it("reports the statements of a nested transaction in a savepoint of the client of an external transaction", async () => {
    const { database, events } = createObservedDatabase()
    const { driver, statements, scripts } = createRecordingDriver()
    const connection = await driver.acquire()
    const openSavepoint = async (): Promise<ExternalSavepoint> => ({
      connection: { ...(await driver.acquire()), openSavepoint },
      release: async () => {},
      rollback: async () => {},
    })

    await database.externalTransaction({ ...connection, openSavepoint }, () =>
      database.transaction(async () => {
        await database.query`SELECT 1`
        await database.transaction(() => database.script("SELECT 2"))
      }),
    )

    expect(summarize(events)).toEqual([
      "transaction: SAVEPOINT kern_1",
      "query: SELECT 1",
      "transaction: SAVEPOINT kern_2",
      "script: SELECT 2",
      "transaction: RELEASE SAVEPOINT kern_2",
      "transaction: RELEASE SAVEPOINT kern_1",
    ])
    expect(statements).toContainEqual({ connection: 2, text: "SELECT 1", parameters: [] })
    expect(scripts).toEqual([{ connection: 3, script: "SELECT 2" }])
  })

  it("reports the statements of a test transaction with the savepoints around them", async () => {
    const { database, events } = createObservedDatabase(undefined, { test: true })

    await getCoordinator(database).testTransaction(async () => {
      await database.query`SELECT 1`
    })

    expect(summarize(events)).toEqual([
      "transaction: BEGIN",
      "transaction: SAVEPOINT kern_1",
      "query: SELECT 1",
      "transaction: RELEASE SAVEPOINT kern_1",
      "transaction: ROLLBACK",
    ])
  })

  it("reports a statement that the driver rejected without sending it, but neither one that the database rejected nor a failure to get a connection", async () => {
    const unsent = new ConnectionError("refused", { unsent: true })
    const { database, events } = createObservedDatabase({
      respond: failOn("SELECT 1", unsent),
      acquire() {
        throw unsent
      },
    })

    await getRejection(database.query`SELECT 1`)
    await getRejection(database.transaction(async () => {}))
    await database.close()
    await getRejection(database.query`SELECT 2`)

    expect(events).toMatchObject([{ text: "SELECT 1", error: { unsent: true } }])
  })
})

describe("handler", () => {
  const originalConsoleError = console.error
  let logged: unknown[][]

  beforeEach(() => {
    logged = []
    console.error = (...values: unknown[]) => logged.push(values)
  })

  afterEach(() => {
    console.error = originalConsoleError
  })

  it("runs in the async context of the code that ran the statement, on the pool and in a transaction", async () => {
    const requests = new AsyncLocalStorage<string>()
    const seen: string[] = []
    const { database } = createObservedDatabase(undefined, {
      onStatement: ({ text }) => void seen.push(`${requests.getStore()}: ${text}`),
    })

    await Promise.all([
      requests.run("pool", async () => {
        await database.query`SELECT 1`
      }),
      requests.run("transaction", () =>
        database.transaction(async () => {
          await database.query`SELECT 2`
          await requests.run("inner", async () => {
            await database.query`SELECT 3`
          })
        }),
      ),
    ])

    expect(seen.toSorted()).toEqual([
      "inner: SELECT 3",
      "pool: SELECT 1",
      "transaction: BEGIN",
      "transaction: COMMIT",
      "transaction: SELECT 2",
    ])
  })

  it("runs before the code that ran the statement gets its result", async () => {
    const order: string[] = []
    const { database } = createObservedDatabase(undefined, {
      onStatement: () => void order.push("event"),
    })

    await database.query`SELECT 1`
    order.push("result")

    expect(order).toEqual(["event", "result"])
  })

  it.each([
    { where: "on the pool", options: {}, run: (_: Database, execute: () => void) => execute() },
    {
      where: "in a transaction",
      options: {},
      run: (database: Database, execute: () => void) => database.transaction(async () => execute()),
    },
    {
      where: "in a transaction of a test",
      options: { test: true },
      run: (database: Database, execute: () => void) =>
        getCoordinator(database).testTransaction(() => database.transaction(async () => execute())),
    },
    {
      where: "in an external transaction",
      options: {},
      run: (database: Database, execute: () => void, connection: Connection) =>
        database.externalTransaction(connection, async () => execute()),
    },
  ])("does not count as handling the rejection of a statement $where", async ({ options, run }) => {
    const { driver } = createRecordingDriver()
    const connection = await driver.acquire()
    let rejected: Promise<never> | undefined
    const respond = (target: Pick<Connection, "execute">) => (statement: SqlStatement) =>
      statement.text === "SELECT 1"
        ? (rejected = Promise.reject(failure))
        : target.execute(statement)
    const observed = { ...connection, execute: respond(connection) }
    const { database } = createObservedDatabase(undefined, {
      driver: { ...driver, execute: respond(driver), acquire: async () => observed },
      ...options,
    })
    let returned: Promise<unknown> | undefined

    await run(
      database,
      () => {
        returned = markHandled(database.execute({ text: "SELECT 1", parameters: [] }))
      },
      observed,
    )

    // The events handle the promise of the driver, so a rejection that the code does not handle is unhandled only on a promise of its own.
    expect(returned).not.toBe(rejected)
    expect(await getRejection(returned!)).toBe(failure)
  })

  /** Runs a statement on the pool, a failed one in a nested transaction, and a transaction that commits, and checks that the handler changed none of them. */
  async function expectUnchanged(database: Database, statements: readonly { text: string }[]) {
    expect(await database.query`SELECT 1`).toBe(0)
    const result = await database.transaction(async () => {
      const error = await getRejection(
        database.transaction(async () => {
          await database.query`SELECT 2`
        }),
      )
      expect(error).toBe(failure)
      return "committed"
    })
    expect(result).toBe("committed")
    expect(statements.at(-1)).toMatchObject({ text: "COMMIT" })
    await settleCallbacks()
  }

  it.each([
    {
      name: "throws",
      onStatement() {
        throw new Error("handler")
      },
    },
    {
      name: "rejects",
      onStatement: () => Promise.reject(new Error("handler")),
    },
  ])(
    "changes no statement and no transaction when it $name, and its error goes to console.error",
    async ({ onStatement }) => {
      const { database, statements } = createObservedDatabase(
        { respond: failOn("SELECT 2", failure) },
        { onStatement },
      )

      await expectUnchanged(database, statements)

      expect(logged).toEqual(
        statements.map(() => ["kern-db: onStatement failed", new Error("handler")]),
      )
    },
  )

  it("changes no statement and no transaction when console.error throws too", async () => {
    console.error = () => {
      throw new Error("console")
    }
    const { database, statements } = createObservedDatabase(
      { respond: failOn("SELECT 2", failure) },
      {
        onStatement() {
          throw new Error("handler")
        },
      },
    )

    await expectUnchanged(database, statements)
  })
})

it("leaves the driver of a database without a handler as it is", async () => {
  const { driver } = createRecordingDriver()
  const result = Promise.resolve({ command: "SELECT", count: 0, columns: [], rows: [] })
  const database = createDatabase({ driver: { ...driver, execute: () => result } })

  expect(database.execute({ text: "SELECT 1", parameters: [] })).toBe(result)
})
