# Custom Drivers

To run kern-db on a PostgreSQL client that has no [driver](./drivers), write a function that returns a `Driver` for your client, and pass the driver to `createDatabase`:

```ts [src/acme-driver.ts]
import type { AcmeClient, AcmeConnection, AcmeError } from "acme-postgres"
import type { Driver, DriverResult, SqlStatement } from "kern-db"
import { ConnectionError, ListenNotSupportedError, toDriverError } from "kern-db"

/** Rejects with the error of `promise` as `QueryError` or `ConnectionError`. */
async function classifyError<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise
  } catch (error) {
    const { severity, code, constraint } = error as AcmeError
    throw toDriverError(error, { severity, code, constraint })
  }
}

async function execute(
  client: AcmeClient | AcmeConnection,
  statement: SqlStatement,
): Promise<DriverResult> {
  const result = await classifyError(
    client.query(statement.text, statement.parameters, {
      protocol: "extended",
      parse: false,
    }),
  )
  return {
    command: result.command,
    count: result.rowCount ?? 0,
    columns: result.fields.map(field => ({ name: field.name, type: field.typeOid })),
    rows: result.rows,
  }
}

export function acmeDriver(client: AcmeClient): Driver {
  return {
    execute: statement => execute(client, statement),
    executeScript: text => classifyError(client.simpleQuery(text)),
    async acquire() {
      const connection = await client.reserve().catch((error: unknown) => {
        throw toDriverError(error, { unsent: true })
      })
      // The last statement sent, and whether a statement failed with ConnectionError, after which it may still run, or the connection may be lost.
      let last: Promise<void> = Promise.resolve()
      let broken = false
      function track<T>(promise: Promise<T>): Promise<T> {
        // Keeping only the end of the statement does not hold its rows.
        last = promise.then(
          () => {},
          (error: unknown) => {
            broken ||= error instanceof ConnectionError
          },
        )
        return promise
      }
      return {
        execute: statement => track(execute(connection, statement)),
        executeScript: text => track(classifyError(connection.simpleQuery(text))),
        async release() {
          // The status of the transaction is read after the statements sent before the release.
          await last
          await connection.release({ destroy: broken || connection.transactionStatus !== "idle" })
        },
      }
    },
    close: () => client.end(),
    listen() {
      throw new ListenNotSupportedError("The Acme client cannot listen to notifications")
    },
  }
}
```

Follow these rules in the driver:

- Send parameters as text without declared types, so that PostgreSQL infers their types from the statement.
- Return values as their text without the parsers of your client, and `NULL` as `null`.
  The built-in types do not validate the text: text in another format, such as `1e3` for an `integer`, can decode to a value, or fail with `ResultDecodeError`, such as `true` for a Boolean value, which PostgreSQL writes as `t`.
- Return each result column as `{ name, type }` in `columns`, in the order of the values in a row, including when the result has no rows.
  `type` is the PostgreSQL type OID of that column.
  Read the OIDs from the result metadata of the client, not from the returned values or the table definitions.
  Return an empty array for `columns` when a statement has no result columns.
- Return `null` as the `command` of a statement that PostgreSQL completes without a command tag, such as an empty text.
- Send a statement with the extended protocol also without parameters, so that PostgreSQL rejects a text of several statements, and a script with the simple protocol.
- Run the statements and scripts of a reserved connection one at a time in the order of calls.
- Run a statement whose `prepare` is `true` either unprepared or as a prepared statement of its connection that later statements of the same text reuse.
  A prepared statement must give the results and errors of an unprepared one: when PostgreSQL no longer has it or rejects its plan because the types of its result columns changed, prepare it again, and outside a transaction run the statement again rather than reject it.
- Reject a statement or script with `QueryError` when PostgreSQL rejected it, and with `ConnectionError` after any other failure, by passing the error of your client and the fields of its PostgreSQL error to `toDriverError`.
  Pass the severity in English when your client gives it beside the translated one.
- Reject a failure to get a connection with `ConnectionError` whose `unsent` is `true`, by passing the error to `toDriverError` with `{ unsent: true }`.
  Pass `unsent: true` also for a statement or script whenever your client tells that it did not send it, such as when it could not open a connection for it, and only then.
