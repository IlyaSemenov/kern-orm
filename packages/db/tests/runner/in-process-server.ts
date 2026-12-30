// Tests run by test-runner.test.ts under `bun test`: requests to a server of Bun in the same process, which starts outside of the tests.

import { afterAll, beforeAll, describe, onTestFinished, test as bunTest } from "bun:test"

import { createTestHelpers } from "kern-db/testing"

import { connect, createTable, database, defineServerTests, handleRequest } from "./server-tests"

const { testTransaction, useTestFixture, wrapTest, wrapTestWithCommits } = createTestHelpers(
  database,
  { before: beforeAll, after: afterAll, onTestFinished },
)

const server = Bun.serve({
  port: 0,
  fetch: request =>
    handleRequest({
      url: request.url,
      getHeader: name => request.headers.get(name),
      readBody: () => request.text(),
    }),
})

afterAll(async () => {
  await server.stop(true)
  await database.close()
})

defineServerTests(
  {
    describe,
    test: wrapTest(bunTest),
    plainTest: bunTest,
    testWithCommits: wrapTestWithCommits(bunTest, { connect, prepare: createTable }),
    testTransaction,
    useTestFixture,
  },
  () => server.url,
)
