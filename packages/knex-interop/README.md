# @kern-orm/knex-interop

Run existing Knex and Objection.js queries and new [kern-orm](https://github.com/IlyaSemenov/kern-orm) queries on one connection pool and in the same transactions, to move an application from Knex or Objection.js to kern-orm one function at a time.
It also works together with [`@kern-orm/orchid-interop`](https://github.com/IlyaSemenov/kern-orm/tree/main/packages/orchid-interop), so that the queries of Orchid ORM share the same transactions.

The adapter is experimental: it supports Knex 2.5.1 and later releases of Knex 2, and Knex 3 from 3.0.1, and not every feature of Knex.

## Install

```sh
npm install @kern-orm/knex-interop kern-orm pg
```

## Usage

```ts
import { createKnexInterop } from "@kern-orm/knex-interop"
import { bindSchema } from "kern-orm"
import { createDatabase } from "kern-orm/db"
import { nodePostgresDriver } from "kern-orm/db/node-postgres"
import { Model } from "objection"
import { Pool } from "pg"

import { Form } from "./legacy/form.model"
import { schema } from "./schema"

const database = createDatabase({
  driver: nodePostgresDriver(new Pool({ connectionString: process.env.DATABASE_URL })),
})
export const db = bindSchema(schema, database)

export const knex = createKnexInterop(database)
Model.knex(knex)

await db.$transaction(async () => {
  const form = await Form.query().insert({ name: "Survey", published: false })
  await db.field.insert({ formId: form.id, position: 1, label: "Name" })
})
```

See [the documentation](https://ilyasemenov.github.io/kern-orm/orm/knex-interop) for transactions, tests, and limitations.
