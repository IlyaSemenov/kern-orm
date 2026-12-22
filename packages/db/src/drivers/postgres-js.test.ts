import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { ReservedSql, Sql, TransactionSql } from "postgres"
import postgres from "postgres"

import { createStatement } from "../driver"
import { ConnectionError, QueryError } from "../driver-error"

import type { PostgresJsDriverOptions } from "./postgres-js"
import { postgresJsConnection, postgresJsDriver } from "./postgres-js"

/**
 * Fake postgres.js client that records the parameters and options of its statements and the scripts of the simple protocol, and answers them with no rows.
 *
 * It rejects its statements and scripts with `failure`, and reserving a connection with `reserveFailure`, when given.
 */
function createFakeClient({
  failure,
  reserveFailure,
  options: driverOptions,
}: { failure?: unknown; reserveFailure?: unknown; options?: PostgresJsDriverOptions } = {}) {
  const sent: unknown[][] = []
  const options: unknown[] = []
  const scripts: string[] = []
  const answer = <T>(value: T) => (failure ? Promise.reject(failure) : Promise.resolve(value))
  const sql = {
    options: { transform: { column: {}, value: {}, row: {} } },
    typed: (value: unknown, type: number) => ({ value, type }),
    unsafe(text: string, parameters?: unknown[], queryOptions?: unknown) {
      return {
        raw: () => ({
          forEach() {
            sent.push(parameters!)
            options.push(queryOptions)
            return answer(Object.assign([], { command: "SELECT", columns: [] }))
          },
        }),
        simple: () => ({
          raw() {
            scripts.push(text)
            return answer([])
          },
        }),
      }
    },
    reserve: () =>
      reserveFailure ? Promise.reject(reserveFailure) : Promise.resolve({ release() {} }),
    end: () => Promise.resolve(),
  }
  return {
    driver: postgresJsDriver(sql as unknown as Sql, driverOptions),
    sql,
    sent,
    options,
    scripts,
  }
}

it("sends every parameter, including null, with the unknown type", async () => {
  const { driver, sent } = createFakeClient()

  await driver.execute(createStatement("SELECT $1, $2", ["1", null]))

  expect(sent).toEqual([
    [
      { value: "1", type: 705 },
      { value: null, type: 705 },
    ],
  ])
})

describe("native parameters", () => {
  const values = Symbol("values")
  const options: PostgresJsDriverOptions = {
    getNativeParameters: statement => (statement as { [values]?: unknown[] })[values],
  }

  it("sends the values that getNativeParameters returns as they are", async () => {
    const { driver, sent } = createFakeClient({ options })
    const date = new Date(0)

    await driver.execute({
      text: "SELECT $1, $2",
      parameters: [],
      [values]: [date, [1, 2]],
    } as never)

    expect(sent).toEqual([[date, [1, 2]]])
  })

  it("sends the text parameters of a statement for which getNativeParameters returns undefined", async () => {
    const { driver, sent } = createFakeClient({ options })

    await driver.execute(createStatement("SELECT $1", ["1"]))

    expect(sent).toEqual([[{ value: "1", type: 705 }]])
  })

  it("returns the values that it sends from getNativeParameters of the driver", () => {
    const { driver } = createFakeClient({ options })
    const statement = { text: "SELECT $1", parameters: [], [values]: [[1, 2]] }

    expect(driver.getNativeParameters?.(statement)).toEqual([[1, 2]])
    expect(driver.getNativeParameters?.(createStatement("SELECT $1", ["1"]))).toBeUndefined()
    expect(createFakeClient().driver.getNativeParameters).toBeUndefined()
  })

  it("wraps an exception of getNativeParameters in an unsent ConnectionError", async () => {
    const failure = new TypeError("no values")
    const { driver, sent } = createFakeClient({
      options: {
        getNativeParameters: () => {
          throw failure
        },
      },
    })

    const error = await driver.execute(createStatement("SELECT 1")).catch((error: unknown) => error)

    expect(error).toBeInstanceOf(ConnectionError)
    expect(error).toMatchObject({ unsent: true, cause: failure })
    expect(sent).toEqual([])
  })
})

it("sends a statement without parameters with the extended protocol", async () => {
  const { driver, options } = createFakeClient()

  await driver.execute(createStatement("SELECT 1"))

  expect(options).toEqual([{ simple: false }])
})

it("executes a script with the simple protocol, which takes several statements", async () => {
  const { driver, sent, scripts } = createFakeClient()

  await driver.executeScript("CREATE TABLE a (id integer); CREATE TABLE b (id integer)")

  expect(scripts).toEqual(["CREATE TABLE a (id integer); CREATE TABLE b (id integer)"])
  expect(sent).toEqual([])
})

describe("transforms of the client", () => {
  // The driver reads the transforms at creation, so the clients never connect.
  it.each([
    { name: "postgres.camel", transform: postgres.camel },
    {
      name: "a transform of column names",
      transform: { column: (name: string) => name.toUpperCase() },
    },
    { name: "a transform of rows", transform: { row: (row: unknown) => row } },
  ])("throws TypeError for a client with $name", async ({ transform }) => {
    const sql = postgres({ transform })
    try {
      expect(() => postgresJsDriver(sql)).toThrow(TypeError)
    } finally {
      await sql.end()
    }
  })

  it("accepts a client with a transform of values", async () => {
    const sql = postgres({ transform: { value: () => "transformed" } })
    try {
      expect(() => postgresJsDriver(sql)).not.toThrow()
    } finally {
      await sql.end()
    }
  })
})

