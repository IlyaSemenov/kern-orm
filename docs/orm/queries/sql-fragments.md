# SQL Fragments

For a condition, a value, or an order that operators and functions do not cover, write it with the `sql` template in the callback of a query:

```ts
import { sql } from "kern-orm"

await db.form.where(form => sql`${form.name} ~ ${"^draft [0-9]+$"}`).select("id")
```

Here, `${form.name}` becomes the column, `"form"."name"`, and the pattern becomes a query parameter.
Interpolate an array or a JSON object with [`param`](../types#types-in-queries) and its type, such as `param(t.array(t.uuid), ids)`.

A fragment goes wherever an expression does: in [`select`](./selecting#fields), [`orderBy`](./sorting#expressions), and the values of an [insert](./mutations#inserting) or an [update](./mutations#updating).
To run a whole statement that queries do not cover, see [SQL Statements](./sql-statements).

## Types of fragments

For the operators of a type, build the fragment with a type from `kern-orm/types`.
The fragment then also encodes compared values with that type and reads its result with it.
The type adds no SQL cast:

```ts
import * as t from "kern-orm/types"

await db.field
  .where(field => sql(t.text)`concat_ws(' ', ${field.label}, ${field.hint})`.ilike("%email%"))
  .select("id")
```

A selected fragment needs such a type, such as `slug` of [Fields](./selecting#fields).

Conditions, comparisons, and values of an insert or update accept a fragment without a type, including one stored in a variable:

```ts
const numberedDraft = sql`name ~ '^draft [0-9]+$'`
const now = sql`now()`

await db.form.where(numberedDraft).update({ updatedAt: now })
```

A fragment without a type has the operators `eq`, `ne`, `in`, `isNull`, and `isNotNull`.
TypeScript treats its value as possibly `NULL` in comparisons and functions such as [`coalesce`](./expressions#type-of-the-result).
When the SQL guarantees a value, use `now.assumeNotNull()` to tell TypeScript.
If the SQL returns `NULL` anyway, a comparison typed as `boolean` can return `null`.

The comparison methods infer nullability from their operands.
Some comparisons can return `NULL` even for two non-null operands, as in `ROW(1, NULL) = ROW(1, NULL)` ([PostgreSQL row comparisons](https://www.postgresql.org/docs/18/functions-comparisons.html#ROW-WISE-COMPARISON)).
To read the result as `boolean | null`, give the whole comparison a nullable Boolean type, as in `` sql(t.boolean.nullable())`${left} = ${right}` ``.

To read the database time in JavaScript, wrap the same `now` fragment in `sql(t.timestamptz)`:

```ts
const { databaseTime } = await db.$select({
  databaseTime: sql(t.timestamptz)`${now}`,
})
// databaseTime: string
```

## Tables and queries in fragments

A query interpolated into a fragment becomes a subquery in parentheses, or its value for a query of one value, such as of an [aggregate](./aggregates#aggregates), as in [SQL statements](./sql-statements#queries-in-statements).

To write SQL that reads a table directly, such as to pick a random sample of about 1% of the submissions, interpolate its table of `db`, which becomes its name:

```ts
await db.submission
  .where(
    submission =>
      sql`${submission.id} IN (SELECT id FROM ${db.submission} TABLESAMPLE BERNOULLI (1))`,
  )
  .select("id")
```

## Fragments from functions

To share a part of SQL between queries and statements, such as a condition, return it from a function as a fragment of `sql`, and interpolate the result:

```ts
import { aliasOf, sql } from "kern-orm"
import type { SqlPart } from "kern-orm"

/** Condition of a time earlier than `days` days ago. */
function isOlderThan(time: SqlPart, days: number) {
  return sql`${time} < now() - make_interval(days => ${days})`
}

await db.submission.where(submission => isOlderThan(submission.createdAt, 90)).delete()

const s = aliasOf(db.submission, "s")

await db.$query`DELETE FROM ${s} WHERE ${isOlderThan(s.createdAt, 90)}`
await db.$query`DELETE FROM import_log WHERE ${isOlderThan(sql`finished_at`, 7)}`
```

Type a part of SQL that a function takes as `SqlPart`: an expression, such as a column of a query, a fragment of `sql`, or a column of an [alias](./sql-tables#columns-of-tables-under-an-alias), or a fragment of `kern-orm/db`, such as of [`literal`](./sql-statements#values-in-statements-without-parameters) or `columnsOf`.
To pass something else that a statement interpolates, such as a table of `db` or a table under an alias for the source that a function reads in `FROM`, pass a fragment of `sql` that interpolates it, such as ``sql`${db.submission}` ``.

To take the rows of a common table expression that a function reads, see [Rows passed to functions](./sql-tables#rows-passed-to-functions).

Build the fragments of an application with `sql`, [`joinSql`](./sql-statements#lists), [`identifier`](./sql-statements#names-known-at-runtime), [`unsafeSql`](./sql-statements#values-in-statements-without-parameters), and `param` of `kern-orm`, each of which returns an expression.

To bind a value once wherever a statement repeats it, such as the time that several conditions compare with, create it with `param` and its type, and interpolate that expression at each place.

The functions of the same names of `kern-orm/db` build fragments for statements that run without the ORM, such as of a [migration](../../migrations/writing) or of [`database.query`](../../database/sql#sql-fragments).
To share a fragment between such a statement and a statement of a `Db`, build it with the functions of `kern-orm/db`, whose `SqlFragment` both statements take.
`sql` of `kern-orm/db` takes fragments of `kern-orm/db` and values of parameters, and no expression.
