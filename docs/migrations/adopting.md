# Moving from Another Migrator

To switch to kern-migrations from another migrator, write a first migration that builds your existing schema, and export it wrapped in `adoptOrCreate`.

This works for any migrator, since kern-migrations looks only at the resulting database.
The next sections explain `adoptOrCreate` with Knex as an example.
For the tables and naming conventions of your migrator, see [Migrator-specific notes](#migrator-specific-notes).

```ts [src/migrations/0001_create_schema.ts]
import { adoptOrCreate, createIndex, createTable, defineMigration } from "kern-migrations"

const migration = defineMigration([
  createTable("form", {
    id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
    name: "text NOT NULL",
  }),
  createIndex("form", ["name"], { name: "form_name_index" }),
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

Before you deploy it, apply all migrations of the previous migrator, and remove that migrator from your deployment.

When `migrate` runs on a database for the first time, `adopt.when` decides:

- `false`, such as on a new database: it runs `migration`.
- `true`: it runs `adopt.up`, if you pass it, checks that the schema has the structure that `migration` builds, and records `0001_create_schema` as applied.

`when` is a query of one boolean, and `up` is a SQL script; each can also be a function that receives the [database of the migration](./writing#code-in-a-migration).

In this example, `up` drops the tables in which Knex records its migrations.
If something may still run the previous migrator, such as the previous version of your application during a [rolling update](#rolling-updates), keep its tables: without them, it may try to reapply migrations or refuse to run.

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

## Check the last migration

The structure check does not notice a skipped migration of the previous migrator that changed only rows.
To reject a database without the last migration, look for it in a `when` function:

```ts
import * as t from "kern-orm/db/types"

// ...
adopt: {
  when: async database => {
    const exists = await database.query`
      SELECT to_regclass('knex_migrations') IS NOT NULL
    `.get(t.boolean)
    if (!exists) {
      return false
    }
    const upToDate = await database.query`
      SELECT EXISTS (SELECT FROM knex_migrations WHERE name = '20250314_add_form_slug.js')
    `.get(t.boolean)
    if (!upToDate) {
      throw new Error("Apply all migrations of the previous migrator first")
    }
    return true
  },
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
},
```

Without the ORM, import the types from `kern-db/types`.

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

## Return to the previous migrator

kern-migrations has no command that returns a database to the previous migrator, so back up the database before the move.
Do not use `rollback` for this: rolling back the first migration does not undo the adoption, but runs the `down` of `migration`, which can drop everything that `migration` creates, with all the data.

## Migrator-specific notes

Migrators record migrations in different tables, and give different names to indexes and constraints.
Without a name, `createIndex` and PostgreSQL choose names such as `form_name_idx`, `form_name_key`, and `field_form_id_fkey`.
Where your schema has other names, write them in `migration`: pass `name` to `createIndex`, and write `CONSTRAINT <name>` before `UNIQUE` or `REFERENCES`.
To see the names, run `pg_dump --schema-only`.

The sections below assume the default settings of each migrator.

### Alembic

```ts
adopt: {
  when: "SELECT to_regclass('alembic_version') IS NOT NULL",
  up: "DROP TABLE alembic_version",
},
```

`alembic_version` has only the current revisions, in `version_num`: compare them with the heads of your history to [check the last migration](#check-the-last-migration).

### Django

```ts
adopt: {
  when: "SELECT to_regclass('django_migrations') IS NOT NULL",
  up: "DROP TABLE django_migrations",
},
```

Django adds a hash to the names of foreign keys and indexes, such as `form_field_form_id_a12a4514`, and can create another index, with the suffix `_like`, for a unique or indexed `CharField` or `TextField`.

Django apps have tables too, such as `auth_user` and `django_session`.
Add those that you keep to `migration`, and drop the others in `up`.

If Django keeps running on the database, such as for its admin site, [accept](#fix-or-accept-differences) `django_migrations` and the tables of Django apps instead of dropping them.
Set `managed = False` in your models, so that Django does not create migrations that change their tables.

### Drizzle ORM

```ts
adopt: {
  when: "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL",
  up: "DROP TABLE drizzle.__drizzle_migrations",
},
```

The name of a foreign key includes the table and the columns that it references, such as `field_form_id_form_id_fkey`, or `field_form_id_form_id_fk` before Drizzle 1.0.

### Flyway

```ts
adopt: {
  when: "SELECT to_regclass('flyway_schema_history') IS NOT NULL",
  up: "DROP TABLE flyway_schema_history",
},
```

Add the objects of repeatable migrations, such as views and functions, to `migration`, and change them in new migrations from then on.

### golang-migrate

```ts
adopt: {
  when: "SELECT to_regclass('schema_migrations') IS NOT NULL",
  up: "DROP TABLE schema_migrations",
},
```

After a failed migration, `schema_migrations` has `true` in `dirty`: fix such a database before you move it.

### Knex

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
},
```

Names end with the kind of the object: `form_name_index`, `form_name_unique`, and `field_form_id_foreign`.

### Kysely

```ts
adopt: {
  when: "SELECT to_regclass('kysely_migration') IS NOT NULL",
  up: "DROP TABLE kysely_migration, kysely_migration_lock",
},
```

### node-pg-migrate

```ts
adopt: {
  when: "SELECT to_regclass('pgmigrations') IS NOT NULL",
  up: "DROP TABLE pgmigrations",
},
```

Indexes have names such as `form_name_index`, or `form_name_unique_index` for a unique one.

### Prisma ORM

```ts
adopt: {
  when: "SELECT to_regclass('_prisma_migrations') IS NOT NULL",
  up: "DROP TABLE _prisma_migrations",
},
```

For `@unique`, Prisma creates a unique index with the name of a constraint, such as `form_name_key`, so use `createIndex` with `unique: true` and this name.

### Rails

```ts
adopt: {
  when: "SELECT to_regclass('ar_internal_metadata') IS NOT NULL",
  up: "DROP TABLE schema_migrations, ar_internal_metadata",
},
```

Indexes have names such as `index_forms_on_name`, and foreign keys have a hash, such as `fk_rails_e74ce85cbc`.
`add_index` with `unique: true` creates a unique index rather than a constraint.

### rake-db

```ts
adopt: {
  when: `SELECT to_regclass('"schemaMigrations"') IS NOT NULL`,
  up: `DROP TABLE "schemaMigrations"`,
},
```

For a column with `unique()`, rake-db creates a unique index rather than a constraint, so use `createIndex` with `unique: true`.

If you use recurrent migrations, apply them to every database with the `up` or `recurrent` command before you deploy: the `migrate` function of rake-db does not run them.
Add the functions, triggers, and other objects that they create to `migration`.

To move the queries of Orchid ORM as well, see [Orchid ORM Interop](../orm/orchid-interop).

### Sequelize

```ts
adopt: {
  when: `SELECT to_regclass('"SequelizeMeta"') IS NOT NULL`,
  up: `DROP TABLE "SequelizeMeta"`,
},
```

`addIndex` names an index by its table and columns, without a suffix, such as `form_name`.

### TypeORM

```ts
adopt: {
  when: "SELECT to_regclass('migrations') IS NOT NULL",
  up: "DROP TABLE migrations",
},
```

Primary keys, unique constraints, foreign keys, and indexes have hashed names with the prefixes `PK_`, `UQ_`, `FK_`, and `IDX_`.

For view entities and generated columns, TypeORM may also create the table `typeorm_metadata`: if you have it, drop it in `up` too.
