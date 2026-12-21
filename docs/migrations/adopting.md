# Moving from Another Migrator

To switch from another migrator, such as Knex or Django, to kern-migrations, write a first migration that builds your existing schema, and export it wrapped in `adoptOrCreate`:

```ts [src/migrations/0001_create_schema.ts]
import { adoptOrCreate, createIndex, createTable, defineMigration } from "kern-migrations"

const migration = defineMigration([
  createTable("form", {
    id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
    name: "text NOT NULL",
  }),
  createIndex("form", ["name"]),
])

export default defineMigration(
  adoptOrCreate({
    migration,
    adopt: {
      when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
      up: "DROP TABLE knex_migrations, knex_migrations_lock",
    },
  }),
)
```

Before you deploy it, apply all migrations of the previous migrator.

When `migrate` runs on a database for the first time, `adopt.when` decides:

- `false`, such as on a new database: it runs `migration`.
- `true`: it runs `adopt.up`, if you pass it, checks that the schema has the structure that `migration` builds, and records `0001_create_schema` as applied.

`when` is a query of one boolean, and `up` is a SQL script; each can also be a function that receives the [database of the migration](./writing#code-in-a-migration).

In this example, `up` drops the tables in which Knex records its migrations.
If a version of your application that runs Knex may start again, such as during a [rolling update](#rolling-updates), keep the tables: without them, Knex would reapply all its migrations.

## Structure check

When the structures differ, such as after a change made by hand, `migrate` fails with the differences and leaves the database unchanged:

```
Migration 0001_create_schema cannot adopt schema public: its structure differs from the one that the migration builds (- migration, + schema):
  - column form.name text NOT NULL
  + column form.name text
```

[Fix or accept the differences](#fix-or-accept-differences), and run `migrate` again.
Change `migration` only while no database has applied it.

For the check, `migrate` runs `migration` in a temporary schema of the same database and rolls it back.
In its SQL, write names without a schema, such as `form` rather than `public.form`, and connect as the role that owns the tables and may create schemas in the database.

To skip the check, set `checkStructure` to `false`:

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
  checkStructure: false,
},
```

`migrate` then does not tell you about a difference, which may break a later migration or a query.

## Fix or accept differences

When you know how existing databases differ, fix them in `adopt.up`:

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  up: `
    DROP TABLE knex_migrations, knex_migrations_lock;
    DROP TABLE IF EXISTS form_backup;
    ALTER TABLE form ALTER COLUMN name SET NOT NULL;
  `,
},
```

To keep objects that the application does not use, such as a view for reports or an extra column without `NOT NULL`, accept them:

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
  acceptDifference: difference =>
    difference.type === "unexpected" &&
    (difference.object === "view" ||
      (difference.object === "column" && !difference.actual.includes("NOT NULL"))),
},
```

See [the fields of a difference](./structure#accept-differences).
The check compares the [objects of the database](./structure), except the schema itself and the table of versions of this history.

Make sure that later migrations apply with the differences that you accept.
For example, PostgreSQL does not drop a column that a view reads, or add a column whose name the table already has.

## Rolling updates

During a rolling update, a server with the previous version of your application may start after `migrate` and run the previous migrator.
In that case, accept its tables as differences instead of dropping them:

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  acceptDifference: difference =>
    difference.type === "unexpected" &&
    difference.object === "table" &&
    ["knex_migrations", "knex_migrations_lock"].includes(difference.name),
},
```

Drop them in the next deployment, when no server runs the previous migrator any more.
New databases do not have them, so use `IF EXISTS`:

```ts [src/migrations/0002_drop_knex_migrations.ts]
import { defineMigration } from "kern-migrations"

export default defineMigration({
  up: "DROP TABLE IF EXISTS knex_migrations, knex_migrations_lock",
})
```
