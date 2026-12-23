// Database in PostgreSQL at DATABASE_URL for the scenarios of node:test and Vitest with a test that times out, whose driver records every completed statement and release in the log of the scenario.

import type { DriverResult, SqlStatement } from "kern-db"
import { createDatabase, createStatement } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import postgres from "postgres"

import { record } from "./record"

const driver = postgresJsDriver(postgres(process.env.DATABASE_URL!))
let acquired = 0

/** Executes a statement through `execute` and records it with its connection, `pool` or the number of an acquired connection, once it completes. */
async function executeRecorded(
  connection: "pool" | number,
  execute: (statement: SqlStatement) => Promise<DriverResult>,
  statement: SqlStatement,
): Promise<DriverResult> {
  try {
    const result = await execute(statement)
    record(`${connection}: ${statement.text}`)
    return result
  } catch (error) {
    record(`${connection}: ${statement.text} failed: ${(error as Error).message}`)
    throw error
  }
}

export const database = createDatabase({
  driver: {
    ...driver,
    execute: statement => executeRecorded("pool", driver.execute, statement),
    async acquire() {
      const connection = await driver.acquire()
      const id = ++acquired
      return {
        ...connection,
        execute: statement => executeRecorded(id, connection.execute, statement),
        release() {
          record(`${id}: release`)
          return connection.release()
        },
      }
    },
  },
  test: true,
})

/** Executes a statement without parameters and returns its first value. */
async function run(text: string) {
  const { rows } = await database.execute(createStatement(text))
  return rows[0]?.[0]
}

/**
 * Registers a test that passes, a test that times out while its query runs, and a test that runs after it.
 *
 * `defineTest` registers a test that runs `body` in a test transaction with the abort signal of the test.
 */
export function defineTimeoutTests(
  defineTest: (name: string, body: () => Promise<void>, timeout?: number) => void,
): void {
  const lateFinished = Promise.withResolvers<void>()

  defineTest("passes", async () => {
    await run("SELECT 'passes'")
  })

  defineTest(
    "times out",
    async () => {
      await run("SELECT set_config('kern.test', 'timed out', true)")
      // The test times out while PostgreSQL sleeps.
      await run("SELECT pg_sleep(1)")
      await run("SELECT 'late'").catch((error: Error) => record(`late: ${error.message}`))
      lateFinished.resolve()
    },
    300,
  )

  defineTest("runs after the timed-out test", async () => {
    await lateFinished.promise
    // The setting is empty after the rollback, or absent on a connection where it was never set.
    const setting = await run("SELECT current_setting('kern.test', true)")
    if (setting) {
      throw new Error(`The setting of the timed-out test remains: ${setting}`)
    }
  })
}
