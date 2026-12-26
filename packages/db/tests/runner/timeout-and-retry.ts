// Tests run by test-runner.test.ts under `bun test`: the first one times out while its code keeps querying, and the last one is retried.

import { afterAll, beforeAll, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"
import { createTestHelpers } from "kern-db/testing"

const { driver, statements } = createRecordingDriver()
const database = createDatabase({ driver, test: true })
const { testTransaction } = createTestHelpers(database, { before: beforeAll, after: afterAll })
const nextStarted = Promise.withResolvers<void>()
const lateFinished = Promise.withResolvers<void>()
const lateResults: string[] = []

test(
  "times out",
  () =>
    testTransaction(async () => {
      await database.execute({ text: "timed out", parameters: [] })
      await nextStarted.promise
      await database.execute({ text: "late while running", parameters: [] })
      // A timer keeps the async context of the test and fires after its transaction has ended.
      setTimeout(() => {
        database
          .execute({ text: "late after end", parameters: [] })
          .then(
            () => lateResults.push("ran"),
            (error: Error) => lateResults.push(error.message),
          )
          .finally(lateFinished.resolve)
      })
    }),
  50,
)

test("runs after the timed-out test", () =>
  testTransaction(async () => {
    nextStarted.resolve()
    await database.execute({ text: "next", parameters: [] })
    await lateFinished.promise
  }))

let attempt = 0

test(
  "is retried",
  () =>
    testTransaction(async () => {
      attempt += 1
      await database.execute({ text: `attempt ${attempt}`, parameters: [] })
      if (attempt === 1) {
        throw new Error("The first attempt fails")
      }
    }),
  { retry: 1 },
)

afterAll(() => {
  console.log(`RESULT ${JSON.stringify({ statements, lateResults })}`)
})
