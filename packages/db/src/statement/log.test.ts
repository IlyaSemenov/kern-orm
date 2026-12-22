import { afterEach, beforeEach, describe, expect, it } from "bun:test"

import { getRejection } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"

import type { DatabaseOptions } from "../database"
import { createDatabase } from "../database"
import { QueryError } from "../driver-error"
import { failOn } from "../transaction/testing"

import type { StatementEvent } from "./events"
import { formatStatement, hasColors } from "./log"

const failure = new QueryError("rejected", { code: "42601" })

describe("formatStatement", () => {
  const completed: StatementEvent = {
    kind: "query",
    text: "SELECT $1, $2",
    parameters: ["Survey", null],
    duration: 1.234,
    command: "SELECT",
    count: 1,
  }

  it("writes the duration, the text, and the parameters", () => {
    expect(formatStatement(completed, false)).toBe("(1.2ms) SELECT $1, $2 ['Survey', null]")
  })

  it("leaves out the parameters of a statement without them", () => {
    expect(formatStatement({ ...completed, text: "SELECT 1", parameters: [] }, false)).toBe(
      "(1.2ms) SELECT 1",
    )
  })

  it("writes the error of a failed statement", () => {
    const { kind, text, parameters, duration } = completed

    expect(formatStatement({ kind, text, parameters, duration, error: failure }, false)).toBe(
      "(1.2ms) SELECT $1, $2 ['Survey', null] Error: rejected",
    )
  })

  it("writes the values that the client serializes on one line, at any depth", () => {
    const parameters = [1, new Date(0), { a: { b: { c: { d: ["x\ny"] } } } }]

    expect(formatStatement({ ...completed, text: "SELECT", parameters }, false)).toBe(
      "(1.2ms) SELECT [1, 1970-01-01T00:00:00.000Z, { a: { b: { c: { d: [ 'x\\ny' ] } } } }]",
    )
  })

  it("dims the statements of transactions among the colors of the others", () => {
    expect(formatStatement(completed, true)).toBe(
      "\u001b[36m(1.2ms)\u001b[0m \u001b[1;34mSELECT $1, $2\u001b[0m \u001b[33m['Survey', null]\u001b[0m",
    )
    expect(
      formatStatement({ ...completed, kind: "transaction", text: "BEGIN", parameters: [] }, true),
    ).toBe("\u001b[36m(1.2ms)\u001b[0m \u001b[2mBEGIN\u001b[0m")
  })
})

describe("hasColors", () => {
  const original = process.env.NO_COLOR

  afterEach(() => {
    if (original === undefined) {
      delete process.env.NO_COLOR
    } else {
      process.env.NO_COLOR = original
    }
  })

  it("is true for a terminal unless NO_COLOR is set to a value", () => {
    delete process.env.NO_COLOR
    expect(hasColors({ isTTY: true })).toBe(true)
    expect(hasColors({})).toBe(false)

    process.env.NO_COLOR = ""
    expect(hasColors({ isTTY: true })).toBe(true)

    process.env.NO_COLOR = "1"
    expect(hasColors({ isTTY: true })).toBe(false)
  })
})

describe("log of a database", () => {
  const { log: originalLog, error: originalError } = console
  let logged: string[]
  let failed: string[]

  /** Drops the colors, which a terminal that runs the tests gets, and the duration. */
  const clean = (line: string) => line.replaceAll(/\u001b\[[\d;]*m/g, "").replace(/^\(.+?ms\) /, "")

  beforeEach(() => {
    logged = []
    failed = []
    console.log = (line: string) => void logged.push(clean(line))
    console.error = (line: string) => void failed.push(clean(line))
  })

  afterEach(() => {
    console.log = originalLog
    console.error = originalError
  })

  function createLoggedDatabase(options?: Partial<DatabaseOptions>) {
    const { driver } = createRecordingDriver({ respond: failOn("SELECT 2", failure) })
    return createDatabase({ driver, log: true, ...options })
  }

  it("writes each statement to console.log, and a failed one to console.error", async () => {
    const database = createLoggedDatabase()

    await getRejection(
      database.transaction(async () => {
        await database.query`SELECT ${"Survey"}`
        await database.query`SELECT 2`
      }),
    )

    expect(logged).toEqual(["BEGIN", "SELECT $1 ['Survey']", "ROLLBACK"])
    expect(failed).toEqual(["SELECT 2 Error: rejected"])
  })

  it.each([undefined, false])("writes nothing with log: %s", async log => {
    await createLoggedDatabase({ log }).query`SELECT 1`

    expect(logged).toEqual([])
  })

  it("writes the statements beside onStatement, also when the console throws", async () => {
    const events: string[] = []
    const database = createLoggedDatabase({ onStatement: ({ text }) => void events.push(text) })

    await database.query`SELECT 1`
    console.log = () => {
      throw new Error("console")
    }
    await database.query`SELECT 3`

    expect(logged).toEqual(["SELECT 1"])
    expect(events).toEqual(["SELECT 1", "SELECT 3"])
    expect(failed).toEqual([])
  })
})
