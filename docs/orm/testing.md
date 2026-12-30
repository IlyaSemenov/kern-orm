# Testing

Run most tests in test transactions, which always roll back, so that the tests leave the data in the database unchanged.
Test transactions need a database created with `test: true`:

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  test: process.env.NODE_ENV === "test",
})
```

Create the test helpers of the database once, in a module of your tests, with the hooks of your test runner, and wrap its `test` with `wrapTest`:

::: code-group

```ts [node:test]
// test/helpers.ts
import { after, before, test as runnerTest } from "node:test"

import { createTestHelpers } from "kern-orm/testing"

export const { testTransaction, useTestFixture, wrapTest } = createTestHelpers(database, {
  before,
  after,
})

export const test = wrapTest(runnerTest)
```

```ts [bun:test]
// test/helpers.ts
import { afterAll, beforeAll, onTestFinished, test as runnerTest } from "bun:test"

import { createTestHelpers } from "kern-orm/testing"

export const { testTransaction, useTestFixture, wrapTest } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
  onTestFinished,
})

export const test = wrapTest(runnerTest)
```

:::

Declare tests with this `test` instead of the one of the test runner, so that every test runs in its own test transaction.
It takes the same options as the original, such as a timeout, and has the same modifiers, such as `test.skip`, `test.only`, and `test.each`:

```ts
import assert from "node:assert/strict"

import { test } from "./helpers"

test("publishes a form", async () => {
  await publishForm(formId)
  const form = await db.form.find(formId).select("published")
  assert.deepEqual(form, { published: true })
})
```

Hooks such as `beforeEach` run outside of the test transaction, so create the data of each test in the test itself, and data shared by several tests in a [fixture](#fixtures).
For asynchronous tests, return a promise instead of using a `done` callback.

With Vitest, pass `{ before: beforeAll, after: afterAll }` to `createTestHelpers`, and instead of `wrapTest`, run every test in a test transaction with `aroundEach` in a setup file.
It runs the hooks of the test in the test transaction as well, so `beforeEach` can create data for each test:

```ts
// vitest.setup.ts, listed in setupFiles of the Vitest config
import { aroundEach } from "vitest"

aroundEach((runTest, { signal }) => testTransaction(runTest, { signal }))
```

Transactions of the tested code run as [nested transactions](./transactions#nested-transactions) of the test transaction.
If the tested code sets the isolation level of its transactions, see [Isolation levels](#isolation-levels).

A query of the tested code outside a transaction runs in a nested transaction of its own, so that a failed query, such as one that violates a unique constraint, undoes only itself, as in production.

Queries and transactions that a test runs at once take turns on the connection of its test transaction: a query waits while a transaction of the tested code runs, and a test that passes rolls back after the queries and transactions that it started without awaiting them.
A transaction that waits for a query started outside of it in the same test never ends on its own: it rolls back when the test times out, as [Tests that time out](#tests-that-time-out) describes, or, while a fixture is open, when the next test starts.

A test transaction does not count as a transaction for [`$isInTransaction()` and `$ensureTransaction`](./transactions#joining-the-current-transaction), so that the tested code behaves as in production.
To test how the code behaves inside a transaction, wrap the call in `$transaction` in the test.

Callbacks of [`$afterCommit`](./transactions#running-code-after-the-commit) run when the outermost transaction of the tested code ends, as in production, although nothing commits, and their queries roll back with the test.
Await that transaction in the test: a test does not wait for the callbacks of a transaction that it started without awaiting it.

Such a database rejects queries and transactions outside test transactions, the seeds of [fixtures](#fixtures), and [tests that commit](#tests-that-commit).
Queries of a test that keep running after it times out never run in the transaction of another test.

Rolling back does not reset PostgreSQL sequences, so the IDs a test generates may differ between runs: compare them with the records the test creates, not with literal values.

## Fixtures

To prepare the database once for several tests, such as with migrations or shared data, run the preparation in a test fixture.
The fixture keeps its changes for the tests that run while it is open, returns the result of its callback as its `data`, and rolls back its changes after the tests.

A fixture that opens while another one is open nests in it, and tests run in the innermost one.

Open a fixture for the tests of a test file or of a `describe` block with `useTestFixture`:

```ts
import { describe } from "node:test"

