// Requests of node:test to a server of node:http in the same process, which starts outside of the tests.

import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { text } from "node:stream/consumers"
import { after, before, describe, test as nodeTest } from "node:test"

import { createTestHelpers } from "kern-db/testing"

import { connect, createTable, database, defineServerTests, handleRequest } from "../server-tests"

const { testTransaction, useTestFixture, wrapTest, wrapTestWithCommits } = createTestHelpers(
  database,
  { before, after },
)

const server = createServer(async (request, response) => {
  const { status, headers, body } = await readResponse(
    await handleRequest({
      url: request.url!,
      getHeader: name => (request.headers[name] as string | undefined) ?? null,
      readBody: () => text(request),
    }),
  )
  response.writeHead(status, headers).end(body)
})
await once(server.listen(0, "127.0.0.1"), "listening")

/** Reads a response of the handler for `node:http`. */
async function readResponse(response: Response) {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  }
}

after(async () => {
  server.close()
  await database.close()
})

const test = wrapTest(nodeTest)

defineServerTests(
  {
    describe,
    test: (name, body, timeout) => test(name, { timeout }, body),
    plainTest: nodeTest,
    testWithCommits: wrapTestWithCommits(nodeTest, { connect, prepare: createTable }),
    testTransaction,
    useTestFixture,
  },
  () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
)
