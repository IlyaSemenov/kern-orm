import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { Driver } from "kern-db"
import { createDatabase } from "kern-db"
import { bindSchema, defineSchema } from "kern-orm"
import postgres from "postgres"

import {
  checkTargetArguments,
  getTargetDatabase,
  isMigrationTarget,
  isMigrationTargetDb,
} from "./target"

/** Driver that rejects every statement, which the tests below never run. */
const driver: Driver = {
  execute: () => Promise.reject(new Error("No statement runs")),
  executeScript: () => Promise.reject(new Error("No statement runs")),
  acquire: () => Promise.reject(new Error("No statement runs")),
  close: async () => {},
  listen() {
    throw new Error("No statement runs")
  },
}
const database = createDatabase({ driver })

describe("isMigrationTarget", () => {
  it("recognizes a Db, a Database, and a Driver", () => {
    expect(isMigrationTarget(bindSchema(defineSchema({}), database))).toBe(true)
    expect(isMigrationTarget(database)).toBe(true)
    expect(isMigrationTarget(driver)).toBe(true)
  })

  it("recognizes a Db without reading its schema, whose function may need a context", () => {
    const db = bindSchema(defineSchema({}), database, {
      schemaName: () => {
        throw new Error("No tenant in the context")
      },
    })

    expect(isMigrationTarget(db)).toBe(true)
  })

  it("recognizes a Db bound to a function that returns its database", () => {
    expect(isMigrationTarget(bindSchema(defineSchema({}), () => database))).toBe(true)
  })

  it("rejects another value, such as a client of PostgreSQL or an object with a database that is not one", () => {
    // postgres.js connects only at the first query.
    const sql = postgres("postgres://localhost/none")

    expect(isMigrationTarget(sql)).toBe(false)
    expect(isMigrationTarget({ $database: driver, $schemaName: undefined })).toBe(false)
    expect(isMigrationTarget({ $database: database })).toBe(false)
    expect(isMigrationTarget(null)).toBe(false)
    expect(isMigrationTarget(undefined)).toBe(false)
  })
})

describe("isMigrationTargetDb", () => {
  it("recognizes a Db", () => {
    expect(isMigrationTargetDb(bindSchema(defineSchema({}), database))).toBe(true)
  })

  it("returns false for a Database or a Driver, even with the members of a Db", () => {
    const members = { $database: database, $schemaName: "app" }

    expect(isMigrationTargetDb(database)).toBe(false)
    expect(isMigrationTargetDb(driver)).toBe(false)
    expect(isMigrationTargetDb(Object.assign(createDatabase({ driver }), members))).toBe(false)
    expect(isMigrationTargetDb({ ...driver, ...members })).toBe(false)
  })
})

describe("getTargetDatabase", () => {
  it("returns the database of a Db, a Database itself, and a new database over a Driver on each call", () => {
    const fromDriver = getTargetDatabase(driver)

    expect(getTargetDatabase(bindSchema(defineSchema({}), database))).toBe(database)
    expect(getTargetDatabase(database)).toBe(database)
    expect(fromDriver).not.toBe(database)
    expect(getTargetDatabase(driver)).not.toBe(fromDriver)
    expect(typeof fromDriver.transaction).toBe("function")
  })

  it("runs the statements of the database over a Driver on that driver", async () => {
    const { driver: recordingDriver, statements } = createRecordingDriver()

    await getTargetDatabase(recordingDriver).execute({ text: "SELECT 1", parameters: [] })

    expect(statements).toEqual([{ connection: "pool", text: "SELECT 1", parameters: [] }])
  })

  it("runs the statements of a Driver that has the members of a Db on that driver rather than on its $database", async () => {
    const { driver: recordingDriver, statements } = createRecordingDriver()
    const target = Object.assign(recordingDriver, { $database: database, $schemaName: "app" })

    await getTargetDatabase(target).execute({ text: "SELECT 1", parameters: [] })

    expect(statements).toEqual([{ connection: "pool", text: "SELECT 1", parameters: [] }])
  })

  it("returns the database that the function of a Db bound to one returns", () => {
    expect(getTargetDatabase(bindSchema(defineSchema({}), () => database))).toBe(database)
  })

  it("throws TypeError for a value that is not a target", () => {
    expect(getThrownError(() => getTargetDatabase({} as never))).toEqual(
      new TypeError(
        "The target of migrations must be a Db of kern-orm, or a Database or a driver of kern-db",
      ),
    )
  })
})

describe("checkTargetArguments", () => {
  it("accepts a target with options without schemaName or with a schema name", () => {
    expect(() => checkTargetArguments(database, {})).not.toThrow()
    expect(() => checkTargetArguments(database, { schemaName: undefined })).not.toThrow()
    expect(() => checkTargetArguments(database, { schemaName: "tenant_acme" })).not.toThrow()
  })

  it("throws TypeError for a value that is not a target before checking the options", () => {
    expect(getThrownError(() => checkTargetArguments({}, { schemaName: "" }))).toEqual(
      new TypeError(
        "The target of migrations must be a Db of kern-orm, or a Database or a driver of kern-db",
      ),
    )
  })

  it.each([5, null, ""])("throws TypeError for schemaName %p", schemaName => {
    expect(
      getThrownError(() => checkTargetArguments(database, { schemaName: schemaName as never })),
    ).toEqual(new TypeError("schemaName must be a string that is not empty"))
  })
})