import { test } from "./helpers"

describe("forms of an author", () => {
  const fixture = useTestFixture(async () => ({ author: await createAuthor() }))

  test("lists the forms of an author", async () => {
    await createForm({ authorId: fixture.data.author.id })
    // ...
  })
})
```

Put a fixture for all tests, such as one that applies [migrations](../migrations/applying), into a setup module:

```ts
// test/setup.ts
import { migrate } from "kern-migrations"

useTestFixture(() => migrate(db, migrations))
```

Run the statements of the preparation through the database, such as the SQL of migrations with [`db.$script`](./queries/sql-statements#scripts), so that the fixture rolls them back: a tool that connects to PostgreSQL on its own commits its changes.

Each test runner loads the setup module in its own way:

- `node:test` loads it with `NODE_ENV=test node --import ./test/setup.ts --test "test/**/*.test.ts"`; unlike Bun and Vitest, Node.js does not set `NODE_ENV`, and the pattern keeps the setup module from running as a test file.
  It runs each test file in its own process by default, so the setup module runs once for each test file.
  With `--test-isolation=none`, all test files load before their tests run, so call `useTestFixture` inside a `describe` that holds the tests of a file.
- `bun:test` loads it as a preload, such as `preload = ["./test/setup.ts"]` in the `[test]` section of `bunfig.toml`.
  It runs all test files in one process, one after another, so the setup module runs once for the whole run.
- Vitest loads it as a setup file in `setupFiles`.
  It runs the setup files once for each test file.

Test files that run in parallel processes, as `node:test` and Vitest run them by default, each have their own fixtures, and fixtures that create or alter the same tables, such as migrations, make them run one after another.

While a fixture is open, tests run one at a time: a test transaction that starts while another one still runs, such as one that timed out, rolls the other one back.

## Isolation levels

If the tested code starts transactions at `repeatable read` or `serializable`, run its tests at the same [isolation level](./transactions#isolation-level).
Pass the level to the outermost [fixture](#fixtures), such as the one that applies the migrations:

```ts
// test/setup.ts
useTestFixture(() => migrate(db, migrations), { isolation: "repeatable read" })
```

Without a fixture, declare the test with the `test` of the test runner and pass the level to `testTransaction`:

```ts
import { test } from "node:test"

test("assigns the next position", () =>
  testTransaction(
    async () => {
      await addField(formId, "Name")
      // ...
    },
    { isolation: "serializable" },
  ))
```

::: details Code that uses several levels
All tests in a fixture run at its level, and a transaction that requests another level rejects.
Test such code with [tests that commit](#tests-that-commit), or in another run whose fixture has that level.
:::

::: details What such tests do not check
- How concurrent transactions conflict, such as that the code runs a transaction again after a `serialization_failure` error: use [tests that commit](#tests-that-commit).
- A nested transaction with `isolation` inside a transaction without it: it succeeds in the test, while in production it rejects unless the database defaults to that level.
:::

## Without a test database

To run the tests on a machine without a configured test database, start an empty PostgreSQL server for the run with `startTemporaryPostgres`:

```ts
// test/postgres.ts
import { startTemporaryPostgres } from "kern-orm/testing"

