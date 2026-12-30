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

For a large schema, [create the first migration from a dump](./adopting-from-a-dump) instead of writing it by hand.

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
To reject a database without the last migration, look for it in `require`:

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM knex_migrations WHERE name = '20250314_add_form_slug.js')",
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
},
```

`migrate` checks `require` after `when` returns `true` and before it runs `up`.
When `require` returns `false`, `migrate` fails and leaves the database unchanged.

If the previous migrator can skip a migration or apply it out of order, check every migration that a database may lack.

Like `when`, `require` can also be a function, which may throw an error with your own message.
In both, name any schema other than the one that you migrate, such as `shared.knex_migrations`, even when `searchPath` lists it.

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
In `require`, write your own [last migration](#check-the-last-migration).

### Alembic

```ts
adopt: {
  when: "SELECT to_regclass('alembic_version') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM alembic_version WHERE version_num = 'ae1027a6acf5')",
  up: "DROP TABLE alembic_version",
},
```

`alembic_version` has only the current revisions: if your history has several heads, check each of them in `require`.

### Django

```ts
adopt: {
  when: "SELECT to_regclass('django_migrations') IS NOT NULL",
  require: `
    SELECT EXISTS (
      SELECT FROM django_migrations
      WHERE app = 'forms' AND name = '0002_add_form_slug'
    )
  `,
  up: "DROP TABLE django_migrations",
},
```

Each Django app has migrations of its own: check the last one of each of your apps in `require`.

Django adds a hash to the names of foreign keys and indexes, such as `form_field_form_id_a12a4514`, and can create another index, with the suffix `_like`, for a unique or indexed `CharField` or `TextField`.

Django apps have tables too, such as `auth_user` and `django_session`.
Add those that you keep to `migration`, and drop the others in `up`.

If Django keeps running on the database, such as for its admin site, [accept](#fix-or-accept-differences) `django_migrations` and the tables of Django apps instead of dropping them.
Set `managed = False` in your models, so that Django does not create migrations that change their tables.

### Drizzle ORM

```ts
adopt: {
  when: "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL",
  require: `
    SELECT EXISTS (
      SELECT FROM drizzle.__drizzle_migrations
      WHERE created_at = 1741953600000
    )
  `,
  up: "DROP TABLE drizzle.__drizzle_migrations",
},
```

`created_at` is `when` of the last migration in `meta/_journal.json`.
Since Drizzle 1.0, compare `name` with the name of its folder instead, such as `20250314120000_add_form_slug`.

The name of a foreign key includes the table and the columns that it references, such as `field_form_id_form_id_fk`, or `field_form_id_form_id_fkey` since Drizzle 1.0.

### Flyway

```ts
adopt: {
  when: "SELECT to_regclass('flyway_schema_history') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM flyway_schema_history WHERE version = '42' AND success)",
  up: "DROP TABLE flyway_schema_history",
},
```

If you undo migrations, check that the row of the version with the highest `installed_rank` is a successful migration rather than an undo: an undo keeps the row of the migration and adds one with the type `UNDO_SQL`.

If repeatable migrations load reference data, check that their latest changes are applied too.

Add the objects of repeatable migrations, such as views and functions, to `migration`, and change them in new migrations from then on.

### golang-migrate

```ts
adopt: {
  when: "SELECT to_regclass('schema_migrations') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM schema_migrations WHERE version = 42 AND NOT dirty)",
  up: "DROP TABLE schema_migrations",
},
```

### Knex

```ts
adopt: {
  when: "SELECT to_regclass('knex_migrations') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM knex_migrations WHERE name = '20250314_add_form_slug.js')",
  up: "DROP TABLE knex_migrations, knex_migrations_lock",
},
```

Names end with the kind of the object: `form_name_index`, `form_name_unique`, and `field_form_id_foreign`.

### Kysely

```ts
adopt: {
  when: "SELECT to_regclass('kysely_migration') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM kysely_migration WHERE name = '20250314_add_form_slug')",
  up: "DROP TABLE kysely_migration, kysely_migration_lock",
},
```

### node-pg-migrate

```ts
adopt: {
  when: "SELECT to_regclass('pgmigrations') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM pgmigrations WHERE name = '1741910400000_add-form-slug')",
  up: "DROP TABLE pgmigrations",
},
```

Indexes have names such as `form_name_index`, or `form_name_unique_index` for a unique one.

### Prisma ORM

```ts
adopt: {
  when: "SELECT to_regclass('_prisma_migrations') IS NOT NULL",
  require: `
    SELECT EXISTS (
      SELECT FROM _prisma_migrations
      WHERE migration_name = '20250314120000_add_form_slug' AND finished_at IS NOT NULL
    )
  `,
  up: "DROP TABLE _prisma_migrations",
},
```

For `@unique`, Prisma creates a unique index with the name of a constraint, such as `form_name_key`, so use `createIndex` with `unique: true` and this name.

### Rails

```ts
adopt: {
  when: "SELECT to_regclass('ar_internal_metadata') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM schema_migrations WHERE version = '20250314120000')",
  up: "DROP TABLE schema_migrations, ar_internal_metadata",
},
```

Indexes have names such as `index_forms_on_name`, and foreign keys have a hash, such as `fk_rails_e74ce85cbc`.
`add_index` with `unique: true` creates a unique index rather than a constraint.

### rake-db

```ts
adopt: {
  when: `SELECT to_regclass('"schemaMigrations"') IS NOT NULL`,
  require: `SELECT EXISTS (SELECT FROM "schemaMigrations" WHERE version = '0042')`,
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
  require: `SELECT EXISTS (SELECT FROM "SequelizeMeta" WHERE name = '20250314120000-add-form-slug.js')`,
  up: `DROP TABLE "SequelizeMeta"`,
},
```

`addIndex` names an index by its table and columns, without a suffix, such as `form_name`.

### South

South is the migrator of projects on Django before 1.7.

```ts
adopt: {
  when: "SELECT to_regclass('south_migrationhistory') IS NOT NULL",
  require: `
    SELECT count(DISTINCT app_name) = 2 FROM south_migrationhistory
    WHERE (app_name, migration) IN (
      ('accounts', '0001_initial'),
      ('forms', '0002_add_form_slug')
    )
  `,
  up: "DROP TABLE south_migrationhistory",
},
```

In `require`, list the last migration of each of your apps, and compare the count with the number of apps.

Indexes have names such as `form_name`, and foreign keys have a hash, such as `form_id_refs_id_a12a4514`.
An indexed or unique `CharField` or `TextField` also has an index such as `form_name_like`.

Only the commands of South read `south_migrationhistory`, so you can drop it even if Django keeps running on the database without them.
Handle the tables of Django apps as for [Django](#django).

### TypeORM

```ts
adopt: {
  when: "SELECT to_regclass('migrations') IS NOT NULL",
  require: "SELECT EXISTS (SELECT FROM migrations WHERE name = 'AddFormSlug1741910400000')",
  up: "DROP TABLE migrations",
},
```

Primary keys, unique constraints, foreign keys, and indexes have hashed names with the prefixes `PK_`, `UQ_`, `FK_`, and `IDX_`.

For view entities and generated columns, TypeORM may also create the table `typeorm_metadata`: if you have it, drop it in `up` too.
