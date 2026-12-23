// A test file whose own fixture has a seed that never settles; node:test closes the fixture of --import before it.

import { test } from "node:test"

import { run } from "../../recorded-database"

import { testTransaction, useTestFixture } from "./helpers"

useTestFixture(async () => {
  await run("stuck data")
  await new Promise<never>(() => {})
})

test("never runs", () => testTransaction(() => run("stuck test")))