if (!process.env.DATABASE_URL) {
  const server = await startTemporaryPostgres()
  process.env.DATABASE_URL = server.getUrl()
}
```

The rest of the test code stays the same: the [fixture](#fixtures) of all tests applies the migrations, and [tests that commit](#tests-that-commit) create their databases on this server.

The server stops and its files are deleted when the test run ends, also when it fails or is killed.
To stop it earlier, call `await server.stop()`.

Run the code before the modules that connect to the database load, once for the whole run:

- With `bun:test`, load the module as the first preload, such as `preload = ["./test/postgres.ts", "./test/setup.ts"]`.
  An import of it in `test/setup.ts` is not enough: the other modules that `test/setup.ts` imports do not wait for the server.
  With Bun SQL, also run `delete process.env.PGDATABASE` where the module sets `DATABASE_URL`, since Bun SQL takes this variable over the database of the URL.
- With `node:test`, move the code into an exported function `globalSetup` of the module, and pass `--test-global-setup=./test/postgres.ts`.
- With Vitest, move the code into an exported function `setup` of the module, and list the module in `globalSetup` of the Vitest config.

`startTemporaryPostgres` runs the server programs installed on the machine, on Linux and macOS, and not as root.
PostgreSQL must be built with ICU, as the usual packages are.
It finds them in `PATH`, by `pg_config`, and where the packages of Debian and Ubuntu install them; pass another directory of `initdb` and `pg_ctl` as `binDir`.

## Tests that time out

A test rolls back its transaction as soon as the test runner gives up on the test, such as when it times out:

- With `node:test`, the `test` of `wrapTest` passes the abort signal of the test to its test transaction.
- With `bun:test`, which gives no signal for a test, the `test` of `wrapTest` relies on `onTestFinished` passed to `createTestHelpers`.
- With Vitest, `aroundEach` above passes the abort signal of the test to `testTransaction`.

Then the later queries of the test fail, and its transaction rolls back without waiting for the test to finish.

For a test that wraps its body in `testTransaction` itself, pass the abort signal of the test to `testTransaction` for the same effect:

```ts
test("assigns the next position", t =>
  testTransaction(
    async () => {
      await addField(formId, "Name")
      // ...
    },
    { isolation: "serializable", signal: t.signal },
  ))
```

Without a signal, as with `testTransaction` under `bun:test`, the transaction of a test that times out stays open until the code of the test finishes or, while a fixture is open, until the next test starts.

A query that the test has already sent runs to its end before the rollback.
To limit how long such a query delays the next test, set `statement_timeout` for the connections of the test database.

## In-process server

To test an HTTP server that runs in the process of the tests, run the handler of each request in the async context of the test that sent it.
Then the handler works in the test transaction: it sees the uncommitted changes of the test, the test sees those of the handler, and all of them roll back with the test.

Send the requests with a function that captures its context and passes the ID of the context in a header:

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

Capture the context for each request, as here, rather than once for a client that several tests share.

In the server for the tests, run the application in the context of the request, and refuse a request without one:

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

Then send the requests of the tests, and of the seeds of [fixtures](#fixtures), with `sendRequest`:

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

Each request belongs to the test that sent it, so this also works for test transactions that run at once without a fixture, and for [tests that commit](#tests-that-commit):

- The server refuses a request without the header, so give a client of another library, such as an SDK, `sendRequest` as its `fetch`.
- A request that a test does not await, or sends after it times out, never runs in the transaction of another test.
  Its handler may still start after its test ends, but its queries fail.
- Send requests outside the transactions of the test: a request sent inside `db.$transaction` runs in that transaction, unlike in production.
- On Node.js, a request event listener, such as a listener for `end`, may run outside the test context.
  If your application makes its queries there, wrap the listener in `AsyncLocalStorage.bind` where you add it, or read the body with `for await` instead.

If the server runs in another process, see [Server in another process](#server-in-another-process).

## Server in another process

To test a server that runs in a separate process, such as in browser tests, run the requests of each test in a test transaction that the server opens when the test starts and rolls back when it ends.

Start the server for the tests with a database created with `test: true`, prepare the database in a fixture with `openTestFixture`, and add routes that open and close the test transaction of a test, and a middleware that runs every request of a test in its test transaction, such as with Hono:

```ts
import { Hono } from "hono"
import type { OpenedTestTransaction } from "kern-orm/testing"
import { openTestFixture, openTestTransaction } from "kern-orm/testing"

