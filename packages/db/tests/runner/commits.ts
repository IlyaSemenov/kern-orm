// Tests run by test-runner.test.ts under `bun test`, declared with `test` of `bun:test` wrapped by `wrapTestWithCommits`: the first one times out while its transaction never ends.

import { afterAll, beforeAll, onTestFinished, test as bunTest } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, createStatement } from "kern-db"
import { createTestHelpers } from "kern-db/testing"

const { driver, statements } = createRecordingDriver()
const copies: (typeof statements)[] = []
const lateResults: string[] = []
const database = createDatabase({ driver, test: true })
const { wrapTestWithCommits } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
  onTestFinished,
})
const test = wrapTestWithCommits(bunTest, {
  connect(name) {
    const copy = createRecordingDriver({
      respond: ({ text }) => (text === "SELECT current_database()::text" ? { rows: [[name]] } : {}),
    })
    copies.push(copy.statements)
    return copy.driver
  },
  prepare: () => run("migrate"),
})
const lateFinished = Promise.withResolvers<void>()

/** Executes a statement named `text`. */
async function run(text: string): Promise<void> {
  await database.execute(createStatement(text))
}

test("times out", async () => {
  await database.transaction(async () => {
    await run("timed out")
    await Bun.sleep(100)
  })
  await run("late").catch((error: Error) => lateResults.push(error.message))
  lateFinished.resolve()
}, 50)

test("runs after the timed-out test", async () => {
  await run("next")
  await lateFinished.promise
})

test.each([["row 1"], ["row 2"]])("runs %s", text => run(text))

test.skip("is skipped", () => run("skipped"))

afterAll(() => {
  const texts = copies.map(copy =>
    copy.map(({ text }) => text).filter(text => !text.includes("current_database")),
  )
  console.log(`RESULT ${JSON.stringify({ statements, copies: texts, lateResults })}`)
})
