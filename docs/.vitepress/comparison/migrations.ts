// The matrix of docs/migrations/comparison.md: kern-migrations against other migrators of PostgreSQL schemas for TypeScript.
// Each status of another project rests on a record of comparison/, which the row links, or on the item of backlog/ of a feature that kern-migrations lacks, and the cell links its source.

import { defineMatrix } from "vitepress-comparison"

import { version } from "../../../packages/migrations/package.json"

import { backlog, research } from "./links"

const drizzle = "https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6"
const kysely = "https://github.com/kysely-org/kysely/blob/v0.29.8"
const prismaClient = "https://github.com/prisma/prisma/blob/7.10.1"
const prismaEngines = "https://github.com/prisma/prisma-engines/blob/7.10.1"
const prismaDocsRoot =
  "https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs"
const prismaDocs = `${prismaDocsRoot}/orm/v7`
const prismaSquashing = `${prismaDocs}/prisma-migrate/workflows/squashing-migrations.mdx#L72-L116`
const orchid =
  "https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd"
const nodePgMigrate = "https://github.com/salsita/node-pg-migrate/blob/v9.0.0"
const rakeDbTesting = "https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0"

export const migrationsMatrix = defineMatrix({
  projects: [
    { id: "kern", name: "kern-migrations", version },
    {
      id: "drizzle",
      name: "Drizzle ORM",
      version: "1.0.0-rc.6",
      url: "https://orm.drizzle.team/docs/kit-overview",
    },
    { id: "kysely", name: "Kysely", version: "0.29.8", url: "https://kysely.dev/docs/migrations" },
    { id: "prisma", name: "Prisma ORM", version: "7.10.1", url: "https://www.prisma.io/migrate" },
    {
      id: "rakeDb",
      name: "rake-db",
      version: "2.37.48",
      url: "https://orchid-orm.netlify.app/guide/migration-setup-and-overview",
    },
    {
      id: "nodePgMigrate",
      name: "node-pg-migrate",
      version: "9.0.0",
      url: "https://salsita.github.io/node-pg-migrate/",
    },
  ],
  groups: [
    {
      id: "writing",
      title: "Writing migrations",
      features: [
        {
          id: "sql-steps",
          title: "SQL migrations",
          description:
            "Write a migration, or a step of it, as SQL that applies the change and SQL that undoes it.",
          research: research("migrations.md#sql-of-a-migration"),
          cells: {
            kern: { status: "supported", href: "/migrations/writing#sql-steps" },
            drizzle: {
              status: "limited",
              note: "A migration is a file of SQL without a rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L50-L67`,
            },
            kysely: {
              status: "supported",
              note: "The `up` and `down` functions of a migration run SQL with `sql` templates.",
              href: `${kysely}/src/raw-builder/sql.ts#L72-L80`,
            },
            prisma: {
              status: "limited",
              note: "A migration is a file of SQL without a rollback; after a failed migration, you can run SQL that undoes its changes of the schema, which `migrate diff` generates, with `db execute`.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx#L9-L11`,
            },
            rakeDb: {
              status: "supported",
              note: "`db.query` in `change`, which checks `up` for the direction.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L10-L22`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`pgm.sql` in `up` and `down`.",
              href: `${nodePgMigrate}/docs/src/migrations/misc.md#L3-L16`,
            },
          },
        },
        {
          id: "sql-files",
          title: "Migrations in SQL files",
          description: "Keep each migration in files of SQL, rather than in a module of code.",
          research: research("migrations.md#sql-of-a-migration"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL as steps of a migration module.",
              href: "/migrations/writing#sql-steps",
            },
            drizzle: {
              status: "supported",
              note: "A migration is a folder with `migration.sql`, without a rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L50-L67`,
            },
            kysely: {
              status: "limited",
              note: "Its `FileMigrationProvider` loads modules of code, and a `MigrationProvider` of your own can read other files.",
              href: `${kysely}/site/docs/migrations.mdx#L50-L52`,
            },
            prisma: {
              status: "supported",
              note: "A migration is a folder with `migration.sql`, without a rollback.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/migration-histories.mdx#L9-L11`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It rejects migration files other than `.ts`, `.js`, and `.mjs`.",
              href: `${orchid}/packages/rake-db/src/migration/migrations-set.ts#L242-L250`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "A SQL file with `-- Up Migration` and `-- Down Migration` sections, or, with the loader `sql`, files `.up.sql` and `.down.sql`.",
              href: `${nodePgMigrate}/docs/src/migration-loading-strategies.md#L28-L49`,
            },
          },
        },
        {
          id: "code-steps",
          title: "Code in migrations",
          description: "Run code in a migration, such as to compute new values from existing rows.",
          research: research("migrations.md#code-in-a-migration"),
          cells: {
            kern: { status: "supported", href: "/migrations/writing#code-in-a-migration" },
            drizzle: {
              status: "unsupported",
              note: "`migrate` runs the SQL of `migration.sql` alone.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228`,
            },
            kysely: {
              status: "supported",
              note: "The `up` and `down` functions of a migration take a `Kysely` instance.",
              href: `${kysely}/site/docs/migrations.mdx#L24-L28`,
            },
            prisma: {
              status: "unsupported",
              note: "Its guide shows how to run a separate script that uses Prisma Client between two migrations.",
              href: `${prismaDocsRoot}/guides/v7/database/data-migration.mdx#L130-L190`,
            },
            rakeDb: {
              status: "supported",
              note: "`change` takes `db`, a query builder with `db.query`.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L48-L80`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`pgm.db.query` runs at once, even when an operation of `pgm` called earlier is still queued; queued operations run after `up` returns. Without `singleTransaction`, these queries run outside a transaction.",
              href: `${nodePgMigrate}/src/migration.ts#L339-L378`,
            },
          },
        },
        {
          id: "steps-without-rollback",
          title: "Irreversible steps skipped on rollback",
          description:
            "Leave out the rollback of a step that cannot be undone, such as a change of data, so that rolling back the migration skips it and undoes its other steps.",
          research: research("migrations.md#steps-without-a-rollback"),
          cells: {
            kern: { status: "supported", href: "/migrations/writing#sql-steps" },
            drizzle: {
              status: "unsupported",
              note: "A migration has no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L50-L67`,
            },
            kysely: {
              status: "limited",
              note: "Leave the step out of the `down` function that you write; a migration without `down` is skipped on rollback and stays recorded as executed.",
              href: `${kysely}/src/migration/migrator.ts#L694-L720`,
            },
            prisma: {
              status: "unsupported",
              note: "A migration is a file of SQL without a rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx#L21-L22`,
            },
            rakeDb: {
              status: "supported",
              note: "A statement that `change` runs only when `up` is true.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L55-L80`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "Leave the step out of the `down` function that you write; without `down`, rolling back reverses the operations of `up`, and rejects `pgm.sql`, which has no reverse.",
              href: `${nodePgMigrate}/src/migrationBuilder.ts#L834-L852`,
            },
          },
        },
        {
          id: "custom-helpers",
          title: "Custom migration helpers",
          description:
            "Write helpers that build a step with its rollback, and combine or invert steps, to reuse a change in several migrations.",
          research: research("migrations.md#helpers-of-steps"),
          cells: {
            kern: { status: "supported", href: "/migrations/custom-helpers" },
            drizzle: {
              status: "unsupported",
              note: "A migration is a file of SQL without a rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "A migration is an object of an `up` function and an optional `down` function, which a function of your own can build; nothing combines or inverts them.",
              href: `${kysely}/src/migration/migrator.ts#L16-L26`,
            },
            prisma: {
              status: "unsupported",
              note: "A migration is a file of SQL without a rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx#L17-L26`,
            },
            rakeDb: {
              status: "limited",
              note: "In `change`, reversible methods of `db`, such as `createTable`, run their inverse on rollback, and a function of your own checks `up` for other statements; the calls of a `change` roll back in their order rather than in reverse.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L10-L22`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "A function that calls operations of `pgm` rolls back with a migration without `down`, by their reverses; `pgm.sql` has none, and nothing gives the inverse of a helper as a step among other operations.",
              href: `${nodePgMigrate}/docs/src/migrations/index.md#L52-L58`,
            },
          },
        },
        {
          id: "generated-migrations",
          title: "Migrations generated from tables",
          description: "Generate a migration from the changes of the table definitions.",
          research: research("migrations.md#generating-migrations-and-tables"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write migrations with schema helpers, SQL, or TypeScript.",
              href: "/migrations/writing",
            },
            drizzle: {
              status: "supported",
              note: "`drizzle-kit generate` generates a migration from the difference of the tables and the snapshots of the migrations.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/generate-postgres.ts#L43-L111`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` applies migrations written by hand.",
              href: `${kysely}/site/docs/migrations.mdx`,
            },
            prisma: {
              status: "supported",
              note: "`prisma migrate dev` generates SQL migrations from the models.",
              href: "https://www.prisma.io/docs/cli/v7/migrate/dev",
            },
            rakeDb: {
              status: "supported",
              note: "`db g` generates migrations from the tables of Orchid ORM.",
              href: `${orchid}/docs/src/guide/generate-migrations.md`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`create` writes a migration from a template.",
              href: `${nodePgMigrate}/docs/src/cli.md#L64-L66`,
            },
          },
        },
        {
          id: "pushed-tables",
          title: "Tables pushed to the database without migrations",
          description:
            "Apply the changes of the table definitions to a database directly, without a migration, such as while prototyping.",
          research: research("migrations.md#tables-pushed-to-the-database"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write migrations with schema helpers, SQL, or TypeScript.",
              href: "/migrations/writing",
            },
            drizzle: {
              status: "supported",
              note: "`drizzle-kit push`.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/push-postgres.ts#L122-L185`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` applies migrations written by hand.",
              href: `${kysely}/site/docs/migrations.mdx#L24-L28`,
            },
            prisma: {
              status: "supported",
              note: "`prisma db push`.",
              href: `${prismaDocs}/prisma-migrate/workflows/prototyping-your-schema.mdx#L9-L20`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Its commands apply migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "Its commands apply migrations.",
              href: `${nodePgMigrate}/docs/src/cli.md#L62-L72`,
            },
          },
        },
        {
          id: "column-types",
          title: "Column type builders",
          description:
            "Declare the columns of a table in a migration with functions of their types, as in table definitions, rather than SQL text.",
          research: research("migrations.md#column-types-of-migrations"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Helpers take each column as SQL text, such as `text NOT NULL`.",
              href: "/migrations/helpers/tables",
            },
            drizzle: {
              status: "unsupported",
              note: "A migration is a file of SQL, which `drizzle-kit generate` writes from the column types of the tables.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/generate-postgres.ts#L43-L111`,
            },
            kysely: {
              status: "limited",
              note: "`addColumn` takes the type as a string, such as `'varchar(50)'`, and its constraints as calls, such as `notNull()`.",
              href: `${kysely}/src/schema/create-table-builder.ts#L112-L127`,
            },
            prisma: {
              status: "unsupported",
              note: "A migration is a file of SQL, which `prisma migrate dev` generates from the models.",
              href: `${prismaDocsRoot}/cli/v7/migrate/dev.mdx#L27-L32`,
            },
            rakeDb: {
              status: "supported",
              note: "`createTable` and `changeTable` take column types.",
              href: `${orchid}/docs/src/guide/migration-writing.md#createtable-droptable`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createTable` takes each column as its type, which it passes to PostgreSQL as it is, or as an object of its type and options, such as `notNull`.",
              href: `${nodePgMigrate}/docs/src/migrations/columns.md#L32-L58`,
            },
          },
        },
        {
          id: "naming-conventions",
          title: "Names converted by a naming convention",
          description:
            "Write the names of tables and columns in migrations as in the application, such as `formId`, and convert them to the names of the database, such as `form_id`.",
          research: research("migrations.md#names-in-migrations"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the names of the database in migrations, and check them against the tables of your `Db` with `findTableMismatches`.",
              href: "/migrations/writing",
            },
            drizzle: {
              status: "unsupported",
              note: "A migration is a file of SQL, which `drizzle-kit generate` writes with the names of the tables, such as those that `snakeCase` converts.",
              href: `${drizzle}/drizzle-orm/src/pg-core/casing.ts#L5-L12`,
            },
            kysely: {
              status: "supported",
              note: "`CamelCasePlugin` of the `Kysely` instance of the `Migrator` converts the names of the schema builder, but not those in `sql` text.",
              href: `${kysely}/test/node/src/camel-case.test.ts#L225-L236`,
            },
            prisma: {
              status: "unsupported",
              note: "A migration is a file of SQL, which `prisma migrate dev` generates with the names that `@map` and `@@map` give.",
              href: `${prismaDocs}/prisma-schema/data-model/database-mapping.mdx#L16-L20`,
            },
            rakeDb: {
              status: "limited",
              note: "`snakeCase` converts the column names of `createTable` and `changeTable`, but neither the names of tables nor those in SQL text.",
              href: `${orchid}/docs/src/guide/migration-setup-and-overview.md#L354-L358`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`decamelize` converts the names that its operations take, but not those in SQL text.",
              href: `${nodePgMigrate}/docs/src/cli.md#L106`,
            },
          },
        },
        {
          id: "reapplied-definitions",
          title: "Functions, triggers, and views reapplied from SQL files",
          description:
            "Keep the definition of each function, trigger, or view in a SQL file of its own, and change it by editing the file; the next migration run applies the edited file again.",
          research: research("migrations.md#definitions-reapplied-from-sql-files"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Add a migration that replaces the definition, with `replaceFunction`, `replaceView`, or a SQL step.",
              href: "/migrations/helpers/",
            },
            drizzle: {
              status: "unsupported",
              note: "Change a definition in a new migration; an applied migration does not run again.",
              href: `${drizzle}/drizzle-orm/src/migrator.utils.ts#L20-L30`,
            },
            kysely: {
              status: "unsupported",
              note: "Change a definition in a new migration.",
              href: `${kysely}/src/migration/migrator.ts#L604-L611`,
            },
            prisma: {
              status: "unsupported",
              note: "To change a view, add its SQL to a new migration; editing a file of `prisma/views` has no effect on migrating.",
              href: `${prismaDocs}/prisma-schema/data-model/views.mdx#L112-L116`,
            },
            rakeDb: {
              status: "supported",
              note: "Recurrent migrations: the commands `up` and `redo` apply the files again; in code, call `runRecurrentMigrations`.",
              href: `${orchid}/docs/src/guide/migration-commands.md#L299-L310`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "Change a definition in a new migration.",
              href: `${nodePgMigrate}/src/runner.ts#L356-L359`,
            },
          },
        },
      ],
    },
    {
      id: "object-helpers",
      title: "Migration helpers",
      features: [
        {
          id: "reversible-helpers",
          title: "Tables and other common objects",
          description:
            "Build typical changes, such as of tables, columns, indexes, constraints, sequences, views, functions, and enum types, with helpers that also build their rollback.",
          research: research("migrations.md#helpers-of-common-objects"),
          cells: {
            kern: { status: "supported", href: "/migrations/helpers/" },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` writes the changes of declared tables, enum types, views, and sequences, but not of functions, into a migration without a rollback.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "limited",
              note: "Its schema builder builds the changes of tables, columns, constraints, indexes, enum types, and views, but not of sequences and functions; write `down` by hand.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "limited",
              note: "`prisma migrate dev` writes the changes of the models, their indexes, and enum types, but not of check constraints, views, and functions, into a migration without a rollback.",
              href: `${prismaDocs}/reference/database-features.mdx#L20-L34`,
            },
            rakeDb: {
              status: "limited",
              note: "Methods of `db`, such as `createTable` and `dropTable`, roll back, but none changes a sequence or a function.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L117-L123`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "Some operations of `pgm` roll back, such as `createTable`, `addColumns`, and `renameColumn`, and others, such as `dropTable`, `alterColumn`, and `addTypeValue`, require a `down` written by hand.",
              href: `${nodePgMigrate}/docs/src/migrations/index.md#L52-L58`,
            },
          },
        },
        {
          id: "extension-helpers",
          title: "Extensions",
          description:
            "Create PostgreSQL extensions with a helper, also in a schema of their own for migrations that apply to several schemas.",
          research: research("migrations.md#extensions-created-by-migrations"),
          cells: {
            kern: {
              status: "supported",
              note: "Rolling back keeps the extension, since other schemas may use it.",
              href: "/migrations/helpers/extensions",
            },
            drizzle: {
              status: "unsupported",
              note: "Write `CREATE EXTENSION` in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/generate-common.ts#L89-L94`,
            },
            kysely: {
              status: "unsupported",
              note: "Run `CREATE EXTENSION` with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "preview",
              note: "With `postgresqlExtensions`, `prisma migrate dev` creates the extensions of the datasource, each in the schema of its argument `schema`, and removing an extension from the list leaves it installed; without the feature, add `CREATE EXTENSION` to a migration by hand.",
              href: `${prismaDocs}/prisma-migrate/workflows/native-database-functions.mdx#L17-L32`,
            },
            rakeDb: {
              status: "supported",
              note: "`createExtension` creates the extension in the schema that qualifies its name, such as `extensions.pg_trgm`, without creating the schema, and drops the extension on rollback.",
              href: `${orchid}/packages/rake-db/src/migration/migration.ts#L1885-L1918`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "Pass an existing schema to `createExtension` with `schema`; rolling back drops the extension.",
              href: `${nodePgMigrate}/docs/src/migrations/extensions.md#L3-L28`,
            },
          },
        },
        {
          id: "schema-helpers",
          title: "PostgreSQL schemas",
          description: "Create, rename, and drop PostgreSQL schemas with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#schemas"),
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` creates, renames, and drops the schemas that `pgSchema` declares, in a migration without a rollback.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L23-L33`,
            },
            kysely: {
              status: "limited",
              note: "`createSchema` and `dropSchema`, without a rename; write `down` by hand.",
              href: `${kysely}/src/schema/schema-module.ts#L164-L200`,
            },
            prisma: {
              status: "limited",
              note: "`prisma migrate dev` creates the schemas listed in `schemas` of the datasource, but neither renames nor drops one.",
              href: `${prismaDocs}/prisma-schema/data-model/multi-schema.mdx#L28-L40`,
            },
            rakeDb: {
              status: "supported",
              note: "`createSchema`, `renameSchema`, and `dropSchema`.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L873-L901`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createSchema` and `renameSchema` roll back, and `dropSchema` has no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/schemas.md`,
            },
          },
        },
        {
          id: "trigger-helpers",
          title: "Triggers",
          description: "Create, rename, and drop triggers with helpers that roll back.",
          research: research("migrations.md#helpers-of-triggers"),
          cells: {
            kern: {
              status: "limited",
              note: "`createTrigger` and `dropTrigger` roll back, but no helper renames a trigger.",
              href: "/migrations/helpers/triggers",
              plan: backlog("migration-helpers-of-other-objects.md#triggers"),
            },
            drizzle: {
              status: "unsupported",
              note: "Write SQL in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "Run SQL with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Run SQL with `db.query`, checking `up` for its rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L55-L80`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createTrigger` and `renameTrigger` roll back, and `dropTrigger` has no rollback; given the definition of a function, `createTrigger` also creates or replaces the function, and rolling back drops it too.",
              href: `${nodePgMigrate}/docs/src/migrations/triggers.md`,
            },
          },
        },
        {
          id: "trigger-mode-helpers",
          title: "Enabling and disabling triggers",
          description:
            "Enable and disable triggers with a helper that restores their modes on rollback, and build the statement for application code.",
          research: research("migrations.md#helpers-of-triggers"),
          cells: {
            kern: {
              status: "supported",
              note: "`changeTriggerModes` in a migration, and `readTriggerModes` and `buildTriggerModesSql` for application code.",
              href: "/migrations/helpers/triggers#change-the-mode-of-a-trigger",
            },
            drizzle: {
              status: "unsupported",
              note: "Write SQL in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "Run SQL with `sql`.",
              href: `${kysely}/src/schema/alter-table-builder.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Run SQL with `db.query`, checking `up` for its rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L55-L80`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "Run SQL with `pgm.sql`, and write its `down` by hand.",
              href: `${nodePgMigrate}/docs/src/migrations/misc.md#L3-L16`,
            },
          },
        },
        {
          id: "materialized-view-helpers",
          title: "Materialized views",
          description:
            "Create and drop materialized views with helpers that roll back, and refresh them with a helper.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#materialized-views"),
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` creates, changes, and drops the materialized views that `pgMaterializedView` declares, in a migration without a rollback, but refreshes none.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L35-L113`,
            },
            kysely: {
              status: "limited",
              note: "`createView` and `dropView` with `materialized()`, and `refreshMaterializedView`; write `down` by hand.",
              href: `${kysely}/src/schema/schema-module.ts#L243-L261`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/prisma-schema/data-model/views.mdx#L274-L280`,
            },
            rakeDb: {
              status: "supported",
              note: "`createMaterializedView`, `dropMaterializedView`, and `refreshMaterializedView`, which refreshes the view again on rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L1095-L1229`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createMaterializedView` rolls back, `refreshMaterializedView` refreshes the view again on rollback, and `dropMaterializedView` has no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/mViews.md`,
            },
          },
        },
        {
          id: "domain-helpers",
          title: "Domains",
          description: "Create, change, and drop domains with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#domains"),
            },
            drizzle: {
              status: "unsupported",
              note: "Write SQL in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "Create and change a domain with `sql`, and drop one with `dropType`.",
              href: `${kysely}/src/schema/schema-module.ts#L325-L355`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/sql_migration.rs#L460-L516`,
            },
            rakeDb: {
              status: "limited",
              note: "`createDomain`, `dropDomain`, and `renameDomain`, but nothing changes a domain.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L919-L967`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createDomain` and `renameDomain` roll back, and `alterDomain` and `dropDomain` have no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/domains.md`,
            },
          },
        },
        {
          id: "composite-type-helpers",
          title: "Composite types",
          description:
            "Create composite types, change their attributes, and drop them with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#composite-types"),
            },
            drizzle: {
              status: "unsupported",
              note: "Write SQL in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "`createType` builds only enum types, and `dropType` drops a type of any kind; create and change a composite type with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts#L325-L355`,
            },
            prisma: {
              status: "unsupported",
              note: "The composite types of a Prisma schema are only for MongoDB; add SQL to a migration before it applies.",
              href: `${prismaDocs}/prisma-client/special-fields-and-types/composite-types.mdx#L9-L11`,
            },
            rakeDb: {
              status: "unsupported",
              note: "`renameType` renames a type of any kind; create, change, and drop a composite type with `db.query`, checking `up` for its rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L837-L860`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createType` and `addTypeAttribute` roll back, and `dropType`, `dropTypeAttribute`, and `setTypeAttribute` have no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/types.md#L3-L135`,
            },
          },
        },
        {
          id: "role-helpers",
          title: "Roles",
          description: "Create, change, rename, and drop roles with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#roles"),
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` creates, changes, renames, and drops the roles that `pgRole` declares, with only the options `createDb`, `createRole`, and `inherit`, in a migration without a rollback.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L848-L951`,
            },
            kysely: {
              status: "unsupported",
              note: "Run SQL with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/reference/database-features.mdx#L86`,
            },
            rakeDb: {
              status: "supported",
              note: "`createRole`, `changeRole`, `renameRole`, and `dropRole`; `createRole` creates a role only when none exists, and rolling it back drops the role even if it existed before.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L1231-L1264`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createRole` and `renameRole` roll back, and `alterRole` and `dropRole` have no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/roles.md`,
            },
          },
        },
        {
          id: "privilege-helpers",
          title: "Privileges",
          description:
            "Grant and revoke privileges on tables, schemas, and other objects with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#privileges"),
            },
            drizzle: {
              status: "unsupported",
              note: "Write SQL in a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "Run SQL with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/reference/database-features.mdx#L86`,
            },
            rakeDb: {
              status: "supported",
              note: "`grant` and `revoke` on tables, sequences, routines, types, domains, schemas, and databases, and `changeDefaultPrivileges`.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L1410-L1607`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`grantOnTables`, `grantOnSchemas`, and `grantRoles` roll back, the revoking operations have no rollback, and nothing grants privileges on other objects.",
              href: `${nodePgMigrate}/docs/src/migrations/grants.md`,
            },
          },
        },
        {
          id: "row-level-security-helpers",
          title: "Row-level security",
          description:
            "Enable row-level security on a table and create its policies with helpers that roll back.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write SQL steps.",
              href: "/migrations/writing#sql-steps",
              plan: backlog("migration-helpers-of-other-objects.md#row-level-security"),
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` creates, changes, and drops the policies that `pgPolicy` declares, and enables row-level security on their declared tables and on those of `pgTable.withRLS`, in a migration without a rollback.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L979-L1056`,
            },
            kysely: {
              status: "unsupported",
              note: "Run SQL with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Add SQL to a migration before it applies.",
              href: `${prismaDocs}/prisma-schema/introspection.mdx#L353-L380`,
            },
            rakeDb: {
              status: "supported",
              note: "`enableRls`, `forceRls`, `createPolicy`, `changePolicy`, and `dropPolicy`.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L1266-L1367`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`createPolicy` rolls back, and `alterTable` with `levelSecurity`, `alterPolicy`, and `dropPolicy` have no rollback.",
              href: `${nodePgMigrate}/docs/src/migrations/policies.md`,
            },
          },
        },
      ],
    },
    {
      id: "schema-changes",
      title: "Schema changes",
      features: [
        {
          id: "combined-alter-table",
          title: "Several changes in one `ALTER TABLE`",
          description:
            "Combine changes of the columns and constraints of a table in one `ALTER TABLE`. PostgreSQL can validate several `CHECK` constraints in one scan, and rewrites the table at most once for several changes of type.",
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/tables#change-several-columns-and-constraints",
            },
          },
        },
        {
          id: "column-type-changes",
          title: "Column type changes that roll back",
          description:
            "Change the type of a column, converting its values, with a rollback that converts them back.",
          cells: {
            kern: { status: "supported", href: "/migrations/helpers/tables#change-a-column" },
          },
        },
        {
          id: "renames",
          title: "Renames that roll back",
          description:
            "Rename a table, a column, or another object with a helper whose rollback renames it back.",
          cells: {
            kern: { status: "supported", href: "/migrations/helpers/tables" },
          },
        },
        {
          id: "reversible-drops",
          title: "Drops that roll back",
          description:
            "Drop a table, a column, an index, or another object with a rollback that creates it again.",
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/#drop-an-object",
            },
          },
        },
        {
          id: "idempotent-helpers",
          title: "`IF EXISTS` and `IF NOT EXISTS` options of helpers",
          description:
            "Create an object only when it is missing, or drop it only when it exists, through an option of a helper.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write `IF NOT EXISTS` or `IF EXISTS` in a SQL step.",
              href: "/migrations/writing#sql-steps",
            },
          },
        },
        {
          id: "replaced-view-rollback",
          title: "Rollback of a replaced view",
          description:
            "Replace the query of a view with a helper whose rollback restores the previous query.",
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/views#replace-the-query-of-a-view",
            },
          },
        },
        {
          id: "replaced-function-rollback",
          title: "Rollback of a replaced function",
          description:
            "Replace the definition of a function with a helper whose rollback restores the previous definition.",
          research: research("migrations.md#replacing-a-function"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/functions#replace-the-definition-of-a-function",
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`createFunction` with `replace: true` builds `CREATE OR REPLACE FUNCTION`, and its rollback drops the function.",
              href: `${nodePgMigrate}/src/operations/functions/createFunction.ts#L82-L92`,
            },
          },
        },
        {
          id: "recreated-function-privileges",
          title: "Privileges of a function kept across a change of its parameters",
          description:
            "Change what PostgreSQL cannot replace in a function, such as its parameters, with a helper that drops and creates it keeping its owner and privileges.",
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/functions#change-the-parameters-of-a-function",
            },
          },
        },
        {
          id: "enum-changes",
          title: "Reversible helpers that change enum values",
          description:
            "Add and remove the values of an enum type with a helper that rolls back the change, although PostgreSQL cannot drop a value of an enum.",
          cells: {
            kern: {
              status: "unsupported",
              note: "`createEnum` and `dropEnum` create and drop a type; change its values with SQL steps.",
              href: "/migrations/helpers/enum-types",
              plan: backlog("migration-helpers-of-enums.md"),
            },
          },
        },
      ],
    },
    {
      id: "applying",
      title: "Applying migrations",
      features: [
        {
          id: "programmatic-api",
          title: "Migrating from code",
          description:
            "Apply migrations by a call from the application, such as when it starts or in a deploy script.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
          },
        },
        {
          id: "callbacks",
          title: "Callbacks before and after migrating",
          description:
            "Run code of the application before and after the migrations of a run, such as in their transaction.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Run your code around `migrate`, in a transaction with it when the code must commit with the migrations.",
              href: "/migrations/applying",
            },
          },
        },
        {
          id: "cli",
          title: "Command line",
          description: "Apply, roll back, and create migrations from a terminal.",
          cells: {
            kern: {
              status: "supported",
              note: "`new` can create a migration from a template of your own.",
              href: "/migrations/cli",
            },
          },
        },
        {
          id: "migration-status",
          title: "Migration status",
          description: "List the applied and the pending migrations of a history in a schema.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying#status" },
          },
        },
        {
          id: "applying-a-count",
          title: "Applying a limited number of migrations",
          description: "Apply only the first pending migrations, such as one at a time.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
          },
        },
        {
          id: "named-target",
          title: "Migrating to a named migration",
          description:
            "Apply or roll back migrations until a migration given by its name is the last applied one.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Pass the number of migrations to `migrate` or `rollback`.",
              href: "/migrations/applying",
            },
          },
        },
        {
          id: "rollbacks",
          title: "Rolling back migrations",
          description: "Undo the last applied migration, several of them, or all of them.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying#roll-back" },
          },
        },
        {
          id: "redo",
          title: "Redoing a migration",
          description:
            "Undo the last applied migration and apply it again, such as while you write it.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying#roll-back" },
          },
        },
        {
          id: "dry-runs",
          title: "Dry runs",
          description: "Print the SQL that the pending migrations would run, without running it.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("dry-runs-of-migrations.md"),
            },
          },
        },
        {
          id: "migrating-without-an-orm",
          title: "Migrating without an ORM",
          description:
            "Apply migrations with a database client alone, such as when the application queries the database with another library.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying#without-a-db" },
          },
        },
        {
          id: "failed-runs",
          title: "Atomic migration runs",
          description:
            "Apply the migrations of a run in one transaction, so that a failure rolls back all of them.",
          cells: {
            kern: {
              status: "supported",
              note: "A migration outside a transaction commits the migrations before it, which stay applied when a later one fails.",
              href: "/migrations/applying",
            },
          },
        },
        {
          id: "outside-transaction",
          title: "Migrations outside a transaction",
          description:
            "Apply a migration that PostgreSQL rejects in a transaction, such as one with `CREATE INDEX CONCURRENTLY`.",
          research: research("migrations.md#migrations-outside-a-transaction"),
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
            drizzle: {
              status: "unsupported",
              note: "On node-postgres and postgres.js, `migrate` runs every pending migration in one transaction.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228`,
            },
            kysely: {
              status: "supported",
              note: "`disableTransactions` runs the migrations of a call outside a transaction.",
              href: `${kysely}/src/migration/migrator.ts#L552-L579`,
            },
            prisma: {
              status: "supported",
              note: "Each statement of a migration runs on its own, outside a transaction.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It runs every migration in a transaction, of the whole call or of each migration.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L67`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "A migration that calls `noTransaction()` runs outside a transaction.",
              href: `${nodePgMigrate}/src/migration.ts#L355-L363`,
            },
          },
        },
        {
          id: "mixed-transactions",
          title: "Migrations in and outside transactions in one run",
          description:
            "Apply the migrations that need it outside a transaction and the other migrations of the same run in transactions.",
          research: research("migrations.md#migrations-outside-a-transaction"),
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
            drizzle: {
              status: "unsupported",
              note: "On node-postgres and postgres.js, `migrate` runs every pending migration in one transaction.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228`,
            },
            kysely: {
              status: "unsupported",
              note: "`disableTransactions` runs every migration of a call outside a transaction.",
              href: `${kysely}/src/migration/migrator.ts#L552-L579`,
            },
            prisma: {
              status: "unsupported",
              note: "Each statement of every migration runs on its own, outside a transaction.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It runs every migration in a transaction.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L67`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`noTransaction()` commits the transaction of the migrations before its migration and starts one for those after it.",
              href: `${nodePgMigrate}/src/migration.ts#L355-L363`,
            },
          },
        },
        {
          id: "outside-transaction-inside-one",
          title: "Steps with another form for a transaction",
          description:
            "Apply a history inside a transaction of the application through another form of each step that PostgreSQL rejects in a transaction, such as an ordinary index build in place of a concurrent one.",
          research: research("migrations.md#migrations-outside-a-transaction-inside-a-transaction"),
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
            drizzle: {
              status: "unsupported",
              note: "On node-postgres and postgres.js, `migrate` runs every migration in a transaction.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228`,
            },
            kysely: {
              status: "limited",
              note: "A migration can check `db.isTransaction` to choose its statements, but runs outside a transaction only when `disableTransactions` applies to the whole call.",
              href: `${kysely}/src/kysely.ts#L622-L629`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate applies migrations over a connection of its own.",
              href: `${prismaClient}/packages/migrate/src/SchemaEngineCLI.ts#L389-L405`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It runs every migration in a transaction.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L67`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "A migration with `noTransaction()` runs the same statements in every run.",
              href: `${nodePgMigrate}/src/migration.ts#L355-L368`,
            },
          },
        },
        {
          id: "application-transaction",
          title: "Migrating in a transaction of the application",
          description:
            "Apply migrations in a transaction of the application, such as one that creates the schema of a tenant, so that they commit or roll back with it.",
          research: research("migrations.md#migrating-inside-a-transaction"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#tenants" },
            drizzle: {
              status: "supported",
              note: "On node-postgres and postgres.js, `migrate` given a transaction runs the migrations in a savepoint of that transaction.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg.ts#L11-L20`,
            },
            kysely: {
              status: "supported",
              note: "A `Migrator` given a transaction runs the migrations in it, and rejects `disableTransactions` there.",
              href: `${kysely}/src/migration/migrator.ts#L555-L569`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate applies migrations over a connection of its own.",
              href: `${prismaClient}/packages/migrate/src/SchemaEngineCLI.ts#L389-L405`,
            },
            rakeDb: {
              status: "supported",
              note: "`migrate` inside `$transaction` runs its own transaction as a savepoint.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L310`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "Its runner sends `BEGIN` and `COMMIT` on the client of `dbClient`.",
              href: `${nodePgMigrate}/src/runner.ts#L492-L507`,
            },
          },
        },
        {
          id: "another-library-transaction",
          title: "Migrating in a transaction of another library",
          description:
            "Apply migrations in a transaction that another client or ORM of the application started, such as postgres.js or Orchid ORM, so that they commit or roll back with it.",
          research: research("migrations.md#migrating-in-a-transaction-of-another-library"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#without-a-db" },
            drizzle: {
              status: "unsupported",
              note: "Over a client of node-postgres in a transaction, `migrate` sends `begin` and `commit` on it.",
              href: `${drizzle}/drizzle-orm/src/node-postgres/session.ts#L80-L130`,
            },
            kysely: {
              status: "unsupported",
              note: "Its dialect of PostgreSQL takes a pool, and begins and commits transactions itself.",
              href: `${kysely}/src/dialect/postgres/postgres-driver.ts#L77-L117`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate connects by the URL of its configuration.",
              href: "https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference",
            },
            rakeDb: {
              status: "unsupported",
              note: "`migrate` takes an instance of Orchid ORM or an adapter of pqb, which creates a pool of its own.",
              href: `${orchid}/packages/rake-db/src/utils.ts#L3-L9`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`dbClient` takes a client of node-postgres, on which the runner sends `BEGIN` and `COMMIT`.",
              href: `${nodePgMigrate}/src/runner.ts#L154-L165`,
            },
          },
        },
      ],
    },
    {
      id: "production",
      title: "Production deploys",
      features: [
        {
          id: "concurrent-indexes",
          title: "Indexes built and dropped concurrently",
          description:
            "Build and drop an index with `CONCURRENTLY`, which does not block writes, through an option of a helper.",
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
          },
        },
        {
          id: "failed-concurrent-index",
          title: "Retrying a failed concurrent index build",
          description:
            "Build an index concurrently again after a failed build, which leaves an index of its name that is not valid.",
          research: research("migrations.md#indexes-that-a-failed-concurrent-build-left"),
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit builds every index without `CONCURRENTLY`.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L512-L549`,
            },
            kysely: {
              status: "unsupported",
              note: "`createIndex()` has no concurrent build, and its `ifNotExists()` keeps an index that is not valid.",
              href: `${kysely}/src/schema/create-index-builder.ts#L43-L47`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It runs every migration in a transaction, where PostgreSQL rejects a concurrent build.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L67`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`createIndex` with `concurrently` and `ifNotExists` builds with `IF NOT EXISTS`, which keeps an index that is not valid.",
              href: `${nodePgMigrate}/src/operations/indexes/createIndex.ts#L74-L85`,
            },
          },
        },
        {
          id: "concurrent-runs",
          title: "Concurrent migration runs on the same schema",
          description:
            "Let several instances of the application migrate the same schema at once, such as when they start together, and apply each pending migration once.",
          research: research("migrations.md#waiting-for-the-lock-of-a-target"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "unsupported",
              note: "`migrate` takes no lock.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "supported",
              note: "Its `Migrator` waits for an advisory lock of the database.",
              href: `${kysely}/src/dialect/postgres/postgres-adapter.ts#L18-L32`,
            },
            prisma: {
              status: "limited",
              note: "It waits 10 seconds for the advisory lock of another process, and then fails.",
              href: `${prismaDocs}/prisma-migrate/workflows/development-and-production.mdx#L113-L129`,
            },
            rakeDb: {
              status: "unsupported",
              note: "It reads the versions before it takes the lock, so a process that waited for the lock runs the migrations that the process before it applied.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L210-L218`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "With `advisoryLockMode: 'wait'`; by default, the runner rejects while another process holds the lock.",
              href: `${nodePgMigrate}/src/runner.ts#L223-L242`,
            },
          },
        },
        {
          id: "lock-waiting",
          title: "Waiting for a migration that builds an index concurrently",
          description:
            "Wait for another process that migrates the same schema without a deadlock with its `CREATE INDEX CONCURRENTLY`, which waits for the snapshots of other sessions.",
          research: research("migrations.md#waiting-for-the-lock-of-a-target"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            kysely: {
              status: "unsupported",
              note: "It waits in `pg_advisory_lock`, whose snapshot a concurrent index build of the process that holds the lock waits for, until a `lock_timeout` of an hour.",
              href: `${kysely}/src/dialect/postgres/postgres-adapter.ts#L18-L32`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "It rejects when another process holds the lock, or, with `advisoryLockMode: 'wait'`, waits in `pg_advisory_lock`, whose snapshot a concurrent index build waits for.",
              href: `${nodePgMigrate}/src/runner.ts#L223-L242`,
            },
          },
        },
        {
          id: "rolling-deploys",
          title: "Older versions migrating during a rolling deploy",
          description:
            "Let instances of the previous version of the application start and migrate after a newer version has applied migrations that they lack.",
          research: research("migrations.md#state-of-a-target"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "supported",
              note: "The migrator applies only the migrations whose names have no row in its table.",
              href: `${drizzle}/drizzle-orm/src/migrator.utils.ts#L20-L30`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` rejects an executed migration that its provider lacks.",
              href: `${kysely}/src/migration/migrator.ts#L653-L665`,
            },
            prisma: {
              status: "supported",
              note: "`migrate deploy` accepts applied migrations that have no directory.",
              href: `${prismaEngines}/schema-engine/commands/src/commands/apply_migrations.rs#L26-L45`,
            },
          },
        },
        {
          id: "out-of-order-migrations",
          title: "Detection of out-of-order migrations",
          description:
            "Reject a pending migration numbered before an applied one, such as one merged from another branch.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
          },
        },
        {
          id: "out-of-order-applied",
          title: "Applying out-of-order migrations",
          description:
            "Apply a pending migration numbered before an applied one, such as one merged from another branch, rather than reject it.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Give a migration that you merge a number after the migrations already applied anywhere.",
              href: "/migrations/applying",
            },
          },
        },
        {
          id: "changed-migrations",
          title: "Detection of changed applied migrations",
          description:
            "Reject or report an applied migration that has changed since it was applied.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("checking-applied-migrations.md#changed-migrations"),
            },
          },
        },
        {
          id: "drift",
          title: "Detection of schema drift",
          description:
            "Check that a database has the structure that its applied migrations build, such as after a change by hand.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Check the tables of the database against the tables of your `Db` with `findTableMismatches`.",
              href: "/orm/testing#tables-that-match-the-database",
              plan: backlog("checking-applied-migrations.md#drift-of-the-database"),
            },
          },
        },
      ],
    },
    {
      id: "schemas",
      title: "Schemas and packages",
      features: [
        {
          id: "any-schema",
          title: "The same migrations for any schema",
          description:
            "Apply one history to any schema of a database, such as the schema of each tenant, and create the schema when it is missing.",
          cells: {
            kern: { status: "supported", href: "/migrations/applying#tenants" },
          },
        },
        {
          id: "schemas-at-once",
          title: "Different schemas migrated concurrently",
          description:
            "Migrate different schemas of a database at once, such as those of tenants, each under a lock of its own.",
          research: research("migrations.md#locks-of-targets"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#tenants" },
            drizzle: {
              status: "unsupported",
              note: "`migrate` takes no lock.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "unsupported",
              note: "It locks every migration of a database with one key.",
              href: `${kysely}/src/dialect/postgres/postgres-adapter.ts#L6`,
            },
            prisma: {
              status: "unsupported",
              note: "It locks every migration of a database with one key.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L363-L388`,
            },
            rakeDb: {
              status: "limited",
              note: "It locks every migration of a database with one key, unless each configuration sets its own `migrationLockKey`.",
              href: `${orchid}/docs/src/guide/migration-setup-and-overview.md#L33-L34`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "It locks every migration of a database with one key, unless `lockValue` gives another one.",
              href: `${nodePgMigrate}/src/runner.ts#L223-L227`,
            },
          },
        },
        {
          id: "every-tenant",
          title: "A built-in command that migrates every tenant",
          description:
            "Migrate the schema of each tenant, from a list that the application gives, by one command.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Call `migrate` with the `Db` of each tenant, in a loop of your own over the tenants or at the first request of each tenant in each process.",
              href: "/migrations/applying#tenants",
              plan: backlog("migrating-every-tenant.md"),
            },
          },
        },
        {
          id: "package-migrations",
          title: "Migrations shipped in a package",
          description:
            "Ship the migrations of a library in its package so that applications apply them from code.",
          research: research("migrations.md#migrations-of-a-package"),
          cells: {
            kern: {
              status: "supported",
              note: "Each module loads only when its migration applies or rolls back.",
              href: "/migrations/package-migrations",
            },
            drizzle: {
              status: "limited",
              note: "`migrate` reads the SQL files of the migrations from a directory, such as one of the package, at run time.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "supported",
              note: "A package can implement a `MigrationProvider` of its migrations for a `Migrator` of the application.",
              href: `${kysely}/site/docs/migrations.mdx#L50-L52`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate applies the one directory of migrations of its configuration.",
              href: `${prismaClient}/packages/config/src/PrismaConfig.ts#L49-L53`,
            },
            rakeDb: {
              status: "supported",
              note: "`migrations` takes modules by key as functions that import them; a migration that calls `change` of another copy of rake-db must export it as default.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L207-L217`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "The runner loads the migration files of a directory, such as one of the package, or, with `useGlob`, of the paths that match the patterns in `dir`, at run time.",
              href: `${nodePgMigrate}/src/runner.ts#L34-L41`,
            },
          },
        },
        {
          id: "separate-histories",
          title: "Separate histories in one schema",
          description:
            "Keep several histories in one schema, such as of the application and of a package, each in a table of its own.",
          research: research("migrations.md#histories-of-one-schema"),
          cells: {
            kern: { status: "supported", href: "/migrations/package-migrations" },
            drizzle: {
              status: "supported",
              note: "`migrationsTable` names the table of a directory of migrations.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L12-L18`,
            },
            kysely: {
              status: "supported",
              note: "`migrationTableName` names the table of a `Migrator`; all of them take one lock, so they migrate one at a time.",
              href: `${kysely}/src/migration/migrator.ts#L815-L828`,
            },
            prisma: {
              status: "unsupported",
              note: "It records the migrations of a schema in `_prisma_migrations`.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39`,
            },
            rakeDb: {
              status: "supported",
              note: "`migrationsTable` names the table of a configuration; all of them take one lock unless each sets its own `migrationLockKey`.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L249-L264`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`migrationsTable` names the table of a run; all runs take one lock unless `lockValue` gives another.",
              href: `${nodePgMigrate}/src/runner.ts#L14-L18`,
            },
          },
        },
        {
          id: "history-table",
          title: "History table of a chosen name",
          description: "Name the table that keeps the applied migrations of a history.",
          cells: {
            kern: { status: "supported", href: "/migrations/writing#list-the-migrations" },
          },
        },
      ],
    },
    {
      id: "histories",
      title: "Migration history",
      features: [
        {
          id: "squashing",
          title: "Squashing a history",
          description:
            "Replace the first migrations with a baseline that new databases run, while existing databases keep their state without a step on each of them.",
          research: research("migrations.md#replacing-a-history"),
          cells: {
            kern: { status: "supported", href: "/migrations/squashing" },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` rejects an executed migration that its provider lacks.",
              href: `${kysely}/src/migration/migrator.ts#L653-L665`,
            },
            prisma: {
              status: "limited",
              note: "Replace the migrations with one that `migrate diff` writes, and mark it as applied on each existing database with `migrate resolve --applied`.",
              href: prismaSquashing,
            },
            rakeDb: {
              status: "unsupported",
              note: "Squashing is an open feature request.",
              href: "https://github.com/romeerez/orchid-orm/issues/659",
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`fake` records migrations without running them, but its check of the order rejects applied migrations whose names differ from those of the files at their positions.",
              href: `${nodePgMigrate}/src/runner.ts#L368-L381`,
            },
          },
        },
        {
          id: "squashed-history-rollback",
          title: "Rolling back a squashed history",
          description:
            "Roll back every migration of a squashed history, or fewer of them one by one while their modules remain.",
          research: research("migrations.md#rolling-back-a-replaced-history"),
          cells: {
            kern: { status: "supported", href: "/migrations/squashing#roll-back" },
          },
        },
        {
          id: "baseline-command",
          title: "Baselines written by a command",
          description: "Create the migration of a baseline with a command rather than by hand.",
          research: research("migrations.md#replacing-a-history"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the baseline as an ordinary migration.",
              href: "/migrations/squashing#write-the-baseline",
              plan: backlog("writing-and-checking-a-baseline.md#writing"),
            },
            prisma: {
              status: "supported",
              note: "`migrate diff` writes the migration.",
              href: prismaSquashing,
            },
            rakeDb: {
              status: "supported",
              note: "`pull` writes a migration of an existing database.",
              href: `${orchid}/packages/rake-db/src/generate/pull.ts#L27-L34`,
            },
          },
        },
        {
          id: "baseline-check",
          title: "Baselines checked against their migrations",
          description:
            "Check that a baseline builds the same schema as the migrations that it replaces.",
          cells: {
            kern: {
              status: "unsupported",
              note: "`verifyMigrations` checks the baseline by itself.",
              href: "/migrations/squashing#write-the-baseline",
              plan: backlog("writing-and-checking-a-baseline.md#checking"),
            },
          },
        },
        {
          id: "adopting-a-database",
          title: "Migrations marked as applied on an existing schema",
          description:
            "Record migrations as applied without running them on a schema that already has their changes, such as one that another tool has built.",
          research: research("migrations.md#replacing-a-history"),
          cells: {
            kern: { status: "unsupported", plan: backlog("moving-from-rake-db.md") },
            prisma: {
              status: "supported",
              note: "`migrate resolve --applied` marks a migration as applied.",
              href: prismaSquashing,
            },
            rakeDb: {
              status: "supported",
              note: "`pull` writes a migration of an existing database and records it as applied.",
              href: `${orchid}/packages/rake-db/src/generate/pull.ts#L27-L34`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`fake` records migrations without running them.",
              href: `${nodePgMigrate}/src/runner.ts#L116-L119`,
            },
          },
        },
        {
          id: "renumbering-migrations",
          title: "Renumbering migrations",
          description:
            "Renumber the pending migrations of a merged branch after those already applied, by a command.",
          research: research("migrations.md#commands-around-migrating"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Before a migration is applied anywhere, give it a number after the migrations already applied on any schema: `migrate` rejects a pending migration before an applied one.",
              href: "/migrations/applying",
            },
            rakeDb: {
              status: "supported",
              note: "`rebase` and `change-ids`.",
              href: `${orchid}/docs/src/guide/migration-commands.md#rebase`,
            },
          },
        },
      ],
    },
    {
      id: "testing",
      title: "Testing",
      features: [
        {
          id: "verifying-rollbacks",
          title: "Rollbacks checked against the structure",
          description:
            "Apply each migration, roll it back, check that the structure of the schema is the same as before it, and apply it again.",
          research: research("migrations.md#verifying-a-history"),
          cells: {
            kern: { status: "supported", href: "/migrations/testing" },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` applies and rolls back migrations without checking the structure.",
              href: `${kysely}/site/docs/migrations.mdx`,
            },
            prisma: {
              status: "unsupported",
              note: "Its migrations have no rollback; `migrate dev` compares the structure that they build in a shadow database with the development database.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L29-L36`,
            },
            rakeDb: {
              status: "limited",
              note: "The separate library rake-db-testing applies and rolls back each migration, but checks only the applied versions.",
              href: `${rakeDbTesting}/src/verify-migrations.ts#L53`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`redo` rolls back the last migration and applies it again without checking the structure.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts#L655-L659`,
            },
          },
        },
        {
          id: "isolated-verification",
          title: "Verification without lasting changes",
          description:
            "Verify migrations in a schema of their own and roll back every change, such as in a test transaction.",
          cells: {
            kern: { status: "supported", href: "/migrations/testing" },
          },
        },
        {
          id: "data-tests",
          title: "Tests of data changes",
          description: "Test how a migration changes the rows that the schema has before it.",
          research: research("migrations.md#tables-in-migration-tests"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#check-how-a-migration-changes-data",
            },
            rakeDb: {
              status: "external",
              note: "Scenarios of rake-db-testing.",
              href: `${rakeDbTesting}/src/migration-scenario.ts#L17`,
            },
          },
        },
        {
          id: "failing-migration-tests",
          title: "Tests of migrations that fail",
          description:
            "Check that a migration rejects invalid data, such as duplicate values when it adds a unique index.",
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#check-how-a-migration-changes-data",
            },
          },
        },
        {
          id: "irreversible-migrations",
          title: "Verifying irreversible migrations",
          description:
            "Verify a history with migrations whose rollback cannot restore the structure, such as one that adds a value to an enum type.",
          cells: {
            kern: {
              status: "unsupported",
              note: "`verifyMigrations` fails on such a migration.",
              href: "/migrations/testing",
              plan: backlog("irreversible-migrations-in-verification.md"),
            },
          },
        },
        {
          id: "verifying-changes-outside-a-transaction",
          title: "Verification that runs the changes outside a transaction",
          description:
            "Verify the changes that a migration makes outside a transaction as they run in production.",
          cells: {
            kern: {
              status: "unsupported",
              note: "`verifyMigrations` runs `up` and `down` of such a step instead; test the changes on a database of your own.",
              href: "/migrations/testing",
              plan: backlog("changes-outside-a-transaction-in-verification.md"),
            },
          },
        },
      ],
    },
    {
      id: "databases",
      title: "Databases",
      features: [
        {
          id: "creating-databases",
          title: "Commands that create and drop databases",
          description: "Create, drop, or reset a database from the command line of the migrator.",
          research: research("migrations.md#commands-around-migrating"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Create and drop databases with the tools of PostgreSQL, such as `createdb`, or code of your own.",
            },
            rakeDb: {
              status: "supported",
              note: "Its commands create, drop, and reset a database.",
              href: `${orchid}/docs/src/guide/migration-commands.md#create-and-drop-a-database`,
            },
          },
        },
        {
          id: "seeding",
          title: "Seed commands",
          description:
            "Fill a database with initial or development data by a command of the migrator.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Run a seed script of your own.",
            },
          },
        },
        {
          id: "other-databases",
          title: "Databases other than PostgreSQL",
          description: "Apply migrations to MySQL, SQLite, or another database.",
          cells: {
            kern: { status: "unsupported", note: "kern-migrations is built for PostgreSQL alone." },
          },
        },
      ],
    },
  ],
})
