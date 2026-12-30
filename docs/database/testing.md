# Testing

Run each test in a transaction that rolls back, so that tests can change data without seeing each other's changes.

## Setup

Create the database with `test: true` in tests:

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  test: process.env.NODE_ENV === "test",
})
```

Then create the test helpers once, in a module of your tests:

::: code-group

```ts [node:test]
// test/helpers.ts
import { after, before, test as runnerTest } from "node:test"

import { createTestHelpers } from "kern-db/testing"

export const { testTransaction, useTestFixture, wrapTest } = createTestHelpers(database, {
  before,
  after,
})

export const test = wrapTest(runnerTest)
```

```ts [bun:test]
// test/helpers.ts
import { afterAll, beforeAll, onTestFinished, test as runnerTest } from "bun:test"

import { createTestHelpers } from "kern-db/testing"

export const { testTransaction, useTestFixture, wrapTest } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
  onTestFinished,
})

export const test = wrapTest(runnerTest)
```

```ts [Vitest]
// test/helpers.ts
import { afterAll, beforeAll } from "vitest"

import { createTestHelpers } from "kern-db/testing"

export const { testTransaction, useTestFixture } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
})

export { test } from "vitest"

// vitest.setup.ts, listed in setupFiles of the Vitest config
import { aroundEach } from "vitest"

import { testTransaction } from "./test/helpers"

aroundEach((runTest, { signal }) => testTransaction(runTest, { signal }))
```

:::

## Write a test

Import `test` from your test helpers:

```ts
import assert from "node:assert/strict"

import * as t from "kern-db/types"

import { test } from "./helpers"

test("publishes a form", async () => {
  await publishForm(formId)
  const published = await database.query`SELECT published FROM form WHERE id = ${formId}`.get(
    t.boolean,
  )
  assert.equal(published, true)
})
```

- Create the data in the test itself, or share it between tests in a [fixture](#fixtures): the database rejects statements outside them, such as in `beforeAll`, or in `beforeEach` of `node:test` and `bun:test`.
- Compare IDs with those of the records that the test creates rather than with literal values: a rollback does not reset sequences.
- Await the transactions that the tested code starts, so that their [`database.afterCommit`](./transactions#running-code-after-the-commit) callbacks run before the test ends.
- Return a promise from an asynchronous test: a `done` callback is not supported.

Outside a transaction of the application, you can catch the error of a statement, such as a unique constraint violation, and continue checking the data.

::: details Code that expects to run in a transaction
A test transaction does not count for [`isInTransaction()` and `ensureTransaction`](./transactions#joining-the-current-transaction), so that the tested code behaves as in production.
To test how the code behaves inside a transaction, wrap the call in `database.transaction` in the test.
:::

::: details A test that hangs
A test has one connection, so a statement outside a transaction waits until the running transaction ends.
If that transaction waits for the statement in turn, the test hangs until it [times out](#tests-that-time-out).
Run the statement inside the transaction, or write a [test that commits](./tests-that-commit), which has several connections.
:::

## Fixtures

To apply [migrations](../migrations/applying) or create shared data once for several tests, use a fixture: the tests see its changes, and it rolls back after the last test.

Apply the migrations in a fixture for all tests, in a setup module:

```ts
// test/setup.ts
import { migrate } from "kern-migrations"

useTestFixture(() => migrate(database, migrations))
```

Load the module before the tests:

- `node:test`: `NODE_ENV=test node --import ./test/setup.ts --test "test/**/*.test.ts"`.
- `bun:test`: `preload = ["./test/setup.ts"]` in the `[test]` section of `bunfig.toml`.
- Vitest: `setupFiles` of its config.

To share data between the tests of a file or of a `describe` block, open another fixture there.
It nests in the first one, and `data` is the result of its callback:

```ts
import { describe } from "node:test"

import { test, useTestFixture } from "./helpers"

