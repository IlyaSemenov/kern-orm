# Getting Started

::: warning
kern-db is in early development, and its API changes between minor versions.
:::

To run SQL statements with typed rows in transactions, such as in a runner of jobs, use `kern-db`.
kern-orm runs on it, so an application of kern-orm has it already: see [Getting Started with the ORM](../orm/getting-started) instead.

## Install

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

If your application uses [node-postgres](./drivers#node-postgres) or [Bun SQL](./drivers#bun-sql), see Drivers.

To create and change tables with migrations, also install `kern-migrations`; see [Migrations](../migrations/getting-started).

kern-db runs on Node.js 24 or newer and Bun 1.4 or newer.
Use TypeScript 6.0 or newer, and keep `strict`, or at least `strictNullChecks`, enabled.

kern-db is tested on PostgreSQL 18.

## Connect

Connect to PostgreSQL with the postgres.js driver:

```ts [src/database.ts]
import { createDatabase } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import postgres from "postgres"

export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
})
```

Close the database with `database.close()` when the application stops; it waits for the running transactions on its connections to end.
For scripts that import the database, see [Let scripts exit](./drivers#let-scripts-exit).

If you connect through a pooler such as PgBouncer, see [Connection poolers](./drivers#connection-poolers).

## Query

Run statements with `database.query`, and pass the types of `kern-db/types` to decode their rows:

```ts
import * as t from "kern-db/types"

import { database } from "./database"

const forms = await database.query`SELECT id, name FROM form WHERE published = ${true}`.select({
  id: t.uuid,
  name: t.text,
})
// forms: { id: string; name: string }[]
```

To run statements in a transaction, pass a callback to `database.transaction`: every statement in the callback joins the transaction, including statements in called functions.

```ts
await database.transaction(async () => {
  const id =
    await database.query`INSERT INTO form (name, published) VALUES (${"Survey"}, false) RETURNING id`.get(
      t.uuid,
    )
  await database.query`UPDATE form SET published = true WHERE id = ${id}`
})
```

## Next steps

- [Drivers](./drivers): the drivers for postgres.js, node-postgres, and Bun SQL.
- [SQL Queries and Scripts](./sql): SQL fragments, names known at runtime, JSON and arrays in statements, and scripts.
- [Types](./types): the values of the built-in types, and nullable and narrowed values.
- [Custom Types](./custom-types): use a PostgreSQL type that kern-db does not provide, such as `ltree` from an extension.
- [Transactions](./transactions): nest transactions, join the current one, and set the isolation level and the search path.
- [Locks](./locks): lock rows, take advisory locks, and limit how long a statement waits for a lock.
- [Sessions](./sessions): run statements outside a transaction on one connection, and keep a session open.
- [Logging](./logging): log each statement with its parameters and duration in development.
- [Testing](./testing): run each test in a transaction that rolls back.
- [Errors](./errors): statements that PostgreSQL rejects, lost connections, missing rows, and results that fail to decode.
