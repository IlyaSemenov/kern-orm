# Logging

To see the statements that your application sends to PostgreSQL while you debug it, pass `log: true` to `createDatabase`:

```ts [src/db.ts]
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  log: true,
})
```

The database writes each statement to the console once it completes or fails, with its duration and parameters, and with the error if it failed:

```
(0.2ms) BEGIN
(1.7ms) INSERT INTO "form" AS "form" ("name", "published") VALUES ($1, $2) ['Survey', 'f']
(1.0ms) INSERT INTO "form" AS "form" ("name", "published") VALUES ($1, $2) ['Survey', 'f'] Error: duplicate key value violates unique constraint "form_name_key"
(0.3ms) ROLLBACK
```

It writes failed statements to `console.error` and the others to `console.log`, in color in a terminal, unless the `NO_COLOR` environment variable has a value.
The format may change in any version, so do not parse it.

The log has every statement and script that the database sends, on the pool and in transactions and sessions, including the queries of [Orchid ORM](./orchid-interop#create-the-database) and of [Knex and Objection.js](./knex-interop#create-the-instance) that run on it.

::: warning Personal data and secrets
The parameters are the values that your application passes to its statements, such as emails and tokens, so use `log: true` in development only.
To log in production, [leave them out](#logging-in-production).
:::

## Your own logger

To write statements to the logger of your application, or to choose what to log, pass a function in `onStatement`, instead of `log` or beside it:

```ts
export const database = createDatabase({
  // ...
  onStatement({ text, parameters, duration, count, error }) {
    if (error) {
      logger.error({ text, parameters, duration, error })
    } else {
      logger.debug({ text, parameters, duration, count })
    }
  },
})
```

`count` is the number of rows that the statement returned or changed, `0` for a statement such as `BEGIN`, and `null` for a script; the event does not include the rows themselves.

### Transactions

`onStatement` also receives the statements that start and end transactions and [nested transactions](./transactions#nested-transactions), such as `BEGIN`, `COMMIT`, and `SAVEPOINT kern_1`.
To leave them out, skip the events whose `kind` is `transaction`:

```ts
export const database = createDatabase({
  // ...
  onStatement({ kind, text, duration }) {
    if (kind !== "transaction") {
      logger.debug({ text, duration })
    }
  },
})
```

`kind` of a script is `script`, and of any other statement `query`, including the statements that the database sends for [advisory locks](./locks#advisory-locks) and for the settings of a transaction or a session, such as `searchPath`.

### Request context

`onStatement` runs in the async context of the code that runs the statement, so it can read the ID of the current request from an `AsyncLocalStorage` of your application:

```ts
import { AsyncLocalStorage } from "node:async_hooks"

export const requestId = new AsyncLocalStorage<string>()

export const database = createDatabase({
  // ...
  onStatement({ text, duration }) {
    logger.debug({ requestId: requestId.getStore(), text, duration })
  },
})
```

### Duration

`duration` is the time in milliseconds from passing the statement to the driver until its result or error, without decoding the rows.
Outside a transaction and a session, it includes the wait for a connection of the pool.
In a transaction or a session, it includes the wait for the earlier statements that are still running there, but the wait for the connection of the transaction or the session is not logged.

### Statements that were not sent

A statement that the driver could not send, such as when it could not open a connection, is logged with its [`ConnectionError`](./errors#lost-connections).
A statement that the database rejects before it reaches the driver, such as a late one of a finished transaction, is not logged, and neither is a transaction that got no connection.

### Errors of the handler

An error that `onStatement` throws or rejects with goes to `console.error` and changes neither the result of the statement nor its transaction.

The database calls `onStatement` before your code gets the result of the statement and does not wait for a promise that it returns.
Do not run statements of the same database in it, since each of them would call it again.

## Logging in production

To log in production without the values of your application, leave out the parameters in `onStatement`, and log the code of an error rather than its message:

```ts
import { QueryError } from "kern-orm"

export const database = createDatabase({
  // ...
  onStatement({ text, duration, error }) {
    logger.info({
      text,
      duration,
      error: error instanceof QueryError ? error.code : error?.name,
    })
  },
})
```

The message and the `cause` of an error may hold values of the statement, and so does the text of a statement or a script into which you write values with `literal` or `unsafeSql`.
