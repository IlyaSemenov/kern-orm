# First Migration from a Dump

When your schema is too large to write the migration of [`adoptOrCreate`](./adopting) by hand, build it from a dump of the production schema.

Dump production rather than a development database, which may have leftovers of abandoned branches.

Exclude the tables of the previous migrator, and pass the dump to the `new` command of the [command line](./cli):

```sh
pg_dump "$PRODUCTION_URL" --schema-only --schema=public --no-owner --no-privileges \
  --encoding=UTF8 --exclude-table='knex_migrations*' > dump.sql
npm run db -- new create_schema --from-dump dump.sql
```

The `*` also excludes the sequences of these tables.
Use `pg_dump` of the major version of the server.

`new` writes the SQL of the dump to `0001_create_schema.sql`, and creates a migration that runs this file.
It removes the schema `public` from names, so that they resolve in the schema that the migration applies to; for a dump of another schema, pass its name with `--schema`.
It converts one schema and keeps the names of other schemas as they are.
If a view or a policy has a table alias named as the schema, check its SQL by hand.

Wrap its step in `adoptOrCreate`:

```ts [src/migrations/0001_create_schema.ts]
import { readFile } from "node:fs/promises"

import { adoptOrCreate, defineMigration } from "kern-migrations"

export default defineMigration(
  adoptOrCreate({
    migration: {
      up: async database => {
        const file = new URL("./0001_create_schema.sql", import.meta.url)
        await database.script(await readFile(file, "utf8"))
      },
      irreversible: true,
    },
    adopt: {
      when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
      up: "DROP TABLE knex_migrations, knex_migrations_lock",
    },
  }),
)
```

::: details When you bundle your migrations

A bundler does not copy the file that `readFile` reads, so import its text instead.
With Bun or esbuild:

```ts
import schemaSql from "./0001_create_schema.sql" with { type: "text" }
```

If TypeScript does not find the module, declare it in a `.d.ts` file:

```ts
declare module "*.sql" {
  const text: string
  export default text
}
```

With Vite, import `"./0001_create_schema.sql?raw"`, whose type `vite/client` declares.

Pass the text as `up: schemaSql`.

:::

`irreversible: true` makes `rollback` of this migration reject, so that it cannot drop your tables.

Write `adopt` for your migrator, as [Moving from Another Migrator](./adopting) describes, and add what the dump leaves out:

- [Extensions](#extensions).
- [Privileges](#privileges) of other roles.
- [Rows](#reference-data) that a new database needs.
- A step with `REFRESH MATERIALIZED VIEW` for each materialized view: the dump creates them unpopulated, and reading them fails.
- Tablespaces and table access methods other than the default ones, which `new` removes and the structure check does not compare.

## Extensions

Create the extensions in a step before the SQL of the dump:

```ts
migration: [
  createExtension("citext"),
  {
    up: async database => {
      // ...
    },
    irreversible: true,
  },
],
```

To find the extensions of production and their schemas, run `SELECT extname, extnamespace::regnamespace FROM pg_extension`.
For an extension installed in a different schema than the one that you migrate, pass [`schema`](./helpers/extensions), such as `createExtension("citext", { schema: "extensions" })`.

List their schemas in `searchPath`, even when it is `public`, so that [`verifyMigrations`](./testing) finds them on a database that already has them:

```ts [src/migrations.ts]
export const migrations = defineMigrations(
  import.meta.glob(["./migrations/*.ts", "!./migrations/*.migration-test.ts"]),
  { searchPath: ["public"] },
)
```

## Function bodies

`new` keeps function bodies that are strings, such as `AS $$ ... $$` of PL/pgSQL, as they are, since the [structure check](./adopting#structure-check) compares their text.
Such a body that names `public.form` works only when you migrate the schema `public`: in any other schema, such as that of a tenant, it still reads and changes `public.form`.
The structure check also runs the migration in another schema, so do not run such functions in the migration, such as by inserting rows into a table with such a trigger.
To apply the migrations to other schemas, remove the schema from such bodies in the next migration, with a [SQL step](./writing#sql-steps) of `CREATE OR REPLACE FUNCTION`.

The migration turns off the check of these bodies while it creates the schema, since the dump creates functions before the tables that they read, so [test them on a new database](#on-an-empty-database).

## Privileges

When production grants privileges to other roles, or revokes the default ones, `migrate` reports a difference with `GRANT`:

```
  - table form
  + table form GRANT {OWNER=arwdDxtm/OWNER,reader=r/OWNER}
```

If every environment has the role, add a step with the privileges after the SQL of the dump:

```ts
{
  up: `
    GRANT SELECT ON form TO reader;
    REVOKE EXECUTE ON FUNCTION delete_old_submissions() FROM PUBLIC;
  `,
  irreversible: true,
}
```

::: details When only some environments have the role

Accept the privileges that they add:

```ts
acceptDifference: difference =>
  difference.type === "changed" &&
  ["table", "view", "sequence"].includes(difference.object) &&
  difference.actual.startsWith(`${difference.expected} GRANT `),
```

Do not accept differences of functions and types this way: production may have revoked their default privileges from `PUBLIC`, which new databases would keep.

:::

The check does not compare the privileges of the schema itself, such as after `REVOKE USAGE ON SCHEMA public FROM PUBLIC`, or default privileges.
Set them where you create the database, rather than in the migration.

## Reference data

To add rows that a new database needs, such as a list of countries, add a step after the SQL of the dump:

```ts
{
  up: "INSERT INTO country (code, name) VALUES ('de', 'Germany'), ('fr', 'France')",
  irreversible: true,
}
```

An adopted database keeps its own rows, and the structure check does not compare them.

## Check the migration

Check both paths before the release: each finds mistakes that the other does not.

### On an empty database

Run [`verifyMigrations`](./testing) in a test, then `migrate` an empty database and run the tests of your application on it.
Make sure that they call every function and fire every trigger: PostgreSQL finds a missing table in a body only when the function runs.

### On a copy of the production schema

Copy the schema with its privileges, and the rows of the previous migrator, which `require` reads:

```sh
createdb adoption_check
pg_dump "$PRODUCTION_URL" --schema-only | psql -v ON_ERROR_STOP=1 adoption_check
pg_dump "$PRODUCTION_URL" --data-only --table=knex_migrations | psql -v ON_ERROR_STOP=1 adoption_check
```

Use the same major version of PostgreSQL as production, and create the roles that own the objects or have privileges first.
Then run `migrate` on the copy as the role that migrates production.
It adopts the schema or [lists the differences](./adopting#fix-or-accept-differences).

Repeat this check with a fresh copy just before the release, since the schema may change meanwhile.
