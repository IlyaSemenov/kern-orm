---
aside: false
---

<script setup>
import { ComparisonMatrix } from "vitepress-comparison"
import { ormMatrix } from "../.vitepress/comparison/orm"
</script>

# Comparison

Comparisons: kern-orm · [kern-migrations](../migrations/comparison)

## When kern-orm fits

kern-orm is a fully typed query builder for PostgreSQL with ambient transactions and single-query relation loading.

Key capabilities:

- [Nested related records](./queries/relations), typed and loaded in one SQL statement.
- [Transactions shared across function calls](./transactions) without passing a transaction object.
- [One `db` for a schema per tenant](./multiple-schemas), with the same table declarations and queries.
- [Tests in transactions that roll back](./testing), including the transactions of the tested code.
- [Records of tables from SQL statements](./queries/sql-tables#rows-of-tables), decoded by the declared types of your columns.

## When kern-orm does not fit

Choose another library when you need:

- Databases other than PostgreSQL.
- Migrations generated from your table declarations: with kern-migrations, you write each migration with helpers, SQL, or TypeScript.
- A stable API: kern-orm is in early development, and its API changes between minor versions.

## Features

The matrix compares kern-orm with Drizzle ORM, Kysely, Prisma ORM, and Orchid ORM.
Hover over, focus, or tap a feature to see what it means, and an icon to see what a library does.

<ComparisonMatrix :matrix="ormMatrix" />

## About this comparison

- Each project includes its official packages, even when you install them separately.
  “Separate library” means a feature requires a third-party library.
- The kern-orm column includes kern-db, which kern-orm installs, and the optional [Kern libraries](../ecosystem) `kern-migrations`, `@kern-orm/pagination` and `@kern-orm/reorder`.
- The matrix compares the versions under the names of the libraries, as of November 2026, by their documentation and sources; a cell checked in another version names it.
- A question mark marks a feature not reviewed yet for a library, which it may have.
- The [research](https://github.com/IlyaSemenov/kern-orm/tree/main/contributing/comparison) behind the matrix records each scenario with its sources, including differences of implementation and edge cases that the matrix leaves out:
  - [Queries](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/queries.md)
  - [Filters and expressions](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/expressions.md)
  - [Aggregates and groups](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/aggregates.md)
  - [Converting results](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/results.md)
  - [Nested rows](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/nested-rows.md)
  - [SQL generation](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/sql.md)
  - [Mutations](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/mutations.md)
  - [Queries of SQL text](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/sql-queries.md)
  - [Tables and schemas](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/schemas.md)
  - [Transactions](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/transactions.md)
  - [Errors](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/errors.md)
  - [Testing](https://github.com/IlyaSemenov/kern-orm/blob/main/contributing/comparison/testing.md)
  - [Migrations](https://github.com/IlyaSemenov/kern-orm/tree/main/contributing/comparison/migrations)
- To report a wrong or outdated cell, [open an issue](https://github.com/IlyaSemenov/kern-orm/issues).