describe("forms of an author", () => {
  const fixture = useTestFixture(async () => ({ author: await createAuthor() }))

  test("lists the forms of an author", async () => {
    await createForm({ authorId: fixture.data.author.id })
    // ...
  })
})
```

- Change the database in a fixture only through `database`, such as with [`database.script`](./sql#scripts) for SQL files: the changes of a tool with its own connection do not roll back.
- Do not run tests of one process concurrently, such as with `test.concurrent`, while a fixture is open: a test that starts rolls back the one that still runs.

::: details Test files in parallel processes
`node:test` and Vitest run test files in parallel processes by default, and each process opens its own fixtures.
Fixtures that change the same tables, such as by applying migrations, wait for each other, so such files run one after another.
:::

::: details `node:test` with `--test-isolation=none`
All test files load before their tests run, so call `useTestFixture` inside a `describe` that holds the tests of a file.
:::

## Isolation levels

If the tested code starts transactions at `repeatable read` or `serializable`, run its tests at the same [isolation level](./transactions#isolation-level).
Pass the level to the outermost [fixture](#fixtures), such as the one that applies the migrations:

```ts
// test/setup.ts
useTestFixture(() => migrate(database, migrations), { isolation: "repeatable read" })
```

Without a fixture, declare the test with the `test` of `node:test` or `bun:test` and pass the level to `testTransaction`:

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

With Vitest, pass `isolation` to `testTransaction` in `aroundEach` instead.

::: details Code that uses several levels
All tests in a fixture run at its level, and a transaction that requests another level rejects.
Test such code with [tests that commit](./tests-that-commit), or in another run whose fixture has that level.
:::

::: details What such tests do not check
- How concurrent transactions conflict, such as that the code runs a transaction again after a `serialization_failure` error: use [tests that commit](./tests-that-commit).
- A nested transaction that requests the level of the test inside a transaction without `isolation`: it succeeds in the test, while in production it rejects unless the database defaults to that level.
:::

## Without a test database

To run the tests without a configured test database, start an empty PostgreSQL server for the run:

```ts
// test/postgres.ts
import { startTemporaryPostgres } from "kern-db/testing"

if (!process.env.DATABASE_URL) {
  const server = await startTemporaryPostgres()
  process.env.DATABASE_URL = server.getUrl()
}
```

The server stops when the test run ends, also when it fails or is killed.

Load this module once, before the modules that connect to the database:

- `bun:test`: make it the first preload, such as `preload = ["./test/postgres.ts", "./test/setup.ts"]`, rather than import it in `test/setup.ts`.
- `node:test`: move the code into an exported function `globalSetup`, and pass `--test-global-setup=./test/postgres.ts`.
- Vitest: move the code into an exported function `setup`, and list the module in `globalSetup` of the config.

The machine needs the PostgreSQL server programs, on Linux or macOS, and the tests must not run as root.

::: details Server programs that are not found
`startTemporaryPostgres` looks for `initdb` and `pg_ctl` in `PATH`, by `pg_config`, and where the packages of Debian and Ubuntu install them.
Pass another directory as `binDir`.
PostgreSQL must be built with ICU, as the usual packages are.
:::

::: details Bun SQL with `PGDATABASE`
Bun SQL takes this variable over the database of the URL, so run `delete process.env.PGDATABASE` where the module sets `DATABASE_URL`.
:::

## Tests that time out

With the [setup](#setup) above, a test that times out rolls back at once, and its later statements fail rather than run in another test.

When you call `testTransaction` in a test yourself, pass it the abort signal of the test, such as with `node:test`:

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

`bun:test` gives no signal, so when you call `testTransaction` yourself there, the transaction stays open until the code of the test finishes or, while a fixture is open, the next test starts.

A statement that is already running delays the rollback: set `statement_timeout` for the connections of the test database to limit it.

## Plans of statements

To check the plan of a statement, such as whether it scans a table sequentially, explain it with `explainStatement`:

```ts
import assert from "node:assert/strict"

import { explainStatement } from "kern-db/testing"

import { test } from "./helpers"

test("finds the published forms without a sequential scan", async () => {
  const statement = database.query`
    SELECT id, name FROM form WHERE published = ${true} ORDER BY name
  `.toSQL()
  const explained = await explainStatement(database, statement, { plan: "generic" })

  const scans = explained.findNodes(
    node => node["Node Type"] === "Seq Scan" && node["Relation Name"] === "form",
  )
  assert.deepEqual(scans, [], JSON.stringify(explained.json, null, 2))
})
```

`explainStatement` executes the statement once and rolls back its row changes.
Besides the nodes of the plan, it returns the planning and execution times in milliseconds, the shared buffer blocks that were read or found in the cache, and `json`, the output of `EXPLAIN`.

::: details Generic and custom plans
- `plan: "custom"` explains the plan for the values of the parameters, which PostgreSQL makes for each statement that the drivers of kern-db send, unless you change `plan_cache_mode`.
- `plan: "generic"` explains the plan made without the values, to which PostgreSQL may switch after a few executions of a prepared statement, such as with a driver that prepares its statements.
:::

## Tests that commit

To test how concurrent transactions affect each other, such as that one waits for the lock of another, or that code [notifies a channel](./tests-that-commit#notifications), run the test in a database of its own: see [Tests That Commit](./tests-that-commit).

## HTTP servers

To send requests to a server in a test, such as in browser tests, see [Testing an HTTP Server](./testing-http-server).

## Migrations

To check that every migration applies and rolls back, and how migrations change existing rows, see [Testing Migrations](../migrations/testing).
