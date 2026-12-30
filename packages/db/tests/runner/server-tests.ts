// Tests of the recipe of an in-process server from the testing guides, in PostgreSQL at DATABASE_URL, which the scenarios of bun:test and node:test run with a server of their runtime.

import assert from "node:assert/strict"
import { AsyncLocalStorage } from "node:async_hooks"

import { createDatabase } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import type { TestHelpers } from "kern-db/testing"
import * as t from "kern-db/types"
import postgres from "postgres"

const { DATABASE_URL } = process.env

/** Database of the tests and of the tested code. */
export const database = createDatabase({
  driver: postgresJsDriver(postgres(DATABASE_URL!)),
  test: true,
})

/** Async contexts of the code that sent the running requests, by the IDs in their headers. */
const contexts = new Map<string, <T>(callback: () => T) => T>()

/** What the server waits for before it handles a request, such as an asynchronous step of a middleware. */
let arrival: Promise<void> | undefined

/** What the handler of `/slow` waits for before its query. */
const slowResumed = Promise.withResolvers<void>()
const slowStarted = Promise.withResolvers<void>()

/** Request as the servers of both runtimes give it. */
interface ReceivedRequest {
  url: string
  getHeader(name: string): string | null
  /** Reads the body, called in the context of the handler. */
  readBody(): Promise<string>
}

/** Handles a request in the context of the code that sent it, by the ID in its header. */
export async function handleRequest(request: ReceivedRequest): Promise<Response> {
  await arrival
  const runInContext = contexts.get(request.getHeader("x-test-context") ?? "")
  if (!runInContext) {
    return new Response("The request was not sent by a running test", { status: 409 })
  }
  return runInContext(() => handleRoute(request))
}

/** Tested code, which answers a failure with its message. */
async function handleRoute(request: ReceivedRequest): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url, "http://localhost")
  const name = searchParams.get("name")
  try {
    switch (pathname) {
      case "/list":
        return Response.json(await listNames())
      case "/insert":
        await insertName(name ?? (await request.readBody()))
        return Response.json(database.isInTransaction())
      case "/import":
        await database.transaction(async () => {
          await insertName(`${name} 1`)
          await insertName(`${name} 2`)
          if (searchParams.has("fail")) {
            throw new Error("The import fails")
          }
        })
        return Response.json(await listNames())
      case "/slow":
        slowStarted.resolve()
        await slowResumed.promise
        await insertName("slow")
        return Response.json("ran")
      case "/authorization":
        return Response.json(request.getHeader("authorization"))
      case "/setting":
        return Response.json(await readSetting())
      default:
        return new Response("Not found", { status: 404 })
    }
  } catch (error) {
    return new Response((error as Error).message, { status: 500 })
  }
}

const insertName = (name: string) => database.query`INSERT INTO server_form (name) VALUES (${name})`

const listNames = async () =>
  (await database.query`SELECT string_agg(name, ', ' ORDER BY name) FROM server_form`.get(
    t.text.nullable(),
  )) ?? ""

const readSetting = async () =>
  await database.query`SELECT current_setting('kern.test', true)`.get(t.text.nullable())

