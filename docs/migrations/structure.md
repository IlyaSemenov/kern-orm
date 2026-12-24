# Checking the Database Structure

To check a database, such as production, for schema drift, run its applied migrations on an empty database and compare the two:

```ts
import { checkStructure, describeStructure, migrate } from "kern-migrations"

import { checkDb } from "./check-db.ts"
import { db } from "./db.ts"
import { migrations } from "./migrations.ts"

await migrate(checkDb, migrations)
const expected = await describeStructure(checkDb)
const actual = await describeStructure(db)
checkStructure(actual, expected)
```

`checkDb` is a `Db` of the empty database, such as one on your test server.
Use a version of `migrations` that contains exactly the migrations [applied](./applying#status) to the database that you check.
Use the same major version of PostgreSQL and the same schema name, such as `public`.
If your migrations expect extensions to exist, create them in the same schemas first.

When the structures differ, `checkStructure` throws a `StructureMismatchError`:

```
The structure of schema public differs from the expected one (- expected, + actual):
  - column form.slug text NOT NULL
  + column form.slug text
  + index CREATE INDEX form_slug_idx ON public.form USING btree (slug)
```

`describeStructure` reads the PostgreSQL catalogs, not the rows of your tables.
It describes tables with their columns in order, constraints, indexes, triggers, rules, policies, and statistics, as well as views, sequences, types, functions, collations, and the schema itself, with owners and privileges.
It leaves out comments, tablespaces, versions of collations, and the objects of extensions.

A minor version of kern-migrations may report new object kinds.
If you switch on `object` in the output of `describeStructure` or in a difference from `checkStructure`, include a `default` case.

## Owners

`describeStructure` expects the connected role to own the schema and its objects, so databases with different owners match.
When you connect as another role, such as a read-only one, pass the owner and the schema:

```ts
const actual = await describeStructure(db, { owner: "app", schemaName: "public" })
```

## Accept differences

To accept some differences, such as the table of versions of another migrator or a view that only production has, pass `acceptDifference`.
`checkStructure` calls it with each difference and accepts those for which it returns `true`:

```ts
checkStructure(actual, expected, {
  acceptDifference: difference =>
    difference.type === "unexpected" &&
    ((difference.object === "table" && difference.name === "south_migrationhistory") ||
      difference.object === "view"),
})
```

Each difference has:

- `type`: `missing` for an object that only the expected structure has, `unexpected` for one that only the actual structure has, and `changed` for one that differs between them.
- `object`: the kind of the object, such as `table`, `column`, or `index`, or `column order` when the columns that both structures have are in another order.
- `name`: the name of the object.
- `table`: the table, view, or type that the object belongs to; for a table, a view, or a type, its own name.
- `expected`: the definition of the object in the expected structure, unless it is `unexpected`.
- `actual`: the definition in the actual structure, unless it is `missing`.

An extra or a missing table is one difference: when you accept it, you also accept its columns, indexes, constraints, and triggers, such as a foreign key to another table.