await openTestFixture(database, async () => {
  await migrate(db, migrations)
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

In the tests, open the test transaction before each test, send its ID with every request, and close it after the test.
With Playwright, an automatic fixture can do this, also for the requests of the browser:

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

Send the ID also with the requests that a test sends to the server itself, such as to create its data:

```ts
test("lists the forms", async ({ page, request, testId }) => {
  await request.post("/forms", { data: { name: "Survey" }, headers: { "x-test-id": testId } })
  await page.goto("/forms")
  // ...
})
```

The ID ties a request to its test, so a request that comes late, after its test has ended or the next test has rolled back its test transaction, never runs in the test transaction of the next test, and the server answers it with 409.
The server keeps the open test transactions in memory, so run it as a single process, or send all requests of a test to the same one.
When the pages of a browser test send requests to the server from another origin, allow the header in the CORS settings of the server.

The requests of a test see the changes of its earlier requests, and the changes of all of them roll back when the test ends:

- The queries and transactions of the requests take turns on the connection of the test transaction, as those of any test do, so a failed query of a request undoes only itself.
  A transaction of a request that waits for another request of the same test, such as for a request to the same server, waits until the test ends.
- A query of a request that keeps running after its test has ended fails.

While a fixture is open, tests run one at a time: opening a test transaction rolls back the one still open, such as of a test that crashed.
Without a fixture, each test transaction runs on a connection of its own, so tests can run in parallel workers, each creating its own data in its test transaction, on a database that has its migrations applied.

Closing the database rolls back the fixture and the open test transactions.

## Tests that commit

To check what concurrent transactions do to each other, such as that two requests never take the same last place, or that they do not deadlock, run the test with transactions that really commit, on several connections.
A test transaction cannot show this: the transactions of the test take turns on its single connection, so they never meet.

`wrapTestWithCommits` runs each test in a new database of its own, a copy of one with your migrations applied, and drops it after the test.
Take it from `createTestHelpers` beside `wrapTest`, and tell it how to connect to a database by its name, and how to prepare the one to copy:

```ts
// test/helpers.ts
export const testWithCommits = wrapTestWithCommits(runnerTest, {
  connect: name => postgresJsDriver(postgres(process.env.DATABASE_URL!, { database: name })),
  prepare: () => migrate(db, migrations),
})
```

For example, a form accepts a limited number of submissions, and `submitForm` locks the form, so that concurrent submissions at the Read Committed level do not exceed the limit:

```ts
export async function submitForm(formId: string, name: string) {
  await db.$transaction(async () => {
    const maxSubmissions = await db.form.find(formId).get("maxSubmissions").forUpdate()
    const count = await db.submission.where({ formId }).count()
    if (count >= maxSubmissions) {
      throw new Error("The form is full")
    }
    await db.submission.insert({ formId, name })
  })
}
```

The test keeps the transaction of one submission open, checks that another submission waits for it, and only then commits:

```ts
import assert from "node:assert/strict"

import { waitForLockedStatement } from "kern-orm/testing"

import { testWithCommits } from "./helpers"

testWithCommits("gives the last place to one of two concurrent submissions", async () => {
  const formId = await createForm({ name: "Workshop", maxSubmissions: 1 })

  // The first transaction holds the lock of the form until the test commits it.
  const submitted = Promise.withResolvers<void>()
  const commit = Promise.withResolvers<void>()
  const submission1 = db.$transaction(async () => {
    await submitForm(formId, "Ann")
    submitted.resolve()
    await commit.promise
  })
  await Promise.race([submitted.promise, submission1])

  const submission2 = submitForm(formId, "Bob")
  const results = Promise.allSettled([submission1, submission2])
  await waitForLockedStatement(db.$database, "FOR UPDATE")
  commit.resolve()

  assert.deepEqual(await results, [
    { status: "fulfilled", value: undefined },
    { status: "rejected", reason: new Error("The form is full") },
  ])
})
```

Without `forUpdate`, the second submission does not wait, takes the same place, and the test fails.
In a test transaction, the second submission could not even start before the first transaction ends.

Control the order of the transactions as here, rather than only start both with `Promise.all`: one may commit before the other connects, so such a test may pass even without the lock.
See also [Queries that wait for a lock](#queries-that-wait-for-a-lock).

The test and the tested code use `db` as usual: in the test, its queries, transactions, and [sessions](./sessions) run in the database of the test.
Code that connects to PostgreSQL on its own does not use it.

Creating a database takes longer than starting a test transaction, so declare with `testWithCommits` only the tests that need it.
The first of them also waits for `prepare`, so give it a timeout that your migrations fit in.

- Connect to the test database with a role that has `CREATEDB`.
  Its client needs at least two connections while a [fixture](#fixtures) or a test transaction of `aroundEach` is open, which holds one of them.
- Let the client of `connect` open a connection for each transaction that a test holds open at once, and one more for its other queries: three in the test above.
- With node-postgres, put the name into the URL, since a database in its `connectionString` overrides the `database` option:

  ```ts
  connect: name => {
    const url = new URL(process.env.DATABASE_URL!)
    url.pathname = name
    return nodePostgresDriver(new Pool({ connectionString: url.href }))
  },
  ```

- The databases of the tests are new, without the data, extensions, and settings of your test database: create what the tests need in `prepare`.
- Call `wrapTestWithCommits` once and share its result between the tests: each call prepares a database of its own to copy.
  With `bun:test`, import the module of the helpers in a [preload](#fixtures), so that one call serves the whole run: otherwise the databases that the test files after the first one prepare are dropped only when the test database closes.
- With Vitest, wrap its `test` the same way, also beside the test transactions of `aroundEach`.
  Wrapped tests cannot use the fixtures of `test.extend`.
- On an existing PostgreSQL server, a test run that ends before its cleanup hooks run, such as one that is killed or that `bun test --bail` stops, leaves databases behind; their names start with `kern_test_`.

## Queries that wait for a lock

To check that a query waits for a lock that another transaction holds, such as of a row that it updates, read the backend PID of its transaction with `getBackendPid`.
Then pass the PID to `waitForLock`, which resolves once the backend waits for a lock:

```ts
import { getBackendPid, waitForLock } from "kern-orm/testing"

// Simplified example: a failure before the backend PID is read leaves the lock held.
// Another transaction locks the form until the test unlocks it.
const locked = Promise.withResolvers<void>()
const unlock = Promise.withResolvers<void>()
const locking = db.$transaction(async () => {
  await db.form.find(formId).forUpdate()
  locked.resolve()
  await unlock.promise
})
await locked.promise

const backend = Promise.withResolvers<number>()
const publishing = db.$transaction(async () => {
  backend.resolve(await getBackendPid(db.$database))
  await db.form.find(formId).update({ published: true })
})
try {
  await waitForLock(db.$database, await backend.promise)
} finally {
  unlock.resolve()
  await Promise.all([locking, publishing])
}
```

Run such tests as [tests that commit](#tests-that-commit), since their transactions run beside each other.

When the code under test runs the query on a connection that the test cannot reach, wait for it by a part of its SQL, such as the label of its [comment](./query-comments), with `waitForLockedStatement`, which resolves to its backend PID.
Both reject when nothing waits within 2 seconds; pass `timeout` to wait longer or shorter.

## Plans of queries

To check the plan of a query in a test, such as whether it scans a table sequentially, explain its statement with `explainStatement`:

```ts
import assert from "node:assert/strict"

import { explainStatement } from "kern-orm/testing"

import { db } from "#db"
import { test } from "./helpers"

test("finds the published forms without a sequential scan", async () => {
  const query = db.form.where({ published: true }).orderBy("name").select("id", "name")
  const explained = await explainStatement(db.$database, db.$compile(query), { plan: "generic" })

  const scans = explained.findNodes(
    node => node["Node Type"] === "Seq Scan" && node["Relation Name"] === "form",
  )
  assert.deepEqual(scans, [], JSON.stringify(explained.json, null, 2))
})
```

`plan: "generic"` explains the generic plan, which PostgreSQL makes without the values of the parameters and, under the default `plan_cache_mode`, may switch to after a few executions of a named prepared statement with parameters, such as of a driver that prepares its statements.
The drivers of kern-orm send unnamed statements, which PostgreSQL plans under the default `plan_cache_mode` for the values of each execution: pass `plan: "custom"` to explain such a plan.

`explainStatement` executes the statement once with `EXPLAIN ANALYZE` in a transaction and then rolls it back.
This undoes row changes, such as of `update`; values of sequences that `nextval` consumed stay consumed.
Inside a transaction, such as a test transaction, it runs in a nested transaction, so the query sees the data of the enclosing transaction.

Besides the nodes of the plan, it returns the planning and execution times in milliseconds, the shared buffer blocks that the execution and the planning found in the cache or read, and `json`, the output of `EXPLAIN`, to print when a check fails.

## Tables that match the database

To check that your migrations create the tables that your `Db` declares, such as each column under the name that its naming convention gives, call `findSchemaMismatches` in a test after the migrations and expect no mismatches:

```ts
import assert from "node:assert/strict"

import { findSchemaMismatches } from "kern-orm/testing"

import { db } from "#db"
import { test } from "./helpers"

test("the tables match the database", async () => {
  assert.deepEqual(await findSchemaMismatches(db), [])
})
```

In the test transaction, `findSchemaMismatches` checks each table and view in its PostgreSQL schema: that of its [declaration](./schemas#tables-of-several-postgresql-schemas), or else that of the `Db`, such as the schema of the current tenant.
It finds where the database does not meet these requirements:

- each table and view has its declared columns under their physical names and with their declared types;
- the object described by `declareTable` is a table or a view, and the object described by `declareView` is an ordinary or materialized view;
- each column of a table is nullable or `NOT NULL` as you declare it, and has a default, an identity, or a generated value when you mark it with `hasDefault()`;
- a table has no other `NOT NULL` column without a default, which every insert would have to give;
- each key of a table has a unique index or constraint of its columns that is not partial, and none of them is deferrable;
- a [table of one row](./singleton-tables#the-table-in-a-migration) has a unique index of `(true)`;
- the column of [soft delete](./soft-delete) has no default, which could mark an inserted record as deleted;
- each required relation `one` between tables has a valid foreign key that is not deferrable and includes the pairs of columns of the relation.
  For example, a foreign key from `(project_id, status_id)` to `(project_id, id)` can back a relation from `status_id` to `id`.
  Its extra source column `project_id` must have a valid `NOT NULL` constraint unless the key is `MATCH FULL`.

The check compares only the columns and their types of a view, and requires PostgreSQL 17 or newer.

If your application only reads the tables, such as those of another application, ignore the mismatches that do not affect reads:

```ts
const mismatches = await findSchemaMismatches(db)
assert.deepEqual(
  mismatches.filter(mismatch => mismatch.affectsReads),
  [],
)
```

This leaves out the mismatches that affect only inserts, updates, and deletes, such as a length limit of a column that you declare as `t.varchar`, a `NOT NULL` column that you do not declare, or a deferrable foreign key.

If your application treats only some tables as read-only, filter these mismatches by `key`.
For `db.user`, use `"user"` even if the PostgreSQL table is named `users`.

```ts
const readOnlyTables = ["user", "group"]
const mismatches = await findSchemaMismatches(db)
assert.deepEqual(
  mismatches.filter(({ key, affectsReads }) => affectsReads || !readOnlyTables.includes(key)),
  [],
)
```

## Notifications

To check that code notifies a channel, such as of a worker that waits for jobs, subscribe to the channel with `listen` of a driver ([Notifications](../database/drivers#notifications)) and the handlers of `createSubscriptionRecorder`, which record the payloads, the calls of `onListening`, and the errors.
Wait with `listening` for the subscription to listen before running the code, since a notification committed earlier does not reach it, and then with `payload` for its payload:

```ts
import { createSubscriptionRecorder } from "kern-orm/testing"

import { getCommitTestDriver, testWithCommits } from "./helpers"

testWithCommits("notifies the workers of a new job", async () => {
  const recorder = createSubscriptionRecorder()
  using _subscription = getCommitTestDriver().listen("jobs", recorder.handlers)
  await recorder.listening()
  await enqueueJob({ kind: "report" })
  await recorder.payload("report")
})
```

PostgreSQL delivers a notification when its transaction commits, so a notification of a test transaction never arrives.
Run such tests as [tests that commit](#tests-that-commit), and subscribe with the driver that `getCommitTestDriver` of `createTestHelpers` returns: a notification reaches only the subscriptions of its own database.
`listening`, `payload`, and `until`, which waits for any condition on the recorded calls, reject with the recorded calls when their condition does not hold within 2 seconds; pass `timeout` to wait longer or shorter.

## Test migrations

To check that every migration applies and rolls back, and how migrations change existing rows, see [Testing Migrations](../migrations/testing).