- Reject every statement on a reserved connection after the connection is lost, rather than send it on a new connection.
- Replace an idle connection whose backend exited, such as after a restart of the server, for the next statement once your client has read that the connection closed.
- Reject a statement or script on the pool that leaves its connection in a transaction, such as `BEGIN`, with `ConnectionError`, and close the connection or roll the transaction back.
  A script whose statement PostgreSQL rejected in that transaction may reject with that `QueryError` instead.
- In `release`, wait for the statements sent on the connection, and return it to the pool only when it is outside a transaction and no statement on it failed with `ConnectionError`; otherwise close it.
  Read the status of the transaction that PostgreSQL reported in `ReadyForQuery` after the last statement, also when PostgreSQL rejected that statement.
- In `close`, reject new statements and scripts on the pool and new connections at once with `ConnectionError` whose `unsent` is `true`, wait for the statements already sent, for the reserved connections, and for those still waiting for a connection, and then close the connections.

`database.execute` passes its statement to the driver as the same object.
A driver written for your query builder can read fields that the builder adds to the statement, such as values that its client serializes itself; `database.execute` routes the statement to the connection of the current transaction as any other.
The postgres.js driver reads such values with its [`getNativeParameters` option](./query-builders#values-that-postgres-js-serializes).

## Notifications

`listen` of the driver [subscribes to notifications](./drivers#notifications).
When your client cannot listen, throw `ListenNotSupportedError` from `listen`, as `acmeDriver` does, so that a worker can poll without notifications; otherwise, follow these rules:

- Return the subscription at once, also while the server is unreachable, and keep it until it or the driver closes: retry a failed connection or `LISTEN` after a delay, and listen again after a lost connection.
- Throw `ConnectionError` with `unsent: true` from `listen` once the driver is closing.
- Listen on a connection outside the pool that the subscriptions share, so that statements on the pool never wait for it.
- Quote the channel as an identifier, and throw a `TypeError` for a name that is empty, contains a NUL character or an unpaired surrogate, or takes more than 63 bytes when each ASCII character counts 1 and any other 4.
- Run `onListening` each time the server starts listening for the subscription: after its `LISTEN`, after each reconnection, and when it joins a channel that the connection listens to, but not while an `UNLISTEN` of the channel runs.
- Pass the payload of each notification to `onNotification` as a string, `""` for a notification without one.
- Pass to `onError` the failures that you observe, and what `onNotification` and `onListening` throw or reject with, and ignore what `onError` throws or rejects with.
- Run no handler of a subscription after its `close`, and of any subscription after `close` of the driver, which also ends the listening connection.
- Give the subscription `[Symbol.dispose]`, which closes it as `close` does, so that `using` declares it.

## Test the driver

Call `describeDriverContract` from a test file to check the driver in PostgreSQL, with the functions of your test runner:

```ts
import { after, before, describe, it } from "node:test"

import { describeDriverContract } from "kern-db/testing"

const { DATABASE_URL } = process.env

describeDriverContract(
  {
    createDriver: options => acmeDriver(createAcmeClient(DATABASE_URL, options)),
    createDriverWithFailingParsers: () =>
      acmeDriver(
        createAcmeClient(DATABASE_URL, {
          parseValue() {
            throw new Error("parsed")
          },
        }),
      ),
    // Port 1 of the local host refuses connections.
    createUnreachableDriver: () => acmeDriver(createAcmeClient("postgres://127.0.0.1:1/postgres")),
    // The Acme client cannot listen, so the tests check that listen throws ListenNotSupportedError.
    listens: false,
  },
  { describe, it, before, after },
)
```

With `bun:test` and Vitest, pass `{ describe, it, before: beforeAll, after: afterAll }`.

Point the clients to an empty database; the tests leave it unchanged.
Pass `max` of `createDriver` to your client: the tests choose how many connections each of them needs.

To skip the tests without a database, call `describeDriverContract` in a block that your test runner skips, such as `describe("driver", { skip: !DATABASE_URL }, () => { ... })` of `node:test`, or `describe.skipIf(!DATABASE_URL)("driver", () => { ... })` of `bun:test` and Vitest.