describe("errors", () => {
  it("rejects a statement and a script that PostgreSQL rejected with QueryError of the code and constraint_name of the error", async () => {
    const failure = Object.assign(new Error("duplicate key"), {
      severity: "ERROR",
      severity_local: "ОШИБКА",
      code: "23505",
      constraint_name: "form_pkey",
    })
    const { driver } = createFakeClient({ failure })

    for (const operation of [
      driver.execute(createStatement("INSERT")),
      driver.executeScript("INSERT"),
    ]) {
      const error = await operation.catch((error: unknown) => error)
      expect(error).toBeInstanceOf(QueryError)
      expect(error).toMatchObject({ code: "23505", constraint: "form_pkey", cause: failure })
    }
  })

  it("classifies an error by its severity in English rather than the translated one", async () => {
    // A recovery conflict on a replica ends the session with a code that a statement also gets.
    const failure = Object.assign(new Error("canceling statement due to conflict with recovery"), {
      severity: "FATAL",
      severity_local: "ВАЖНО",
      code: "40001",
    })
    const { driver } = createFakeClient({ failure })

    await expect(driver.execute(createStatement("SELECT 1"))).rejects.toBeInstanceOf(
      ConnectionError,
    )
  })

  it("rejects a failure of the client with ConnectionError", async () => {
    const failure = Object.assign(new Error("write CONNECTION_CLOSED"), {
      code: "CONNECTION_CLOSED",
    })
    const { driver } = createFakeClient({ failure })

    const error = await driver.execute(createStatement("SELECT 1")).catch((error: unknown) => error)

    expect(error).toBeInstanceOf(ConnectionError)
    expect(error).toMatchObject({ cause: failure })
  })

  it("rejects a failure to reserve a connection with ConnectionError whatever its fields", async () => {
    const reserveFailure = Object.assign(new Error("relation does not exist"), {
      severity: "ERROR",
      code: "42P01",
    })
    const { driver } = createFakeClient({ reserveFailure })

    const error = await driver.acquire().catch((error: unknown) => error)

    expect(error).toBeInstanceOf(ConnectionError)
    expect(error).toMatchObject({ cause: reserveFailure })
  })

  it("rejects acquiring a connection, a statement, and a script with ConnectionError after closing starts", async () => {
    const { driver } = createFakeClient()

    const closing = driver.close()

    const errors = await Promise.all(
      [
        driver.acquire(),
        driver.execute(createStatement("SELECT 1")),
        driver.executeScript("SELECT 1"),
      ].map(operation => operation.catch((error: unknown) => error)),
    )
    for (const error of errors) {
      expect(error).toBeInstanceOf(ConnectionError)
    }
    expect(errors.map(error => (error as Error).message)).toEqual([
      "Cannot acquire a connection: the driver is closed",
      "Cannot execute a statement: the driver is closed",
      "Cannot execute a script: the driver is closed",
    ])
    await closing
  })
})

describe("postgresJsConnection", () => {
  /** Turns the fake client into the client of a transaction, which postgres.js gives `savepoint`. */
  const toTransactionClient = (sql: object) =>
    ({ ...sql, savepoint() {} }) as unknown as TransactionSql

  it("runs statements and scripts on the client of the transaction as the driver does", async () => {
    const { sql, sent, options, scripts } = createFakeClient()
    const connection = postgresJsConnection(toTransactionClient(sql))

    await connection.execute(createStatement("SELECT $1", [null]))
    await connection.executeScript("CREATE TABLE a (id integer); CREATE TABLE b (id integer)")

    expect(sent).toEqual([[{ value: null, type: 705 }]])
    expect(options).toEqual([{ simple: false }])
    expect(scripts).toEqual(["CREATE TABLE a (id integer); CREATE TABLE b (id integer)"])
  })

  it("rejects a statement that PostgreSQL rejected with QueryError", async () => {
    const failure = Object.assign(new Error("duplicate key"), { severity: "ERROR", code: "23505" })
    const { sql } = createFakeClient({ failure })

    const error = await postgresJsConnection(toTransactionClient(sql))
      .execute(createStatement("INSERT"))
      .catch((error: unknown) => error)

    expect(error).toBeInstanceOf(QueryError)
    expect(error).toMatchObject({ code: "23505", cause: failure })
  })

  it("takes a reserved connection", async () => {
    const { sql, sent } = createFakeClient()
    const reserved = { ...sql, release() {} } as unknown as ReservedSql

    await postgresJsConnection(reserved).execute(createStatement("SELECT 1"))

    expect(sent).toEqual([[]])
  })

  it("throws TypeError for the client of a pool, whose statements would run outside the transaction", async () => {
    const sql = postgres()
    try {
      // @ts-expect-error The client of a pool is neither the client of a transaction nor a reserved connection.
      const error = getThrownError(() => postgresJsConnection(sql))

      expect(error).toEqual(
        new TypeError(
          "postgresJsConnection() takes the postgres.js client of a transaction, which sql.begin or sql.savepoint passes to its callback, or a reserved connection on which a transaction has already started: the statements of another client, such as the client of the pool, would run outside the transaction",
        ),
      )
    } finally {
      await sql.end()
    }
  })
})