/** Sends a request whose handler runs in the async context of the caller, as in the testing guides. */
async function sendRequest(input: string | URL | Request, init?: RequestInit): Promise<Response> {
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

/** Functions of a test runner and of the test helpers with which `defineServerTests` declares its tests. */
interface ServerTestRunner extends Pick<TestHelpers, "testTransaction" | "useTestFixture"> {
  describe(name: string, body: () => void): unknown
  /** Declares a test in a test transaction, with a timeout in milliseconds if given. */
  test(name: string, body: () => Promise<void>, timeout?: number): unknown
  /** Declares a test without a test transaction. */
  plainTest(name: string, body: () => Promise<void>): unknown
  /** Declares a test that commits. */
  testWithCommits(name: string, body: () => Promise<void>): unknown
}

/** Creates the table of the tests. */
export const createTable = () => database.script("CREATE TABLE server_form (name text NOT NULL)")

/** Declares the tests of requests to a server at `getUrl()` that passes them to `handleRequest`. */
export function defineServerTests(
  { describe, test, plainTest, testWithCommits, testTransaction, useTestFixture }: ServerTestRunner,
  getUrl: () => string | URL,
): void {
  const send = (path: string, init?: RequestInit) => sendRequest(new URL(path, getUrl()), init)

  /** Sends a request that succeeds, and returns its result. */
  async function request(path: string, init?: RequestInit): Promise<unknown> {
    const response = await send(path, init)
    const text = await response.text()
    assert.equal(response.status, 200, text)
    return JSON.parse(text)
  }

  const finished = "Cannot execute a query: its transaction is already finished"

  describe("in a fixture", () => {
    useTestFixture(async () => {
      await createTable()
      await request("/insert?name=seed")
    })

    test("shares uncommitted changes with a handler in both directions", async () => {
      await insertName("test")
      assert.equal(await request("/list"), "seed, test")
      // The handler is outside a transaction, as in production.
      assert.equal(await request("/insert?name=handler"), false)
      assert.equal(await listNames(), "handler, seed, test")
    })

    test("rolls back the changes of the handlers of the previous test", async () => {
      assert.equal(await request("/list"), "seed")
    })

    test("runs a transaction of a handler", async () => {
      assert.equal(await request("/import?name=form"), "form 1, form 2, seed")
      const response = await send("/import?name=other&fail")
      assert.equal(await response.text(), "The import fails")
      assert.equal(await listNames(), "form 1, form 2, seed")
    })

    test("runs a query of a handler that has read the body of its request", async () => {
      await request("/insert", { method: "POST", body: "body" })
      assert.equal(await listNames(), "body, seed")
    })

    test("runs a request sent inside a transaction in that transaction", async () => {
      await assert.rejects(
        database.transaction(async () => {
          assert.equal(await request("/insert?name=handler"), true)
          throw new Error("The transaction fails")
        }),
        new Error("The transaction fails"),
      )
      assert.equal(await listNames(), "seed")
    })

    test("refuses a request without the ID of a context", async () => {
      const response = await fetch(new URL("/list", getUrl()))
      assert.equal(response.status, 409)
    })

    test("keeps the headers of a request", async () => {
      const init = { headers: { authorization: "token" } }
      assert.equal(await request("/authorization", init), "token")
      const url = new URL("/authorization", getUrl()).href
      assert.equal(await (await sendRequest(new Request(url, init))).json(), "token")
    })

    const held = Promise.withResolvers<void>()
    let unawaited: Promise<Response>

    test("passes without awaiting a request that the server holds", async () => {
      arrival = held.promise
      unawaited = send("/insert?name=unawaited")
    })

    test("keeps the request of the previous test out of its own transaction", async () => {
      arrival = undefined
      held.resolve()
      assert.equal(await (await unawaited).text(), finished)
      assert.equal(await request("/list"), "seed")
    })

    const nextStarted = Promise.withResolvers<void>()
    const late = Promise.withResolvers<string[]>()

    test("times out", async () => {
      const sending = (async () => {
        const slow = send("/slow")
        // A request that fails before its handler starts must not leave the tests waiting.
        await Promise.race([slowStarted.promise, slow])
        await nextStarted.promise
        slowResumed.resolve()
        const responses = [await slow, await send("/insert?name=late")]
        return Promise.all(responses.map(response => response.text()))
      })()
      // The next test reports a failure of the requests, which comes after this one has ended.
      late.resolve(sending)
      late.promise.catch(() => {})
      await sending
    }, 200)

    test("keeps the requests of the timed-out test out of its own transaction", async () => {
      nextStarted.resolve()
      assert.deepEqual(await late.promise, [finished, finished])
      assert.equal(await request("/list"), "seed")
    })
  })

  describe("without a fixture", () => {
    plainTest("runs the requests of concurrent test transactions each in its own", async () => {
      const values = Array.from({ length: 8 }, (_, index) => `test ${index + 1}`)
      const set = Promise.withResolvers<void>()
      // A transaction may fail before another one waits for the others; the test reports the failure.
      set.promise.catch(() => {})
      let waiting = values.length
      const running = values.map(value =>
        testTransaction(async () => {
          await database.query`SELECT set_config('kern.test', ${value}, true)`
          // Every transaction is open before the first request.
          if (--waiting === 0) {
            set.resolve()
          }
          await set.promise
          return await request("/setting")
        }),
      )
      for (const transaction of running) {
        // A transaction that fails must not leave the others waiting for it.
        transaction.catch(set.reject)
      }
      await Promise.allSettled(running)
      assert.deepEqual(await Promise.all(running), values)
    })

    testWithCommits(
      "runs a request of a test that commits in the database of the test",
      async () => {
        assert.equal(await request("/import?name=form"), "form 1, form 2")
        assert.equal(await listNames(), "form 1, form 2")
      },
    )
  })
}

/** Connects to the database `name` of a test that commits. */
export const connect = (name: string) =>
  postgresJsDriver(postgres(DATABASE_URL!, { database: name }))
