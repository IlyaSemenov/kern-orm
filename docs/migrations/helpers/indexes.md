# Indexes

Create an index of the columns of a table, and drop it with the same arguments:

```ts
import { createIndex, defineMigration } from "kern-migrations"

export default defineMigration(createIndex("form", ["slug"], { unique: true }))
```

- `createIndex(table, columns, options)` and `dropIndex` with the same arguments; the options are `name`, `unique`, `nullsNotDistinct`, `using`, `include`, [`with`](#storage-parameters), `where`, and [`concurrently`](../outside-transaction).
- `renameIndex(from, to)`, which also renames the primary key, the unique constraint, or the exclusion constraint that the index belongs to.
- `createSingletonIndex(table, { name })` and `dropSingletonIndex` with the same arguments, which create and drop a unique index of `(true)` that keeps a table to at most one row, such as a [singleton table](../../orm/singleton-tables) of the ORM.

## Storage parameters

To set the [storage parameters](https://www.postgresql.org/docs/18/sql-createindex.html#SQL-CREATEINDEX-STORAGE-PARAMETERS) of an index, pass their SQL in `with`.
For example, build a GIN index without a pending list:

```ts
createIndex("form", ["tags"], { using: "gin", with: "fastupdate = off" })
```

Separate several parameters with commas, without parentheses around them.

## Index names

`createIndex` names an index as PostgreSQL names an index without a name, such as `form_name_idx`, and `dropIndex` with the same arguments finds it.
Pass `name` for an index of expressions, such as `["lower(email)"]`.

`createSingletonIndex` names an index `<table>_singleton_idx`.
Pass `name` when the name that a helper gives would be longer than 63 bytes, which PostgreSQL truncates.
