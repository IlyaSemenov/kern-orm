# Testing Migrations

To check that your migrations apply and roll back, call `verifyMigrations` with your `Db` and the migrations in a test:

```ts [src/migrations.test.ts]
import { verifyMigrations } from "kern-migrations/testing"

import { test } from "../test/helpers.ts"
import { db } from "./db.ts"
import { migrations } from "./migrations.ts"

test("migrations", { timeout: 60_000 }, () =>
  verifyMigrations(db, migrations, {
    tests: new URL("./migrations/", import.meta.url),
  }),
)
```

`verifyMigrations` applies the migrations one by one to an empty schema of its own.
For each migration that can be undone, it checks that rolling back restores the previous structure of the schema, such as that no index or `NOT NULL` of the migration is left, and then applies the migration again.
It applies a migration that [cannot be undone](#migrations-that-cannot-be-undone) without rolling it back.
For migrations that run [outside a transaction](./outside-transaction), also [verify those changes](#verify-changes-outside-a-transaction).
`tests` is the directory of your [migration tests](#check-how-a-migration-changes-data).

Without [`outsideTransaction`](#verify-changes-outside-a-transaction), it rolls back all its changes.
Call it in a [test transaction](../database/testing).
Give the test a longer timeout: verifying a long history takes seconds.

With Vitest, pass the migration tests that `import.meta.glob` finds:

```ts
test(
  "migrations",
  () =>
    verifyMigrations(db, migrations, {
      tests: import.meta.glob("./migrations/*.migration-test.ts"),
    }),
  60_000,
)
```

Since the migrations apply to another schema, create extensions in a schema of their own, as [Extensions](./helpers/extensions) describes, even when your application has one schema.

## Migrations that cannot be undone

`verifyMigrations` applies a migration that has an [irreversible step](./writing#sql-steps), such as one that adds a value to an enum type, and does not roll it back.
Its [migration tests](#check-how-a-migration-changes-data) can have `assertUp` or `assertUpError`, but not `assertDown`.
With [`outsideTransaction: true`](#verify-changes-outside-a-transaction), it also checks only the changes of `up`.

When a migration adds a value to an enum type that an earlier migration created, and later migrations use the value, such as in a default, call `verifyMigrations` in a [test that commits](../database/testing#tests-that-commit): in a test transaction, PostgreSQL rejects the value.
`assertUp` of the migration that adds the value cannot use it either.

## Verify changes outside a transaction

In a test transaction, `verifyMigrations` runs `up` and `down` rather than the changes of [`outsideTransaction`](./outside-transaction#your-own-changes-outside-a-transaction).
To also check the changes that production runs instead, call it with `outsideTransaction: true` in a [test that commits](../database/testing#tests-that-commit):

```ts
testWithCommits("migrations", { timeout: 60_000 }, () =>
  verifyMigrations(db, migrations, {
    tests: new URL("./migrations/", import.meta.url),
    outsideTransaction: true,
  }),
)
```

This call checks all that a call in a test transaction does, so it can replace that call.
It also checks that the changes outside a transaction of each migration give the same structure as `up` and `down` in a transaction, and that all of them can run again in their order after they succeed.
It does not make a change fail halfway, so check yourself what a failed attempt leaves.

It drops its schema at the end but keeps what the migrations change outside it.
A test that commits discards changes of its database, such as an extension, but a role stays on the server: verify migrations that create roles on a [temporary server](../database/testing#without-a-test-database).
[Migration tests](#check-how-a-migration-changes-data) still run the changes in a transaction.

## Check how a migration changes data

To check how a migration changes existing rows, write a migration test beside it, in a file named after the migration, such as `0003_add_form_slug.migration-test.ts`:

```ts [src/migrations/0003_add_form_slug.migration-test.ts]
import { expect } from "bun:test"

import { defineMigrationTest } from "kern-migrations/testing"
import * as t from "kern-orm/db/types" // "kern-db/types" without the ORM

export default defineMigrationTest("fills slugs from names", {
  setup: async database => {
    await database.query`INSERT INTO form (name, published) VALUES ('Customer Survey', false)`
  },
  assertUp: async database => {
    expect(await database.query`SELECT slug FROM form`.pluck(t.text)).toEqual(["customer-survey"])
  },
})
```

`setup` adds rows to the schema before the migration, and `assertUp` checks them after the migration applies.
To check them after the migration rolls back, pass `assertDown`; then the migration applies again.
Each callback receives the database of the migration, so write table names without a schema, as in migrations.
Each test starts from the schema before its migration, without the rows of other tests.

Do not import the tables of your application into a migration test: they describe the latest schema rather than the schema of the migration.

To check that a migration refuses some rows, such as a migration that adds a unique index, pass `assertUpError` instead of `assertUp` and `assertDown`.
The test fails unless the migration fails to apply, and `assertUpError` receives its `MigrationError`, with the error of PostgreSQL in `cause`:

```ts
export default defineMigrationTest("refuses forms whose slugs collide", {
  setup: async database => {
    await database.query`INSERT INTO form (name, published) VALUES ('Survey', false), ('SURVEY', false)`
  },
  assertUpError: error => {
    expect(error.message).toContain("could not create unique index")
  },
})
```

To write several tests of a migration, export an array of them, or write them in several files, such as `0003_add_form_slug.edge-cases.migration-test.ts`.

When you list the migrations with `import.meta.glob`, exclude their tests, as [List the migrations](./writing#list-the-migrations) shows.
