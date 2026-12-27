# Migrations in a Package

Ship migrations with your package so that applications can create and update the tables it needs.
For example, a form builder package can ship migrations for its tables `form` and `form_field`.

## Define the migrations

Put each migration in its own module, as in an application:

```ts [src/migrations/0001_create_form.ts]
import { createTable, defineMigration } from "kern-migrations"

export default defineMigration([
  createTable("form", {
    id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
    name: "text NOT NULL",
  }),
  createTable("form_field", {
    id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
    form_id: "uuid NOT NULL REFERENCES form",
    label: "text NOT NULL",
  }),
])
```

List the modules by name in `defineMigrations`, and give the package its own table of applied migrations:

```ts [src/migrations.ts]
import { defineMigrations } from "kern-migrations"

export const formMigrations = defineMigrations(
  {
    "0001_create_form": () => import("./migrations/0001_create_form.ts"),
    "0002_add_form_field_position": () => import("./migrations/0002_add_form_field_position.ts"),
  },
  { tableName: "form_builder_migration" },
)
```

A bundler of packages, such as tsdown, puts each module into a chunk of its own, which loads only when its migration applies or rolls back.

The package and the application record their applied migrations in separate tables of each schema, so number the migrations of the package from `0001`, independently of the application.

Keep released migrations unchanged, so that existing and new installations build the same tables, and add a migration for each further change.

Test the migrations with [`verifyMigrations`](./testing).

## Apply the migrations

Export a function that applies the migrations to the `Db`, database, or driver of the application:

```ts [src/migrate.ts]
import type { MigrationTarget, MigrationTargetOptions } from "kern-migrations"
import { migrate } from "kern-migrations"

import { formMigrations } from "./migrations"

export async function migrateFormBuilder(
  target: MigrationTarget,
  options?: MigrationTargetOptions,
) {
  await migrate(target, formMigrations, options)
}
```

The application calls it before its own migrations, such as when it starts:

```ts
import { migrateFormBuilder } from "@acme/form-builder"
import { migrate } from "kern-migrations"

await migrateFormBuilder(db)
await migrate(db, migrations)
```

By default, the tables of the package are created in the schema of the `Db`, beside the tables of the application.
For a `Db` without a schema, a database, or a driver, that is `current_schema()`.
To keep them in a schema of their own, the application passes it as `schemaName`:

```ts
await migrateFormBuilder(db, { schemaName: "form_builder" })
```

With a [PostgreSQL schema per tenant](./applying#tenants), the application applies the migrations of the package to the schema of each tenant, beside the migrations of the tenant.

When the application passes a driver, `migrate` leaves it open.

Add `kern-migrations` to `dependencies` of your package.
Your package then runs its migrations with the version that it requires, whichever version the application uses for its own migrations.

To check the target that the application passes before your package does anything else with it, call `isMigrationTarget`.

### Let the application run `migrate`

To let the application call `migrate` or `rollback` itself, export `formMigrations`:

```ts
import { formMigrations } from "@acme/form-builder"
import { migrate } from "kern-migrations"

await migrate(db, formMigrations)
```

The application then runs them with its own version of `kern-migrations`, so ask its authors to use a version in the range that your package requires.

## Run statements of your own

When your package also runs statements of its own on the `Db`, database, or driver that the application passes for its migrations, get the database with `getTargetDatabase`, and pass the schema of the tables as `searchPath` of a transaction:

```ts [src/delete-form.ts]
import type { MigrationTarget } from "kern-migrations"
import { getTargetDatabase } from "kern-migrations"

export async function deleteForm(target: MigrationTarget, schemaName: string, formId: string) {
  const database = getTargetDatabase(target)
  await database.transaction(
    async () => {
      await database.query`DELETE FROM form_field WHERE form_id = ${formId}`
      await database.query`DELETE FROM form WHERE id = ${formId}`
    },
    // With pg_temp last, a temporary table of the application does not take the place of a table of the package.
    { searchPath: [schemaName, "pg_temp"] },
  )
}
```

The function takes `schemaName` from the application, since `getTargetDatabase` gives the database alone and does not apply the schema of a `Db` to the statements.

For a `Db` or a database, `getTargetDatabase` returns the database of the application, so the statements join its current transaction, if any.
For a driver, it creates a new database over the driver, whose statements run outside the transactions of any database of the application.
Do not close a database over a driver, since closing it closes the driver of the application.
