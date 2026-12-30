# Testing an HTTP Server

To test an HTTP server together with the database, run its request handlers in the [test transaction](./testing) of the test that sends the requests.
Then the server and the test see the changes of each other, and all of them roll back with the test.

How to do it depends on where the server runs:

- [In the process of the tests](#in-process-server), such as when tests call its API with `fetch`.
- [In another process](#server-in-another-process), such as in browser tests.

## In-process server

Send the requests with a function that passes the async context of the test to the server, by an ID in a header:

```ts
// test/request.ts
import { AsyncLocalStorage } from "node:async_hooks"

/** Async contexts of the code that waits for responses, by the IDs in the headers of its requests. */
export const contexts = new Map<string, <T>(callback: () => T) => T>()

export async function sendRequest(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const id = crypto.randomUUID()
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  )
  headers.set("x-test-context", id)
  contexts.set(id, AsyncLocalStorage.snapshot())
  try {
    return await fetch(input, { ...init, headers })
  } finally {
    contexts.delete(id)
  }
}
```

In the server for the tests, run the application in that context, and refuse a request without one:

::: code-group

```ts [Node.js]
// test/server.ts
import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { after } from "node:test"

import { app } from "#app"
import { contexts } from "./request"

const server = createServer((request, response) => {
  const runInContext = contexts.get(String(request.headers["x-test-context"]))
  if (!runInContext) {
    response.writeHead(409).end("The request was not sent by a running test")
    return
  }
  // The listener that the application passes to `createServer` in production, which also answers failures.
  runInContext(() => app(request, response))
})
await once(server.listen(0, "127.0.0.1"), "listening")
after(() => {
  server.close()
})

export const serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
```

```ts [Bun]
// test/server.ts
import { app } from "#app"
import { contexts } from "./request"

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const runInContext = contexts.get(request.headers.get("x-test-context") ?? "")
    if (!runInContext) {
      return new Response("The request was not sent by a running test", { status: 409 })
    }
    return runInContext(() => app.fetch(request))
  },
})

export const serverUrl = server.url
```

:::

Then send the requests with `sendRequest`, also in [fixtures](./testing#fixtures) and [tests that commit](./tests-that-commit):

```ts
import assert from "node:assert/strict"

import { test } from "./helpers"
import { sendRequest } from "./request"
import { serverUrl } from "./server"

test("lists the forms", async () => {
  await createForm({ name: "Survey" })
  const response = await sendRequest(new URL("/forms", serverUrl))
  assert.deepEqual(await response.json(), [{ name: "Survey" }])
})
```

- To use a client of another library, such as an SDK, pass `sendRequest` as its `fetch`.
- Send requests outside the transactions of the test: a request sent inside `database.transaction` runs in that transaction, unlike in production.

::: details Requests that a test does not await
Such a request never changes the data of another test.
Its handler may still start after its test ends, but its statements fail.
:::

::: details Event listeners of a request on Node.js
A listener, such as for `end`, may run outside the context of the test, so its statements reject.
Wrap the listener in `AsyncLocalStorage.bind` where you add it, or read the body with `for await` instead.
:::

## Server in another process

Let the server open a test transaction when a test starts, run the requests of the test in it, and roll it back when the test ends.

Start the server with a database created with `test: true`, and add routes and a middleware for the tests, such as with Hono:

```ts
import { Hono } from "hono"
import type { OpenedTestTransaction } from "kern-db/testing"
import { openTestFixture, openTestTransaction } from "kern-db/testing"

await openTestFixture(database, async () => {
  await migrate(database, migrations)
  await createSharedData()
})

const tests = new Map<string, OpenedTestTransaction>()
const app = new Hono()

app.post("/test/begin", async c => {
  const id = crypto.randomUUID()
  tests.set(id, await openTestTransaction(database))
  return c.json({ id })
})

app.post("/test/end/:id", async c => {
  const id = c.req.param("id")
  const transaction = tests.get(id)
  tests.delete(id)
  await transaction?.close()
  return c.body(null, 204)
})

// Registered after the routes above, so that they run outside of test transactions.
app.use(async (c, next) => {
  const id = c.req.header("x-test-id")
  if (id === undefined) {
    return next()
  }
  const transaction = tests.get(id)
  if (!transaction?.isOpen) {
    tests.delete(id)
    return c.text("The test is not running", 409)
  }
  return transaction.run(next)
})
```

In the tests, open the test transaction before each test, send its ID with every request, and close it after the test, such as with an automatic fixture of Playwright:

```ts
import { test as base } from "@playwright/test"

export const test = base.extend<{ testId: string }>({
  testId: [
    async ({ context, request }, use) => {
      const response = await request.post("/test/begin")
      const { id } = await response.json()
      await context.setExtraHTTPHeaders({ "x-test-id": id })
      await use(id)
      // The browser sends no more requests once its context closes.
      await context.close()
      await request.post(`/test/end/${id}`)
    },
    { auto: true },
  ],
})
```

Send the ID also with the requests that the test sends itself:

```ts
test("lists the forms", async ({ page, request, testId }) => {
  await request.post("/forms", { data: { name: "Survey" }, headers: { "x-test-id": testId } })
  await page.goto("/forms")
  // ...
})
```

- Send all requests of a test to the same server process, which keeps its open test transaction in memory.
- Run one test at a time while a fixture is open: a test that starts rolls back the one still open.
  To run tests in parallel workers, open no fixture, apply the migrations to the database beforehand, and create the data of each test in the test.
- When the pages send requests to the server from another origin, allow the header in its CORS settings.

::: details Late requests
A request that comes after its test has ended never runs in the transaction of another test: the server answers it with 409, and the statements of a handler that still runs fail.
:::

::: details A request that waits for another one
The requests of a test share one connection.
A transaction that waits for another request of the same test, such as for a call of the server to itself, waits until the test ends.
:::
