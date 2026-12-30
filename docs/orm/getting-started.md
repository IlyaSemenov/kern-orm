# Getting Started

## Install

::: code-group

```sh [npm]
npm install kern-orm postgres
```

```sh [pnpm]
pnpm add kern-orm postgres
```

```sh [bun]
bun add kern-orm postgres
```

:::

If your application uses [node-postgres](../database/drivers#node-postgres) or [Bun SQL](../database/drivers#bun-sql), see Drivers.

To create and change tables with migrations, also install `kern-migrations`; see [Migrations](../migrations/getting-started).

kern-orm runs on Node.js 24 or newer and Bun 1.4 or newer.
Use TypeScript 6.0 or newer, and keep `strict`, or at least `strictNullChecks`, enabled.

kern-orm supports postgres.js 4 (4.4.0 or newer).
If your application has an older version, update it too: your package manager may not warn about it.

By default, kern-orm writes SQL for PostgreSQL 19.
If your server runs PostgreSQL 17 or 18, [set `postgresVersion`](./postgresql-versions) when you create the database, or some queries may fail with a syntax error.

## Declare tables

kern-orm queries the tables that already exist in your database and does not create or alter them: create them with SQL, directly or in [migrations](../migrations/getting-started):

```sql
CREATE TABLE form (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  published boolean NOT NULL
);
```

Describe each table with `declareTable` and put the tables in a schema:

```ts [src/schema.ts]
import { declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"

export const form = declareTable("form", {
  id: t.uuid.primaryKey().hasDefault(),
  name: t.text,
  published: t.boolean,
})

export const schema = defineSchema({ form })
```

`hasDefault()` lets inserts omit the `id` that the database generates.

## Connect

Connect to PostgreSQL with the postgres.js driver and bind the schema to the database:

```ts [src/db.ts]
import { bindSchema, createDatabase } from "kern-orm"
import { postgresJsDriver } from "kern-orm/db/postgres-js"
import postgres from "postgres"

import { schema } from "./schema"

export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
})

export const db = bindSchema(schema, database)
```

Close the database with `database.close()` when the application stops; it waits for the running transactions on its connections to end.
For scripts that import `db`, see [Let scripts exit](../database/drivers#let-scripts-exit).

If you connect through a pooler such as PgBouncer, see [Connection poolers](../database/drivers#connection-poolers).

## Query

Import `db` wherever you query the database and start queries from its tables:

```ts
import { db } from "./db"

await db.form.insert({ name: "Survey", published: true })

const forms = await db.form.where({ published: true }).select("id", "name")
// forms: { id: string; name: string }[]
```

## Other ways to connect

In a script that creates its own database, declare it with `await using` to close it at the end of the scope:

```ts
await using database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
})
const db = bindSchema(schema, database)
```

When your application gets its database from dependency injection, pass a function that returns it, and each query of `db` runs on the database of its context:

```ts [src/db.ts]
// useDatabase() returns the database of the current context
export const db = bindSchema(schema, () => useDatabase())
```

See [Database of the current context](./schemas#database-of-the-current-context).

## Next steps

- [Tables](./tables): declare tables, their columns, and keys.
- [Views](./views): declare views.
- [Schemas and Relations](./schemas): bind a schema to a database, relate tables, and choose a PostgreSQL schema.
- [Multiple Schemas](./multiple-schemas): reuse tables across tenant schemas and a shared schema.
- [Types](./types): column types and nullable columns.
- [Custom Types](./custom-types): use a PostgreSQL type such as `ltree` in queries, and add operators to its expressions.
- [Queries](./queries/): select, filter, and sort records, load their related records, and insert, update, and delete them.
- [Related Records](./queries/relations): load the related records of each row in the same query.
- [Transactions](./transactions): run queries in a transaction without passing it around.
- [Logging](./logging): log each statement with its parameters and duration in development.
- [Testing](./testing): run tests in transactions that roll back.
- [Errors](./errors): statements that PostgreSQL rejects, lost connections, missing rows, and results that fail to decode.
