# Tests That Commit

To check how concurrent transactions affect each other, such as that two requests never take the same last place, run the test with transactions that commit.
A [test transaction](./testing) cannot show this, since everything in it shares one connection.

## Setup

`wrapTestWithCommits` runs each test in a new database, a copy of one with your migrations applied, and drops it after the test.
Get it from `createTestHelpers`:

```ts
// test/helpers.ts
export const testWithCommits = wrapTestWithCommits(runnerTest, {
  connect: name => postgresJsDriver(postgres(process.env.DATABASE_URL!, { database: name })),
  prepare: () => migrate(database, migrations),
})
```

`connect` connects to a database by its name, and `prepare` sets up the database to copy, which starts empty: create everything the tests need there, such as extensions and shared data.
The tests and the tested code use `database` as usual.

::: warning
A client that connects directly to `DATABASE_URL` writes to the original database, and its committed changes stay after the test.
For direct access to the driver of the test database, call `getCommitTestDriver()`, which `createTestHelpers` returns.
:::

- Give the role of the test database `CREATEDB`, and its client at least two connections.
- Let the client of `connect` open a connection for each transaction that a test holds open at once, and one more for other statements.
- Create the wrapper once, in the module of the test helpers, since each call of `wrapTestWithCommits` prepares a database of its own.
  With `bun:test`, import the module in a [preload](./testing#fixtures), so that the databases are dropped after the run.
- Give the tests a timeout that your migrations fit in: the first test waits for `prepare`.

A new database takes longer than a test transaction, so keep the other tests in test transactions.

::: details node-postgres with a connection string
A database in `connectionString` overrides the `database` option, so put the name into the URL:

```ts
connect: name => {
  const url = new URL(process.env.DATABASE_URL!)
  url.pathname = name
  return nodePostgresDriver(new Pool({ connectionString: url.href }))
},
```
:::

::: details Vitest
Wrap its `test` the same way, even if `aroundEach` already runs each test in a test transaction.
Wrapped tests cannot use the fixtures of `test.extend`.
:::

::: details Databases left on the server
A run that is killed, or that `bun test --bail` stops, leaves its databases behind.
Their names start with `kern_test_`.
:::

## Test concurrent transactions

For example, a form accepts a limited number of submissions, and `submitForm` locks the form while it counts them:

```ts
export async function submitForm(formId: string, name: string) {
  await database.transaction(async () => {
    const limit = await database.query`
      SELECT max_submissions FROM form WHERE id = ${formId} FOR UPDATE
    `.get(t.integer)
    const count = await database.query`
      SELECT count(*) FROM submission WHERE form_id = ${formId}
    `.get(t.integer)
    if (count >= limit) {
      throw new Error("The form is full")
    }
    await database.query`INSERT INTO submission (form_id, name) VALUES (${formId}, ${name})`
  })
}
```

The test keeps the transaction of one submission open, checks that another submission waits for it, and only then commits:

```ts
import assert from "node:assert/strict"

import { waitForLockedStatement } from "kern-db/testing"

import { testWithCommits } from "./helpers"

testWithCommits("gives the last place to one of two concurrent submissions", async () => {
  const formId = await createForm({ name: "Workshop", maxSubmissions: 1 })

  // The first transaction holds the lock of the form until the test commits it.
  const submitted = Promise.withResolvers<void>()
  const commit = Promise.withResolvers<void>()
  const submission1 = database.transaction(async () => {
    await submitForm(formId, "Ann")
    submitted.resolve()
    await commit.promise
  })
  await Promise.race([submitted.promise, submission1])

  const submission2 = submitForm(formId, "Bob")
  const results = Promise.allSettled([submission1, submission2])
  await waitForLockedStatement(database, "FOR UPDATE")
  commit.resolve()

  assert.deepEqual(await results, [
    { status: "fulfilled", value: undefined },
    { status: "rejected", reason: new Error("The form is full") },
  ])
})
```

Without `FOR UPDATE`, the second submission takes the same place, and the test fails.

Control the order of the transactions as here rather than only start both with `Promise.all`: one may commit before the other starts, so such a test may pass even without the lock.

## Statements that wait for a lock

`waitForLockedStatement` above finds a statement that waits for a lock by a part of its SQL.

To wait for a certain transaction instead, read its backend PID with `getBackendPid` and pass it to `waitForLock`:

```ts
import { getBackendPid, waitForLock } from "kern-db/testing"

// Simplified example: a failure before the backend PID is read leaves the lock held.
// Another transaction locks the form until the test unlocks it.
const locked = Promise.withResolvers<void>()
const unlock = Promise.withResolvers<void>()
const locking = database.transaction(async () => {
  await database.query`SELECT 1 FROM form WHERE id = ${formId} FOR UPDATE`
  locked.resolve()
  await unlock.promise
})
await locked.promise

const backend = Promise.withResolvers<number>()
const publishing = database.transaction(async () => {
  backend.resolve(await getBackendPid(database))
  await database.query`UPDATE form SET published = true WHERE id = ${formId}`
})
try {
  await waitForLock(database, await backend.promise)
} finally {
  unlock.resolve()
  await Promise.all([locking, publishing])
}
```

Both reject when nothing waits within 2 seconds; pass `timeout` to change it.

## Notifications

To check that code notifies a channel, such as of a worker that waits for jobs, subscribe to the channel with [`listen`](./drivers#notifications) of a driver and the handlers of `createSubscriptionRecorder`:

```ts
import { createSubscriptionRecorder } from "kern-db/testing"

import { getCommitTestDriver, testWithCommits } from "./helpers"

testWithCommits("notifies the workers of a new job", async () => {
  const recorder = createSubscriptionRecorder()
  using _subscription = getCommitTestDriver().listen("jobs", recorder.handlers)
  await recorder.listening()
  await enqueueJob({ kind: "report" })
  await recorder.payload("report")
})
```

- Subscribe with the driver returned by `getCommitTestDriver()`: a notification reaches only the subscriptions of its own database.
- Wait for `listening` before you run the code: a subscription misses earlier notifications.

To wait for another condition on the recorded calls, use `until`.
These methods reject with the recorded calls after 2 seconds; pass `timeout` to change it.
