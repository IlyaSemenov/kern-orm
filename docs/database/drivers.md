# Drivers

kern-db runs statements through a driver for the PostgreSQL client of your application.
Pass the driver for your client to `createDatabase`:

- [postgres.js](#postgres-js): `kern-db/postgres-js`.
- [node-postgres](#node-postgres): `kern-db/node-postgres`.
- [Bun SQL](#bun-sql): `kern-db/bun-sql`.

In an application of kern-orm, install `kern-orm` in place of `kern-db` and import the drivers from `kern-orm/db/postgres-js`, `kern-orm/db/node-postgres`, or `kern-orm/db/bun-sql`.

For another client, [write a driver](./custom-drivers).

## postgres.js

If your application uses [postgres.js](https://github.com/porsager/postgres), install version 4 (4.4.0 or newer) with kern-db:

::: code-group

```sh [npm]
npm install kern-db postgres
```

```sh [pnpm]
pnpm add kern-db postgres
```

```sh [bun]
bun add kern-db postgres
```

:::

Pass your client to `postgresJsDriver`:

```ts
import { createDatabase } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import postgres from "postgres"

export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
})
```

`database.close()` ends the client, so do not call `sql.end()` yourself.

kern-db reads results as PostgreSQL returns them, so create the client without transforms of the column names or rows of results, such as `postgres.camel`, and give other code that relies on such a transform a client of its own.
In an application of kern-orm, name the columns of your tables in snake case with its [naming conventions](../orm/tables#naming-conventions) instead.

## node-postgres

If your application uses [node-postgres](https://node-postgres.com/), install version 8 (8.23.1 or newer) with kern-db, and `@types/pg` for its types:

::: code-group

```sh [npm]
npm install kern-db pg
npm install --save-dev @types/pg
```

```sh [pnpm]
pnpm add kern-db pg
pnpm add --save-dev @types/pg
```

```sh [bun]
bun add kern-db pg
bun add --dev @types/pg
```

:::

Pass your pool to `nodePostgresDriver`:

```ts
import { createDatabase } from "kern-db"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { Pool } from "pg"

export const database = createDatabase({
  driver: nodePostgresDriver(new Pool({ connectionString: process.env.DATABASE_URL })),
})
```

`database.close()` ends the pool, so do not call `pool.end()` yourself.

## Bun SQL

If your application uses the built-in [Bun SQL](https://bun.com/docs/runtime/sql) client on Bun 1.4.4 or newer, install `kern-db` and add `@types/bun` for TypeScript:

```sh
bun add kern-db
bun add --dev @types/bun
```

```ts
import { SQL } from "bun"
import { createDatabase } from "kern-db"
import { bunSqlDriver } from "kern-db/bun-sql"

export const database = createDatabase({
  driver: bunSqlDriver(new SQL(process.env.DATABASE_URL!, { prepare: false })),
})
```

Set `prepare: false` so PostgreSQL sends every result in the text format that kern-db decodes.
This setting applies to the entire client, so give code that needs named prepared statements a separate client.
Close the client through `database.close()` so pending queries and transactions can finish.

kern-db looks up result columns by the names in your SQL.
Create the client without a transform that renames result columns, such as `transform: SQL.camel`, which turns `user_id` into `userId`.

### Scripts and transactions

For a single script, put the statements in one `database.script` call and leave out `BEGIN` and `COMMIT`.
PostgreSQL commits both changes together or rolls both back.

```ts
await database.script`
  ALTER TABLE form ADD COLUMN published_at timestamptz;
  CREATE INDEX form_published_at_idx ON form (published_at);
`
```

To group separate calls in one transaction, put them inside the same `database.transaction` callback.

```ts
await database.transaction(async () => {
  await database.query`ALTER TABLE form ADD COLUMN published_at timestamptz`
  await database.query`CREATE INDEX form_published_at_idx ON form (published_at)`
})
```

If you write `BEGIN; …; COMMIT` inside a script sent directly to the pool, the Bun SQL driver sends an extra `SAVEPOINT kern_pool_probe` to check that the transaction ended.
PostgreSQL can log error `25P01` for this check even when the script committed successfully.

## Connection poolers

With these drivers, queries, scripts, and transactions with their options and advisory locks work through transaction pooling, such as of PgBouncer.
A pooler may reject [connection settings](./types#connection-settings) such as `bytea_output`; set those for the role in PostgreSQL instead, with `ALTER ROLE`.

Create a second database, which connects to PostgreSQL directly or through session pooling, for what needs a connection of its own:

- [sessions](./sessions);
- [migrations](../migrations/applying#transaction-pooling), unless you apply them inside your own transaction;
- the `listen` subscriptions of its driver to [notifications](#notifications).

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
})

export const directDriver = postgresJsDriver(postgres(process.env.DIRECT_DATABASE_URL!))
export const directDatabase = createDatabase({ driver: directDriver })
```

Through transaction pooling, the statements of a session may run on different connections, and its search path, lock timeout, and advisory locks may stay on a connection that other code then gets.

## Let scripts exit

To prevent scripts that import your database from hanging when they finish, set this option where you create the client:

::: code-group

```ts [postgres.js]
postgres(process.env.DATABASE_URL!, { unref_sockets: true })
```

```ts [node-postgres]
new Pool({ connectionString: process.env.DATABASE_URL, allowExitOnIdle: true })
```

:::

By default, idle connections keep the process running.
With the option, only queries in progress and [subscriptions](#notifications) do.

Bun SQL needs no option.

## Notifications

To wake code when another connection commits a change, such as a worker that waits for jobs, subscribe to a PostgreSQL channel with `listen` of the driver:

```ts
import { createDatabase } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import postgres from "postgres"

const driver = postgresJsDriver(postgres(process.env.DATABASE_URL!))
export const database = createDatabase({ driver })

/** Starts processing the jobs as they come, and returns a function that stops listening for jobs. */
export function startWorker() {
  const subscription = driver.listen("jobs", {
    // Runs when the subscription takes effect, also after a lost connection.
    onListening: () => processReadyJobs(),
    onNotification: () => processReadyJobs(),
    // Also gets what processReadyJobs() rejects with.
    onError: error => console.error(error),
  })
  return () => subscription.close()
}
```

Notify the channel in the transaction that makes the change, such as in the code that adds a job:

```ts
await database.transaction(async () => {
  await database.query`INSERT INTO job (name) VALUES ('report')`
  await database.query`SELECT pg_notify('jobs', '')`
})
```

Read what changed in `onListening` too: PostgreSQL does not deliver the notifications sent before the subscription took effect or while its connection was lost.
`onListening` may run more than once for one connection.
PostgreSQL delivers a notification when its transaction commits, none of a transaction that rolls back, and one of identical notifications of a transaction, so treat a notification as a signal to read rather than as a record of each change.

The subscriptions of a driver share one connection outside its pool, in addition to the `max` connections of the pool, which the first subscription opens and the last one closes.
It needs a server session of its own: connect to PostgreSQL directly or through session pooling, not through transaction pooling, such as of PgBouncer.
Declare a subscription with `using` to close it at the end of its scope, such as of a test.
The driver keeps a subscription until you close it or the database: it retries a failed connection after a delay and listens again after a lost one, passing to `onError` the failures that it observes and an error that `onNotification` or `onListening` throws.
An open subscription keeps the process running; once the subscriptions or the database close, the process can exit, but two operations that the client cannot stop can still keep it running:

- postgres.js waits for the TLS handshake of a server that does not answer until its `connect_timeout`, with no limit when you disable it;
- Bun SQL waits for the first `LISTEN` of a closed subscription until the server answers or the database closes.

Name the channel as `pg_notify` takes it: `listen` quotes it, so `NOTIFY Jobs` without quotes, which PostgreSQL folds to `jobs`, does not reach a subscription of `Jobs`.
A channel takes at most 63 bytes, counting 4 for each character other than ASCII.

The `listen` of each driver differs as follows:

- postgres.js: the listening connection takes the options of your client, without its custom types, which it does not need.
  For a client of another copy of postgres.js than the one that kern-db imports, `listen` throws `ListenNotSupportedError`.
- node-postgres: the listening connection takes the options of your pool and its `Client`, and runs its `onConnect` hook, but the pool emits none of its events, such as `connect`, for it.
  For a pool with `verify`, `listen` throws `ListenNotSupportedError`.
- Bun SQL: Bun listens again after a lost connection by itself, so of the failures to connect and `LISTEN`, `onError` gets only those of the first `LISTEN` of a subscription.
