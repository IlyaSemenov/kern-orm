---
aside: false
---

<script setup>
import { ComparisonMatrix } from "vitepress-comparison"
import { migrationsMatrix } from "../.vitepress/comparison/migrations"
</script>

# Comparison

Comparisons: [kern-orm](../orm/comparison) · kern-migrations

## When kern-migrations fits

kern-migrations applies migrations that you write in TypeScript, with helpers that build their own rollback, from the code of your application.

Key capabilities:

- [Helpers that build their rollback](./helpers/), such as `createTable` and `dropColumn`, so that a migration of helpers needs no `down`.
- [Steps of SQL and TypeScript code](./writing#sql-steps) beside the helpers of a migration, such as to fill a new column.
- [Migrating from your application](./applying), such as when it starts, in one transaction, with each migration applied once when several instances start together.
- [Tests that every migration rolls back](./testing) to the previous structure of the schema, and tests of how a migration changes data.
- [The same migrations for every tenant](./applying#tenants), each in a schema of its own, also in the transaction that creates the tenant.
- [Migrations shipped in a package](./package-migrations), with a history of their own beside that of the application.

## When kern-migrations does not fit

Choose another migrator when you need:

- Migrations generated from your table declarations: with kern-migrations, you write each migration with helpers, SQL, or TypeScript.
- Databases other than PostgreSQL.
- A stable API: kern-migrations is in early development, and its API changes between minor versions.

## Features

The matrix compares kern-migrations with Drizzle Kit and the migrator of Drizzle ORM, the `Migrator` of Kysely, Prisma Migrate, rake-db, and node-pg-migrate.
Hover over, focus, or tap a feature to see what it means, and an icon to see what a migrator does.

<ComparisonMatrix :matrix="migrationsMatrix" />

## About this comparison

- The column of Drizzle ORM covers Drizzle Kit and the migrator of Drizzle ORM, the column of Kysely its `Migrator`, and the column of Prisma ORM Prisma Migrate.
- The matrix compares the versions under the names of the projects, as of December 2026, by their documentation and sources; a cell checked in another version names it.
- The [research](https://github.com/IlyaSemenov/kern-orm/tree/main/contributing/comparison/migrations) behind the matrix records each scenario with its sources, including differences of implementation, edge cases that the matrix leaves out, and migrators of other languages, such as Django, Rails, and Alembic.
  For a feature that kern-migrations lacks and plans, the item of the backlog that its cell links keeps the research instead.
- To report a wrong or outdated cell, [open an issue](https://github.com/IlyaSemenov/kern-orm/issues).
