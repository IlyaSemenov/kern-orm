# @kern-orm/orchid-interop

Run existing Orchid ORM queries and new [kern-orm](https://github.com/IlyaSemenov/kern-orm) queries on one connection pool and in the same transactions, to move an application from Orchid ORM to kern-orm one function at a time.

The adapter is experimental: it supports Orchid ORM 1.x (1.79.3 or later) and postgres.js 4 (4.4.0 or later), and not every feature of Orchid ORM.

## Install

```sh
npm install @kern-orm/orchid-interop kern-orm orchid-orm postgres@4
```

To only run kern-db code in transactions of an existing Orchid instance, install `kern-db` instead of `kern-orm`.

## Usage

Choose the codecs by the entry point that your application imported `orchidORM` from:

- `orchid-orm/postgres-js`: `postgresJsCodecs()` of `@kern-orm/orchid-interop/codecs/postgres-js`.
- `orchid-orm/node-postgres`: `nodePostgresCodecs()` of `@kern-orm/orchid-interop/codecs/node-postgres`.

With the wrong codecs, queries can store and compare wrong JSON values without an error.

For example, in an application that used `orchid-orm/postgres-js`:

```ts
import { bindSchema } from "kern-orm"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { postgresJsCodecs } from "@kern-orm/orchid-interop/codecs/postgres-js"

import { UserTable } from "./legacy/user.table"
import { schema } from "./schema"

export const { database, createOrchid } = await createOrchidInterop({
  connection: { databaseURL: process.env.DATABASE_URL! },
  codecs: postgresJsCodecs(),
})
export const orchid = createOrchid({ user: UserTable })
export const db = bindSchema(schema, database)

await db.$transaction(async () => {
  const user = await orchid.user.create({ email })
  await db.profile.insert({ userId: user.id, name })
})
```

To run kern-orm code, such as migrations, in the transactions of an Orchid instance that you keep as it is, including its test transactions, call `runInOrchidTransaction`.

See [the documentation](https://ilyasemenov.github.io/kern-orm/orm/orchid-interop) for transactions, tests, and limitations, and [running kern-orm code in transactions of Orchid](https://ilyasemenov.github.io/kern-orm/orm/orchid-interop#run-kern-orm-code-in-transactions-of-orchid).
