// The matrix of docs/migrations/comparison.md: kern-migrations against other migrators of PostgreSQL schemas for TypeScript, maintained as contributing/conventions/documentation/user-documentation/comparison-matrices.md describes.

import { defineMatrix } from "vitepress-comparison"

import { version } from "../../../packages/migrations/package.json"

import { backlog, research } from "./links"

const drizzle = "https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6"
const kysely = "https://github.com/kysely-org/kysely/blob/v0.29.8"
const kyselyCtl = "https://github.com/kysely-org/kysely-ctl/blob/v0.22.0"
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
          research: research("migrations/steps.md#sql-of-a-migration"),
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
          research: research("migrations/steps.md#sql-of-a-migration"),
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
          research: research("migrations/steps.md#code-in-a-migration"),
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
          id: "steps-for-one-direction",
          title: "Steps for one direction",
          description: "Run a step only when applying a migration or only when rolling it back.",
          research: research("migrations/steps.md#steps-for-one-direction"),
          cells: {
            kern: {
              status: "supported",
              note: "A step with `down: null` or `up: null`.",
              href: "/migrations/writing#sql-steps",
            },
            drizzle: {
              status: "unsupported",
              note: "A migration has no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L50-L67`,
            },
            kysely: {
              status: "limited",
              note: "Define both functions and put the step in just one of them; a migration without `down` is skipped on rollback and stays recorded as executed.",
              href: `${kysely}/src/migration/migrator.ts#L694-L720`,
            },
            prisma: {
              status: "unsupported",
              note: "A migration is a file of SQL without a rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx#L21-L22`,
            },
            rakeDb: {
              status: "supported",
              note: "A statement that `change` runs only for one value of `up`.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L55-L80`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "Define both functions and put the step in just one of them; without `down`, rolling back reverses the operations of `up`, and rejects `pgm.sql`, which has no reverse.",
              href: `${nodePgMigrate}/src/migrationBuilder.ts#L834-L852`,
            },
          },
        },
        {
          id: "custom-helpers",
          title: "Custom migration helpers",
          description:
            "Write helpers that build a step with its rollback, and combine or invert steps, to reuse a change in several migrations.",
          research: research("migrations/steps.md#helpers-of-steps"),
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
          research: research("migrations/scope.md#generating-migrations-and-tables"),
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
          id: "migration-from-a-database",
          title: "Migration of an existing database",
          description: "Generate a migration directly from an existing database.",
          research: research("migrations/histories.md#adopting-a-schema-of-another-migrator"),
          cells: {
            kern: {
              status: "limited",
              note: "`new --from-dump` creates a SQL migration from a dump that you make with `pg_dump`; add extensions and privileges by hand.",
              href: "/migrations/adopting-from-a-dump",
            },
            drizzle: {
              status: "supported",
              note: "`drizzle-kit pull --init` generates a SQL migration, without functions and triggers, in a project without migrations.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/generate-common.ts#L81-L87`,
            },
            rakeDb: {
              status: "supported",
              note: "`pull` generates a migration of rake-db helpers, without functions and triggers.",
              href: `${orchid}/packages/rake-db/src/generate/pull.ts#L27-L34`,
            },
          },
        },
        {
          id: "pushed-tables",
          title: "Tables pushed to the database without migrations",
          description:
            "Apply the changes of the table definitions to a database directly, without a migration, such as while prototyping.",
          research: research("migrations/scope.md#tables-pushed-to-the-database"),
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
          research: research("migrations/scope.md#column-types-of-migrations"),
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
          research: research("migrations/scope.md#names-in-migrations"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the names of the database in migrations, and check them against the tables of your `Db` with `findSchemaMismatches`.",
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
          research: research("migrations/steps.md#definitions-reapplied-from-sql-files"),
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
              note: "Recurrent migrations: the commands `up`, `redo`, and `recurrent` apply the files again; `migrate` called from code does not.",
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
          research: research("migrations/helpers.md#helpers-of-common-objects"),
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
          research: research("migrations/helpers.md#extensions-created-by-migrations"),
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
          research: research("migrations/helpers.md#helpers-of-triggers"),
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
          research: research("migrations/helpers.md#helpers-of-triggers"),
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
          research: research("migrations/helpers.md#several-changes-in-one-alter-table"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/tables#change-several-columns-and-constraints",
            },
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit writes an `ALTER TABLE` for each change of a column or a constraint.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L309-L319`,
            },
            kysely: {
              status: "limited",
              note: "Its builder of `ALTER TABLE` chains the changes of columns in one statement, and builds each change of a constraint as a statement of its own.",
              href: `${kysely}/src/schema/alter-table-builder.ts`,
            },
            prisma: {
              status: "supported",
              note: "The PostgreSQL renderer joins compatible column and primary-key changes into one `ALTER TABLE` where they can share the statement.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L244-L337`,
            },
            rakeDb: {
              status: "supported",
              note: "`changeTable` groups ordinary column and constraint changes in one `ALTER TABLE`; renames run separately.",
              href: `${orchid}/packages/rake-db/src/migration/change-table.ts`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`addColumns` groups multiple additions; separate calls such as adding a constraint and altering a column emit separate statements.",
              href: `${nodePgMigrate}/src/operations/tables/addColumns.ts`,
            },
          },
        },
        {
          id: "column-type-changes",
          title: "Column type changes that roll back",
          description:
            "Change the type of a column, converting its values, with a rollback that converts them back.",
          research: research("migrations/helpers.md#column-type-changes-that-roll-back"),
          cells: {
            kern: { status: "supported", href: "/migrations/helpers/tables#change-a-column" },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "`alterColumn` with `setDataType` changes the type, and a `down` written by hand changes it back.",
              href: `${kysely}/src/schema/alter-table-builder.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "A conversion of values goes into a migration edited by hand, and its migrations have no rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/customizing-migrations.mdx#L63-L69`,
            },
            rakeDb: {
              status: "supported",
              note: "`t.change` takes the original and new types and can take both `usingUp` and `usingDown`.",
              href: `${orchid}/packages/rake-db/src/migration/change-table.ts`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`alterColumn` takes the new type with its `using`, and a `down` written by hand changes it back.",
              href: `${nodePgMigrate}/src/operations/tables/alterColumn.ts`,
            },
          },
        },
        {
          id: "renames",
          title: "Renames that roll back",
          description:
            "Rename a table, a column, or another object with a helper whose rollback renames it back.",
          research: research("migrations/helpers.md#renames-that-roll-back"),
          cells: {
            kern: { status: "supported", href: "/migrations/helpers/tables" },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "`renameTo` and `renameColumn` rename, and a `down` written by hand renames back.",
              href: `${kysely}/src/schema/alter-table-builder.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "It writes a renamed column as a drop and an add, which a migration edited by hand renames instead, and its migrations have no rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/customizing-migrations.mdx#L30-L36`,
            },
            rakeDb: {
              status: "supported",
              note: "`renameTable` and `renameColumn` rename back on rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`renameColumn` and the other rename operations rename back when a migration has no `down`.",
              href: `${nodePgMigrate}/src/operations/tables/renameColumn.ts`,
            },
          },
        },
        {
          id: "renames-with-constraints-and-indexes",
          title: "Renaming a table with its constraints and indexes",
          description:
            "Rename a table together with the constraints and indexes that are named after it, without listing them.",
          research: research(
            "migrations/helpers.md#names-of-constraints-and-indexes-of-a-renamed-table",
          ),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/tables#rename-a-table-with-its-constraints-and-indexes",
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit generate` keeps the names that it generated, and writes a rename of a constraint or an index whose name the schema gives and changes, once you confirm it.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/diff.ts#L196-L201`,
            },
            kysely: {
              status: "limited",
              note: "`renameConstraint` renames one constraint, and SQL renames an index.",
              href: `${kysely}/src/schema/alter-table-builder.ts#L309-L319`,
            },
            prisma: {
              status: "unsupported",
              note: "It writes a renamed table as a drop and a create. A migration edited by hand can rename the table, its constraints, and its indexes instead.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/sql_schema_differ/differ_database.rs#L94-L135`,
            },
            rakeDb: {
              status: "limited",
              note: "`renameConstraint` and `renameIndex` rename one object each.",
              href: `${orchid}/docs/src/guide/migration-writing.md#L608-L714`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`renameConstraint` and `renameIndex` rename one object each.",
              href: `${nodePgMigrate}/src/operations/tables/renameConstraint.ts`,
            },
          },
        },
        {
          id: "reversible-drops",
          title: "Drops that roll back",
          description:
            "Drop a table, a column, an index, or another object with a rollback that creates it again.",
          research: research("migrations/helpers.md#drops-that-roll-back"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/#drop-an-object",
            },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "Its schema builder drops objects, and a `down` written by hand creates them again.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx`,
            },
            rakeDb: {
              status: "supported",
              note: "A drop method takes the definition of what it drops and creates it again on rollback, without its data.",
              href: `${orchid}/docs/src/guide/migration-writing.md`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`dropTable` and the other drop operations have no reverse, so a `down` written by hand creates the object again.",
              href: `${nodePgMigrate}/src/operations/tables/dropTable.ts`,
            },
          },
        },
        {
          id: "initial-column-values",
          title: "Columns added with a value for existing rows",
          description:
            "Add a column, such as one with `NOT NULL`, with a value for the rows that the table has, without keeping a default.",
          research: research("migrations/helpers.md#columns-added-with-a-value-for-existing-rows"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/tables#fill-a-new-column-for-existing-rows",
            },
            drizzle: {
              status: "limited",
              note: "Drizzle Kit generates a migration that adds the column with a default, and after the default is removed from the schema, a second one that drops it; its migrations have no rollback.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L253-L309`,
            },
            kysely: {
              status: "limited",
              note: "Its builder adds the column with `defaultTo`, a second `ALTER TABLE` drops the default with `dropDefault`, and a `down` written by hand drops the column.",
              href: `${kysely}/src/schema/alter-table-builder.ts#L422-L497`,
            },
            prisma: {
              status: "limited",
              note: "`migrate dev` generates a migration that adds the column with a default, and after the default is removed from the model, a second one that drops it; its migrations have no rollback.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L713-L725`,
            },
            rakeDb: {
              status: "limited",
              note: "One `changeTable` adds the column with a default and another drops the default, in two `ALTER TABLE` statements that both roll back.",
              href: `${orchid}/packages/rake-db/src/migration/change-table.ts#L1479-L1489`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`addColumns` adds the column with a `default`, and `alterColumn` with `default: null` drops it in a second statement that a `down` written by hand reverses.",
              href: `${nodePgMigrate}/src/operations/tables/alterColumn.ts#L54-L58`,
            },
          },
        },
        {
          id: "idempotent-helpers",
          title: "`IF EXISTS` and `IF NOT EXISTS` options of helpers",
          description:
            "Create an object only when it is missing, or drop it only when it exists, through an option of a helper.",
          research: research(
            "migrations/helpers.md#if-exists-and-if-not-exists-options-of-helpers",
          ),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write `IF NOT EXISTS` or `IF EXISTS` in a SQL step.",
              href: "/migrations/writing#sql-steps",
            },
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit writes `CREATE SCHEMA` without `IF NOT EXISTS`, which a migration edited by hand adds.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L22-L24`,
            },
            kysely: {
              status: "supported",
              note: "Its builders of tables and other objects have the methods `ifNotExists()` and `ifExists()`.",
              href: `${kysely}/src/schema/create-table-builder.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "`IF NOT EXISTS` and `IF EXISTS` go into a migration edited by hand.",
              href: `${prismaDocs}/prisma-migrate/workflows/customizing-migrations.mdx#L63-L69`,
            },
            rakeDb: {
              status: "supported",
              note: "`createTable` takes `createIfNotExists` and `dropIfExists`, and `addEnumValues` takes `ifNotExists`.",
              href: `${orchid}/packages/rake-db/src/migration/migration.ts#L74-L79`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "The operations that create take `ifNotExists`, and those that drop take `ifExists`.",
              href: `${nodePgMigrate}/src/operations/indexes/createIndex.ts`,
            },
          },
        },
        {
          id: "replaced-view-rollback",
          title: "Rollback of a replaced view",
          description:
            "Replace the query of a view with a helper whose rollback restores the previous query.",
          research: research("migrations/helpers.md#rollback-of-a-replaced-view"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/views#replace-the-query-of-a-view",
            },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "`createView` with `orReplace()` replaces the query, and a `down` written by hand restores the previous one.",
              href: `${kysely}/src/schema/create-view-builder.ts#L44-L64`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate does not change views, and its migrations have no rollback.",
              href: `${prismaDocs}/prisma-schema/data-model/views.mdx#L112-L116`,
            },
            rakeDb: {
              status: "unsupported",
              note: "`createView` with `createOrReplace` builds `CREATE OR REPLACE VIEW`, and its rollback drops the view.",
              href: `${orchid}/packages/rake-db/src/migration/create-view.ts#L40-L61`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`createView` with `replace` builds `CREATE OR REPLACE VIEW`, and its rollback drops the view.",
              href: `${nodePgMigrate}/src/operations/views/createView.ts#L47-L60`,
            },
          },
        },
        {
          id: "replaced-function-rollback",
          title: "Rollback of a replaced function",
          description:
            "Replace the definition of a function with a helper whose rollback restores the previous definition.",
          research: research("migrations/helpers.md#replacing-a-function"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/functions#replace-the-definition-of-a-function",
            },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "unsupported",
              note: "Its schema builder has no builder of functions, so a migration replaces one with `sql` in `up` and `down`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate does not change functions, and its migrations have no rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15`,
            },
            rakeDb: {
              status: "unsupported",
              note: "No method of `db` replaces a function, so a migration runs SQL with `db.query`, checking `up` for its rollback.",
              href: `${orchid}/docs/src/guide/migration-writing.md`,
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
          research: research(
            "migrations/helpers.md#privileges-of-a-function-kept-across-a-change-of-its-parameters",
          ),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/helpers/functions#change-the-parameters-of-a-function",
            },
            drizzle: {
              status: "unsupported",
              note: "A schema declares no functions, so their SQL, with the owner and the grants, goes into a migration that `drizzle-kit generate --custom` creates.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878`,
            },
            kysely: {
              status: "unsupported",
              note: "Its schema builder has no builder of functions, so the author of a migration writes the SQL that drops and creates the function and restores its owner and grants, and runs it with `sql`.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate does not change functions, so their SQL, with the owner and the grants, goes into a migration edited by hand.",
              href: `${prismaDocs}/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15`,
            },
            rakeDb: {
              status: "unsupported",
              note: "No method of `db` changes a function, so the author of a migration writes the SQL that drops and creates the function and restores its owner and grants, and runs it with `db.query`.",
              href: `${orchid}/docs/src/guide/migration-writing.md`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "`dropFunction` and `createFunction` drop a function and create a new one, which gets the default privileges instead of those of the dropped one.",
              href: `${nodePgMigrate}/src/operations/functions/index.ts`,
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
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit writes the changes of the values of an enum type into a migration without a rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "Its builder of `ALTER TYPE` adds and renames values, and a `down` written by hand reverses them.",
              href: `${kysely}/src/schema/alter-type-builder.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Prisma Migrate writes the changes of the values of an enum type into a migration without a rollback.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx`,
            },
            rakeDb: {
              status: "supported",
              note: "`changeEnumValues` takes the old and new enum values and reverses the change on rollback.",
              href: `${orchid}/packages/rake-db/src/migration/migration.ts#L1127-L1156`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`addTypeValue` adds a value without a reverse.",
              href: `${nodePgMigrate}/src/operations/types/addTypeValue.ts`,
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
          research: research("migrations/running.md#migrating-from-code"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "supported",
              note: "`migrate(db, config)` reads and applies SQL migrations through the application's Drizzle database.",
              href: `${drizzle}/drizzle-orm/src/postgres/migrator.ts#L7-L13`,
            },
            kysely: {
              status: "supported",
              note: "`Migrator.migrateToLatest()` applies the configured migration provider from code.",
              href: `${kysely}/src/migration/migrator.ts`,
            },
            prisma: {
              status: "limited",
              note: "An application runs `prisma migrate deploy` as a command, since Prisma Client has no migrator.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "supported",
              note: "`migrate(db, config)` applies configured migrations from code.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#programmatic-migrations`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`runner(options)` applies migrations with a connection URL or a node-postgres client.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "callbacks",
          title: "Callbacks before and after migrating",
          description:
            "Run code of the application before and after the migrations of a run, such as in their transaction.",
          research: research("migrations/running.md#callbacks-before-and-after-migrating"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Run your code around `migrate`, in a transaction with it when the code must commit with the migrations.",
              href: "/migrations/applying",
            },
            drizzle: {
              status: "unsupported",
              note: "The configuration of `migrate` has no callbacks.",
              href: `${drizzle}/drizzle-orm/src/postgres/migrator.ts#L7-L13`,
            },
            kysely: {
              status: "unsupported",
              note: "`MigratorProps` has no callbacks.",
              href: `${kysely}/src/migration/migrator.ts`,
            },
            prisma: {
              status: "unsupported",
              note: "Its commands have no callbacks of the application.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "supported",
              note: "`beforeMigrate` and `afterMigrate` run around the batch; `afterChangeCommit` runs after migration commits.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L279-L301`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The options of the runner have no callbacks.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "cli",
          title: "Command line",
          description: "Apply, roll back, and create migrations from a terminal.",
          research: research("migrations/running.md#command-line"),
          cells: {
            kern: {
              status: "supported",
              note: "`new` can create a migration from a template of your own.",
              href: "/migrations/cli",
            },
            drizzle: {
              status: "limited",
              note: "`generate` creates SQL migrations and `migrate` applies them; there is no rollback command.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "external",
              note: "The separate library kysely-ctl creates, applies, and rolls back migrations.",
              href: `${kyselyCtl}/README.md#migrate`,
            },
            prisma: {
              status: "limited",
              note: "`migrate dev` generates migrations and `migrate deploy` applies them; `reset` rebuilds a database instead of rolling migrations back.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#prisma-migrate`,
            },
            rakeDb: {
              status: "supported",
              note: "`new`, `up` and `down` create, apply and roll back migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`create`, `up`, `down` and `redo` are CLI commands.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
            },
          },
        },
        {
          id: "migration-status",
          title: "Migration status",
          description: "List the applied and the pending migrations of a history in a schema.",
          research: research("migrations/running.md#migration-status"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#status" },
            drizzle: {
              status: "unsupported",
              note: "No command lists the pending migrations; the table of the history has a row for each applied one.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "supported",
              note: "`getMigrations()` returns migrations and their execution timestamps, if applied.",
              href: `${kysely}/src/migration/migrator.ts#L70-L105`,
            },
            prisma: {
              status: "supported",
              note: "`migrate status` compares the migration directory with `_prisma_migrations`.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-status`,
            },
            rakeDb: {
              status: "supported",
              note: "`status` lists applied and pending migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md#status-s`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "History rows identify applied files, and a dry run can print pending files; there is no dedicated status command listing both.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "applying-a-count",
          title: "Applying a limited number of migrations",
          description: "Apply only the first pending migrations, such as one at a time.",
          research: research("migrations/running.md#applying-a-limited-number-of-migrations"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "unsupported",
              note: "The PostgreSQL migrator runs every pending migration it loads.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "supported",
              note: "`migrateUp()` applies one pending migration.",
              href: `${kysely}/src/migration/migrator.ts#L245-L312`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate deploy` applies all pending migrations.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "supported",
              note: "`up N` or the programmatic `count` limits the number of pending migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md#up-or-migrate`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`count` limits the number of pending files; the CLI accepts a numeric argument to `up`.",
              href: `${nodePgMigrate}/src/runner.ts#L358-L365`,
            },
          },
        },
        {
          id: "named-target",
          title: "Migrating to a named migration",
          description:
            "Apply or roll back migrations until a migration given by its name is the last applied one.",
          research: research("migrations/running.md#migrating-to-a-named-migration"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Pass the number of migrations to `migrate` or `rollback`.",
              href: "/migrations/applying",
            },
            drizzle: {
              status: "unsupported",
              note: "Applies all pending migrations; it has no named target or down direction.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "supported",
              note: "`migrateTo(name)` moves up or down to the requested last migration.",
              href: `${kysely}/src/migration/migrator.ts#L154-L241`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate deploy` applies all pending migrations, with no named target.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "unsupported",
              note: "The public migrate and rollback calls accept a count, not the name of the last migration.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L194-L218`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`file` applies or rolls back only the named file, and `timestamp` makes the count a time up to which the migrations apply.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "rollbacks",
          title: "Rolling back migrations",
          description: "Undo the last applied migration, several of them, or all of them.",
          research: research("migrations/running.md#rolling-back-migrations"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#roll-back" },
            drizzle: {
              status: "unsupported",
              note: "Its migrations have no rollback.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "supported",
              note: "`migrateDown` undoes the last migration, and `migrateTo` the migrations after a named one or all of them, while a migration without `down` stays recorded as executed.",
              href: `${kysely}/src/migration/migrator.ts#L154-L241`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate resolve --rolled-back` updates the record of a failed migration, not the database objects of a successful one.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx`,
            },
            rakeDb: {
              status: "supported",
              note: "`down` rolls back one, a count, or all migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md#down-or-rollback`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`down` undoes a count of migrations, or those after a time, by their `down` or by the reverses of their operations.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "redo",
          title: "Redoing a migration",
          description:
            "Undo the last applied migration and apply it again, such as while you write it.",
          research: research("migrations/running.md#redoing-a-migration"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#roll-back" },
            drizzle: {
              status: "unsupported",
              note: "There is no down direction to run before reapplying a migration.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "limited",
              note: "`migrateDown` and then `migrateUp` undo the last migration and apply it again.",
              href: `${kysely}/src/migration/migrator.ts#L245-L312`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate reset` drops or resets the database and reapplies the whole history, not just the last migration.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-reset`,
            },
            rakeDb: {
              status: "supported",
              note: "`redo` undoes and reapplies one migration or a count of migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md#redo`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`redo` runs `down` and then `up`, whose run can also apply other pending migrations.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
            },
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
            drizzle: {
              status: "unsupported",
              note: "No command prints the SQL of the pending migrations without running it.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "unsupported",
              note: "`Migrator` executes the migration callbacks; it has no SQL-only execution mode.",
              href: `${kysely}/src/migration/migrator.ts`,
            },
            prisma: {
              status: "limited",
              note: "`migrate diff --script` prints a schema difference; it does not print the exact pending SQL and data operations.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-diff`,
            },
            rakeDb: {
              status: "unsupported",
              note: "The CLI has no SQL-only mode for pending migrations.",
              href: `${orchid}/docs/src/guide/migration-commands.md`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`--dry-run` skips queued migration SQL; it still initializes the history, and direct queries in migration callbacks can run.",
              href: `${nodePgMigrate}/src/migration.ts#L339-L390`,
            },
          },
        },
        {
          id: "migrating-without-an-orm",
          title: "Migrating without an ORM",
          description:
            "Apply migrations with a database client alone, such as when the application queries the database with another library.",
          research: research("migrations/running.md#migrating-without-an-orm"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#without-a-db" },
            drizzle: {
              status: "limited",
              note: "Drizzle Kit applies migrations from the command line; the programmatic PostgreSQL API takes a Drizzle database.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "supported",
              note: "`Migrator` uses Kysely's database connection and does not need ORM model declarations.",
              href: `${kysely}/src/migration/migrator.ts`,
            },
            prisma: {
              status: "supported",
              note: "The deploy command applies SQL files without generating or running Prisma Client.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "supported",
              note: "It runs on an adapter of pqb, without the tables of Orchid ORM.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#programmatic-migrations`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "It runs over node-postgres without ORM models or an ORM client.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "failed-runs",
          title: "Atomic migration runs",
          description:
            "Apply the migrations of a run in one transaction, so that a failure rolls back all of them.",
          research: research("migrations/transactions.md#atomic-migration-runs"),
          cells: {
            kern: {
              status: "supported",
              note: "A migration outside a transaction commits the migrations before it, which stay applied when a later one fails.",
              href: "/migrations/applying",
            },
            drizzle: {
              status: "supported",
              note: "On transaction-capable PostgreSQL drivers, the pending SQL and its history entries run in one transaction; history setup runs first.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L207-L228`,
            },
            kysely: {
              status: "supported",
              note: "On PostgreSQL, one transaction wraps the run unless `disableTransactions` is set or an existing transaction is supplied.",
              href: `${kysely}/src/migration/migrator.ts#L502-L580`,
            },
            prisma: {
              status: "unsupported",
              note: "PostgreSQL deploy does not wrap the run in a transaction; transaction boundaries can be written in individual SQL scripts.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161`,
            },
            rakeDb: {
              status: "supported",
              note: "The default is one transaction for the run; `per-migration` changes the boundary.",
              href: `${orchid}/docs/src/guide/migration-commands.md#transaction-per-migration`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`singleTransaction` wraps pending changes, but a migration with `noTransaction()` breaks the boundary.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "outside-transaction",
          title: "Migrations outside a transaction",
          description:
            "Apply a migration that PostgreSQL rejects in a transaction, such as one with `CREATE INDEX CONCURRENTLY`.",
          research: research("migrations/transactions.md#migrations-outside-a-transaction"),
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
          research: research("migrations/transactions.md#migrations-outside-a-transaction"),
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
              status: "limited",
              note: "Each statement runs on its own, and a migration runs in a transaction only when its SQL begins and commits one.",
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
          research: research(
            "migrations/transactions.md#migrations-outside-a-transaction-inside-a-transaction",
          ),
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
          research: research("migrations/transactions.md#migrating-inside-a-transaction"),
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
          research: research(
            "migrations/transactions.md#migrating-in-a-transaction-of-another-library",
          ),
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
          research: research("migrations/transactions.md#indexes-built-and-dropped-concurrently"),
          cells: {
            kern: { status: "supported", href: "/migrations/outside-transaction" },
            drizzle: {
              status: "unsupported",
              note: "The PostgreSQL converter does not emit `CONCURRENTLY` for index creation; the standard PostgreSQL runner wraps pending work in a transaction.",
              href: `${drizzle}/drizzle-kit/src/dialects/postgres/convertor.ts#L512-L549`,
            },
            kysely: {
              status: "limited",
              note: "`createIndex` has no concurrent build, so a migration runs `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY` with `sql` in a call with `disableTransactions`.",
              href: `${kysely}/src/schema/create-index-builder.ts`,
            },
            prisma: {
              status: "limited",
              note: "A migration edited by hand runs `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY` outside the transactions that its SQL begins.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Both PostgreSQL transaction modes wrap the index statement in a transaction.",
              href: `${orchid}/docs/src/guide/migration-commands.md#transaction-per-migration`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`createIndex` and `dropIndex` take `concurrently`, in a migration with `noTransaction()`.",
              href: `${nodePgMigrate}/src/operations/indexes/createIndex.ts`,
            },
          },
        },
        {
          id: "failed-concurrent-index",
          title: "Retrying a failed concurrent index build",
          description:
            "Build an index concurrently again after a failed build, which leaves an index of its name that is not valid.",
          research: research(
            "migrations/transactions.md#indexes-that-a-failed-concurrent-build-left",
          ),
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
            prisma: {
              status: "limited",
              note: "After a failed build, `migrate resolve --rolled-back` lets `migrate deploy` run the migration again, whose SQL must drop the index that is not valid.",
              href: `${prismaDocs}/prisma-migrate/workflows/patching-and-hotfixing.mdx#option-1-mark-the-migration-as-rolled-back-and-re-deploy`,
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
          research: research("migrations/transactions.md#waiting-for-the-lock-of-a-target"),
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
          research: research("migrations/transactions.md#waiting-for-the-lock-of-a-target"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "unsupported",
              note: "The PostgreSQL migrator does not take a lock or wait for another migrator.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "unsupported",
              note: "It waits in `pg_advisory_lock`, whose snapshot a concurrent index build of the process that holds the lock waits for, until a `lock_timeout` of an hour.",
              href: `${kysely}/src/dialect/postgres/postgres-adapter.ts#L18-L32`,
            },
            prisma: {
              status: "unsupported",
              note: "A second `migrate deploy` waits in `pg_advisory_lock` with a snapshot that the concurrent build of the first waits for, until the second fails after 10 seconds.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L363-L388`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Both migration modes use transactions; the migrator cannot run a concurrent index build.",
              href: `${orchid}/docs/src/guide/migration-commands.md#transaction-per-migration`,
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
          research: research("migrations/histories.md#state-of-a-target"),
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
            rakeDb: {
              status: "supported",
              note: "The forward loop scans local migrations and skips recorded versions; a later recorded version alone is not a missing-local-file error.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L409-L485`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "An older checkout that still matches the prefix can run up even when the database has applied later files.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "out-of-order-migrations",
          title: "Detection of out-of-order migrations",
          description:
            "Reject a pending migration numbered before an applied one, such as one merged from another branch.",
          research: research("migrations/histories.md#detection-of-out-of-order-migrations"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying" },
            drizzle: {
              status: "unsupported",
              note: "The runner filters the local list by applied name, without checking that the applied names form a prefix.",
              href: `${drizzle}/drizzle-orm/src/migrator.utils.ts#L21-L30`,
            },
            kysely: {
              status: "supported",
              note: "By default, the executed names must form the first part of the sorted local history.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "unsupported",
              note: "Deploy selects migrations absent from the applied set; it does not require the existing history to form a prefix.",
              href: `${prismaEngines}/schema-engine/commands/src/commands/apply_migrations.rs`,
            },
            rakeDb: {
              status: "supported",
              note: "A pending version below the last applied one is rejected unless forced.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L513-L560`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "By default, applied names must match the prefix of local files; the order check can be disabled.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "out-of-order-applied",
          title: "Applying out-of-order migrations",
          description:
            "Apply a pending migration numbered before an applied one, such as one merged from another branch, rather than reject it.",
          research: research("migrations/histories.md#applying-out-of-order-migrations"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Give a migration that you merge a number after the migrations already applied anywhere.",
              href: "/migrations/applying",
            },
            drizzle: {
              status: "supported",
              note: "Pending folders are selected by name, including an older folder not yet in the history table.",
              href: `${drizzle}/drizzle-orm/src/migrator.utils.ts#L21-L30`,
            },
            kysely: {
              status: "supported",
              note: "`allowUnorderedMigrations` turns the check of the order off, and the `Migrator` applies the pending migrations.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "supported",
              note: "Deploy runs unapplied directories even if an applied directory has a later name.",
              href: `${prismaEngines}/schema-engine/commands/src/commands/apply_migrations.rs`,
            },
            rakeDb: {
              status: "limited",
              note: "`up force` for timestamped migrations rolls later migrations back and reapplies them in order, rather than applying the older one in place.",
              href: `${orchid}/docs/src/guide/migration-commands.md#up-or-migrate-force`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`checkOrder: false` applies a pending file that sorts before applied ones.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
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
              plan: backlog("changed-applied-migrations.md"),
            },
            drizzle: {
              status: "unsupported",
              note: "The history stores hashes, but ordinary v1 pending selection compares names, not hashes.",
              href: `${drizzle}/drizzle-orm/src/migrator.utils.ts#L21-L30`,
            },
            kysely: {
              status: "unsupported",
              note: "History checks names and order, not a checksum of the migration code.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "supported",
              note: "`migrate dev` rejects a migration whose checksum differs from that of its row, and `migrate deploy` warns about it.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/migration-histories.mdx#L50-L56`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Applied versions are skipped; the run does not compare the contents of the migration modules.",
              href: `${orchid}/packages/rake-db/src/commands/migrate-or-rollback.ts#L409-L485`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The history stores names and run times, not migration contents or checksums.",
              href: `${nodePgMigrate}/src/runner.ts#L261-L314`,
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
              status: "limited",
              note: "Apply the migrations to another database, then compare the schemas with `describeStructure` and `checkStructure`; no command does it.",
              href: "/migrations/structure",
              plan: backlog("checking-a-database-for-drift.md"),
            },
            drizzle: {
              status: "unsupported",
              note: "`drizzle-kit check` compares the tables with the snapshots of the migrations, not with a database.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/check-postgres.ts#L11-L30`,
            },
            kysely: {
              status: "unsupported",
              note: "Migration state checks the history table and provider; it does not compare the database schema with replayed migrations.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "supported",
              note: "`migrate dev` replays migrations in a shadow database and compares the resulting schema with development; `deploy` does not do this.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48`,
            },
            rakeDb: {
              status: "unsupported",
              note: "`db g` compares the database with the tables of Orchid ORM, not with the structure that the migrations build.",
              href: `${orchid}/docs/src/guide/generate-migrations.md`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The runner compares applied names with local files, not a replayed schema with the database.",
              href: `${nodePgMigrate}/src/runner.ts`,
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
          research: research("migrations/histories.md#the-same-migrations-for-any-schema"),
          cells: {
            kern: { status: "supported", href: "/migrations/applying#tenants" },
            drizzle: {
              status: "limited",
              note: "`migrationsSchema` creates and selects the schema of the history table; it does not rewrite destinations in migration SQL.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "limited",
              note: "`migrationTableSchema` creates and names the schema of its table, and the migrations apply to the schemas that they name or to the search path of the connection.",
              href: `${kysely}/src/migration/migrator.ts#L810-L861`,
            },
            prisma: {
              status: "limited",
              note: "The connection URL names the default schema, and SQL that names a schema does not follow it.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L297-L330`,
            },
            rakeDb: {
              status: "supported",
              note: "`transactionSearchPath` sets the search path of the migrations, such as to the schema of a tenant, and `migrationsTable` names a table of versions in that schema, which is created when missing.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L86-L112`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`schema` sets the search path of the migrations, and `createSchema` creates the schema.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "schemas-at-once",
          title: "Different schemas migrated concurrently",
          description:
            "Migrate different schemas of a database at once, such as those of tenants, each under a lock of its own.",
          research: research("migrations/transactions.md#locks-of-targets"),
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
            drizzle: {
              status: "unsupported",
              note: "`migrate` applies the migrations of a configuration to one database.",
              href: `${drizzle}/drizzle-orm/src/postgres/migrator.ts#L7-L13`,
            },
            kysely: {
              status: "unsupported",
              note: "A `Migrator` applies its migrations to one database.",
              href: `${kysely}/src/migration/migrator.ts#L810-L861`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate deploy` applies the migrations to the database of its configuration.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "limited",
              note: "The programmatic guide loops over tenant schemas; CLI multi-database configuration takes connection options, not a tenant discovery function.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L303-L344`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "A run applies the migrations with one search path.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "package-migrations",
          title: "Migrations shipped in a package",
          description:
            "Ship the migrations of a library in its package so that applications apply them from code.",
          research: research("migrations/histories.md#migrations-of-a-package"),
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
          research: research("migrations/histories.md#histories-of-one-schema"),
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
          research: research("migrations/histories.md#history-table-of-a-chosen-name"),
          cells: {
            kern: { status: "supported", href: "/migrations/writing#list-the-migrations" },
            drizzle: {
              status: "supported",
              note: "`migrationsTable` selects the name; `migrationsSchema` selects its schema.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "supported",
              note: "`migrationTableName` selects the history table name.",
              href: `${kysely}/src/migration/migrator.ts#L810-L861`,
            },
            prisma: {
              status: "unsupported",
              note: "The schema engine uses the fixed name `_prisma_migrations`.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39`,
            },
            rakeDb: {
              status: "supported",
              note: "`migrationsTable` sets the table name and may qualify it with a schema.",
              href: `${orchid}/docs/src/guide/migration-programmatic-use.md#L245-L252`,
            },
            nodePgMigrate: {
              status: "supported",
              note: "`migrationsTable` names the table, and `migrationsSchema` its schema.",
              href: `${nodePgMigrate}/src/runner.ts#L261-L314`,
            },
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
          research: research("migrations/histories.md#replacing-a-history"),
          cells: {
            kern: { status: "supported", href: "/migrations/squashing" },
            drizzle: {
              status: "unsupported",
              note: "`migrate` applies a baseline whose name has no row, also on a database that has its changes, and `drizzle-kit pull --init` records it only on a database without applied migrations.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L207-L220`,
            },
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
          research: research("migrations/histories.md#rolling-back-a-replaced-history"),
          cells: {
            kern: { status: "supported", href: "/migrations/squashing#roll-back" },
            drizzle: {
              status: "unsupported",
              note: "Neither ordinary nor consolidated SQL migrations have a down direction.",
              href: `${drizzle}/drizzle-orm/src/migrator.ts#L41-L67`,
            },
            kysely: {
              status: "unsupported",
              note: "Replacing applied names with a baseline is not supported by the history check.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "unsupported",
              note: "The consolidated migration, like an ordinary migration, has no down direction.",
              href: `${prismaDocs}/prisma-migrate/workflows/generating-down-migrations.mdx`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Pull can create an initial migration, but there is no rollback workflow that links a replacement baseline to the migrations it replaces.",
              href: `${orchid}/docs/src/guide/migration-commands.md#pull`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "Rollback requires the original applied file definitions; there is no built-in mapping from a squashed file to them.",
              href: `${nodePgMigrate}/src/runner.ts#L316-L380`,
            },
          },
        },
        {
          id: "baseline-command",
          title: "Baselines written by a command",
          description: "Create the migration of a baseline with a command rather than by hand.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the baseline as an ordinary migration.",
              href: "/migrations/squashing#write-the-baseline",
              plan: backlog("writing-and-checking-a-baseline.md#writing"),
            },
            drizzle: {
              status: "supported",
              note: "`pull --init` generates an initial migration from a database and records it as applied.",
              href: `${drizzle}/drizzle-kit/src/cli/schema.ts#L995-L1028`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` writes no baseline, which is a migration of its provider.",
              href: `${kysely}/site/docs/migrations.mdx`,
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
            nodePgMigrate: {
              status: "unsupported",
              note: "`create` writes a template, not an introspected baseline.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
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
            drizzle: {
              status: "unsupported",
              note: "`check` checks snapshot conflicts; it does not replay a consolidated baseline and its originals and compare the results.",
              href: `${drizzle}/drizzle-kit/src/cli/schema.ts#L606-L631`,
            },
            kysely: {
              status: "unsupported",
              note: "History checks names and order, not schema equivalence.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "limited",
              note: "`migrate diff` can compare structures built from two migration directories using a shadow database; the squash workflow does not run that comparison automatically.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-diff`,
            },
            rakeDb: {
              status: "unsupported",
              note: "Pull writes a migration from the current structure; it does not compare a replay of that baseline with the original history.",
              href: `${orchid}/docs/src/guide/migration-commands.md#pull`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The runner does not replay a consolidated baseline and originals to compare their resulting structures.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "adopting-a-database",
          title: "Migrations marked as applied on an existing schema",
          description:
            "Record migrations as applied without running them on a schema that already has their changes, such as one that another tool has built.",
          research: research("migrations/histories.md#adopting-a-schema-of-another-migrator"),
          cells: {
            kern: {
              status: "supported",
              note: "`adoptOrCreate` records the first migration as applied and, by default, compares the existing schema with the one that the migration builds.",
              href: "/migrations/adopting",
            },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit pull --init` writes a migration of the database and records it as applied, only on a database without applied migrations.",
              href: `${drizzle}/drizzle-kit/src/cli/schema.ts#L995-L1028`,
            },
            kysely: {
              status: "unsupported",
              note: "No call records a migration without running its `up`.",
              href: `${kysely}/src/migration/migrator.ts#L754-L765`,
            },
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
          research: research("migrations/histories.md#renumbering-migrations"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Before a migration is applied anywhere, give it a number after the migrations already applied on any schema: `migrate` rejects a pending migration before an applied one.",
              href: "/migrations/applying",
            },
            drizzle: {
              status: "unsupported",
              note: "The runner identifies migrations by folder name; it has no command to renumber pending folders after the applied history.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` has no command line, and sorts the migrations of its provider by name.",
              href: `${kysely}/src/migration/migrator.ts#L582-L678`,
            },
            prisma: {
              status: "unsupported",
              note: "The migration CLI has no command to renumber pending directories.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#prisma-migrate`,
            },
            rakeDb: {
              status: "supported",
              note: "`rebase` and `change-ids`.",
              href: `${orchid}/docs/src/guide/migration-commands.md#rebase`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "No command renumbers migrations.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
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
            "Apply each migration that can be undone, roll it back, check that the structure of the schema is the same as before it, and apply it again.",
          research: research("migrations/verification.md#verifying-a-history"),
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
          research: research("migrations/verification.md#verification-without-lasting-changes"),
          cells: {
            kern: { status: "supported", href: "/migrations/testing" },
            drizzle: {
              status: "limited",
              note: "`migrate` given a transaction applies the migrations in a savepoint of it, which the caller can roll back.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg.ts#L11-L20`,
            },
            kysely: {
              status: "limited",
              note: "A `Migrator` given a transaction applies the migrations in it, which the caller can roll back.",
              href: `${kysely}/src/migration/migrator.ts#L502-L580`,
            },
            prisma: {
              status: "limited",
              note: "`migrate dev` applies the history to a shadow database, which it creates again for each run.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48`,
            },
            rakeDb: {
              status: "external",
              note: "rake-db-testing runs verification in a temporary schema and always rolls back.",
              href: `${rakeDbTesting}/src/verify-migrations.ts#L39-L69`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The runner applies migrations to the database of its connection.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
        {
          id: "data-tests",
          title: "Tests of data changes",
          description: "Test how a migration changes the rows that the schema has before it.",
          research: research("migrations/verification.md#tests-of-data-changes"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#check-how-a-migration-changes-data",
            },
            drizzle: {
              status: "unsupported",
              note: "`migrate` applies every pending migration, so a test can insert rows only before the first pending one.",
              href: `${drizzle}/drizzle-orm/src/postgres/migrator.ts#L7-L13`,
            },
            kysely: {
              status: "limited",
              note: "`migrateTo` applies the migrations up to the one before a migration, so a test of your own can insert rows, apply the migration, and check them.",
              href: `${kysely}/src/migration/migrator.ts#L154-L241`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate deploy` applies every pending migration, so a test can insert rows only before the first pending one.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "external",
              note: "Scenarios of rake-db-testing.",
              href: `${rakeDbTesting}/src/migration-scenario.ts#L17`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`count` stops a run before a migration, so a test of your own can insert rows, apply the migration, and check them.",
              href: `${nodePgMigrate}/src/runner.ts#L358-L365`,
            },
          },
        },
        {
          id: "failing-migration-tests",
          title: "Tests of migrations that fail",
          description:
            "Check that a migration rejects invalid data, such as duplicate values when it adds a unique index.",
          research: research("migrations/verification.md#tests-of-migrations-that-fail"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#check-how-a-migration-changes-data",
            },
            drizzle: {
              status: "unsupported",
              note: "`migrate` applies every pending migration, so a test can insert rows only before the first pending one.",
              href: `${drizzle}/drizzle-orm/src/postgres/migrator.ts#L7-L13`,
            },
            kysely: {
              status: "limited",
              note: "`migrateTo` applies the migrations up to the one before a migration, so a test of your own can insert invalid rows and check the error of applying the migration.",
              href: `${kysely}/src/migration/migrator.ts#L154-L241`,
            },
            prisma: {
              status: "unsupported",
              note: "`migrate deploy` applies every pending migration, so a test can insert rows only before the first pending one.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-deploy`,
            },
            rakeDb: {
              status: "external",
              note: "A rake-db-testing scenario can prepare invalid rows and check the error with `assertUpError`.",
              href: `${rakeDbTesting}/src/migration-scenario.ts`,
            },
            nodePgMigrate: {
              status: "limited",
              note: "`count` stops a run before a migration, so a test of your own can insert invalid rows and check the error of applying the migration.",
              href: `${nodePgMigrate}/src/runner.ts#L358-L365`,
            },
          },
        },
        {
          id: "irreversible-migrations",
          title: "Verifying irreversible migrations",
          description:
            "Verify a history with migrations that cannot be undone, such as one that adds a value to an enum type, by applying them without rolling them back.",
          research: research("migrations/verification.md#verifying-irreversible-migrations"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#migrations-that-cannot-be-undone",
            },
            drizzle: {
              status: "unsupported",
              note: "Neither Drizzle Kit nor the migrator verifies migrations.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` has no verification of migrations.",
              href: `${kysely}/src/migration/migrator.ts#L154-L241`,
            },
            prisma: {
              status: "supported",
              note: "`migrate dev` applies the history to a shadow database, which needs no rollback.",
              href: `${prismaDocs}/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48`,
            },
            rakeDb: {
              status: "unsupported",
              note: "rake-db-testing's verifier runs down and up for each migration; it has no forward-only mode.",
              href: `${rakeDbTesting}/src/verify-migrations.ts#L39-L69`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "It has no verification of migrations, and `redo` runs `down` and `up` of the last migration.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts#L655-L659`,
            },
          },
        },
        {
          id: "verifying-changes-outside-a-transaction",
          title: "Verification that runs the changes outside a transaction",
          description:
            "Verify the changes that a migration makes outside a transaction as they run in production.",
          research: research("migrations/verification.md#verifying-changes-outside-a-transaction"),
          cells: {
            kern: {
              status: "supported",
              href: "/migrations/testing#verify-changes-outside-a-transaction",
            },
            drizzle: {
              status: "unsupported",
              note: "The usual PostgreSQL migrator runs the pending SQL in a transaction and has no separate verifier.",
              href: `${drizzle}/drizzle-orm/src/up-migrations/pg-program.ts#L207-L228`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` has no verification of migrations.",
              href: `${kysely}/src/migration/migrator.ts#L502-L580`,
            },
            prisma: {
              status: "limited",
              note: "`migrate dev` applies the history to a shadow database as `migrate deploy` applies it, without a transaction of its own.",
              href: `${prismaEngines}/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L698-L710`,
            },
            rakeDb: {
              status: "unsupported",
              note: "rake-db-testing runs its verifier inside a transaction, and rake-db wraps migrations in transactions.",
              href: `${rakeDbTesting}/src/verify-migrations.ts#L39-L69`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "It has no verification of migrations.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts#L655-L659`,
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
          research: research("migrations/scope.md#commands-that-create-and-drop-databases"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Create and drop databases with the tools of PostgreSQL, such as `createdb`, or code of your own.",
            },
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit works against the database you provision; its CLI does not create or drop PostgreSQL databases.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "unsupported",
              note: "The schema API creates schemas and tables, not PostgreSQL databases.",
              href: `${kysely}/src/schema/schema-module.ts`,
            },
            prisma: {
              status: "supported",
              note: "`migrate reset` recreates the development database or schema, and `migrate deploy` creates the database if needed.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#migrate-reset`,
            },
            rakeDb: {
              status: "supported",
              note: "Its commands create, drop, and reset a database.",
              href: `${orchid}/docs/src/guide/migration-commands.md#create-and-drop-a-database`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The runner connects to an existing PostgreSQL database; the CLI can create schemas, not databases.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
            },
          },
        },
        {
          id: "seeding",
          title: "Seed commands",
          description:
            "Fill a database with initial or development data by a command of the migrator.",
          research: research("migrations/scope.md#seed-commands"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Run a seed script of your own.",
            },
            drizzle: {
              status: "unsupported",
              note: "Drizzle Kit has no seed command.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "external",
              note: "The separate library kysely-ctl creates and runs seeds.",
              href: `${kyselyCtl}/README.md#seed`,
            },
            prisma: {
              status: "supported",
              note: "`prisma db seed` runs the configured seed command.",
              href: `${prismaDocs}/reference/prisma-cli-reference.mdx#db-seed`,
            },
            rakeDb: {
              status: "limited",
              note: "An application registers a seed function as a command of the rake-db command line.",
              href: `${orchid}/docs/src/guide/migration-setup-and-overview.md#seeds`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "It has no seed command.",
              href: `${nodePgMigrate}/bin/node-pg-migrate.ts`,
            },
          },
        },
        {
          id: "other-databases",
          title: "Databases other than PostgreSQL",
          description: "Apply migrations to MySQL, SQLite, or another database.",
          research: research("migrations/scope.md#databases-other-than-postgresql"),
          cells: {
            kern: { status: "unsupported", note: "kern-migrations is built for PostgreSQL alone." },
            drizzle: {
              status: "supported",
              note: "Drizzle Kit also has MySQL, SQLite and other dialects.",
              href: `${drizzle}/drizzle-kit/src/cli/index.ts#L110-L119`,
            },
            kysely: {
              status: "supported",
              note: "The migrator uses the configured dialect, including MySQL and SQLite.",
              href: `${kysely}/src/migration/migrator.ts#L502-L580`,
            },
            prisma: {
              status: "supported",
              note: "Prisma Migrate also migrates MySQL, SQLite, and SQL Server.",
              href: `${prismaDocs}/reference/supported-databases.mdx`,
            },
            rakeDb: {
              status: "unsupported",
              note: "rake-db's documented adapters target PostgreSQL.",
              href: `${orchid}/docs/src/guide/migration-setup-and-overview.md#setup`,
            },
            nodePgMigrate: {
              status: "unsupported",
              note: "The runner uses node-postgres and PostgreSQL-specific SQL.",
              href: `${nodePgMigrate}/src/runner.ts`,
            },
          },
        },
      ],
    },
  ],
})
