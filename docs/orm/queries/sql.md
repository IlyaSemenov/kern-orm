# SQL Statements

To run SQL that queries do not cover, write the statement with the `db.$query` template and await it:

```ts
const updatedCount = await db.$query`
  UPDATE ${db.form} SET published = true
  WHERE id IN (SELECT form_id FROM ${db.field} GROUP BY form_id HAVING count(*) >= ${3})
`
// updatedCount: number
```

It resolves to the number of rows that PostgreSQL reports for the statement, such as the updated rows.
To require exactly one such row, such as when updating a record by its key, add `take`: it rejects with `NotFoundError` without the row, unless you add `optional`.

Interpolated values become query parameters, [`sql` fragments](./filtering#sql-fragments) stay SQL, a table or a [sequence](../sequences) of `db`, such as `db.form`, becomes its name in the PostgreSQL schema of `db`, and [another query](#queries-in-statements) becomes a subquery.
The statement runs in the current [transaction](../transactions), like any query.

## Rows

To get the rows that the statement returns, pass the types of their columns to `select`:

```ts
import * as t from "kern-orm/types"

const forms = await db.$query`
  INSERT INTO ${db.form} (id, name, published) VALUES (${formId}, ${name}, ${false})
  ON CONFLICT (id) DO UPDATE SET name = excluded.name
  RETURNING id, name, (xmax = 0) AS inserted
`.select({
  id: t.uuid,
  name: t.text,
  inserted: t.boolean,
})
// forms: { id: string; name: string; inserted: boolean }[]
```

Here, `select` reads each field from the column of its name, whatever their order.
Give a column that can be `NULL` a [nullable](../types#nullable-values) type.

To get one row, add `take`, and `optional` or `nullable` when the row may be missing, as for [one row](./selecting#one-row) of a query.
`take` adds no `LIMIT` to the statement, so it rejects several rows.

kern-orm checks the rows after the statement runs, so a statement that rejects in `take` or while decoding its rows has already made its change.
To undo the change with the error, run the statement in a [transaction](../transactions).

To get the values of a single column, pass its type to `pluck`, or to `get` for one value:

```ts
const total = await db.$query`SELECT count(*) FROM ${db.form}`.get(t.integer)
// total: number
```

## Rows of tables

To get the rows of a table from a statement without listing its columns in the SQL and again in `select`, take the columns of the table with `columnsOf`, interpolate them into the statement, and pass them to `select` as a field:

```ts
import { columnsOf } from "kern-orm"

const form = columnsOf(db.form, "*")

const upserted = await db.$query`
  INSERT INTO ${db.form} (id, name, published) VALUES (${formId}, ${name}, ${false})
  ON CONFLICT (id) DO UPDATE SET name = excluded.name
  RETURNING ${form}, (xmax = 0) AS inserted
`.select({
  form,
  inserted: t.boolean,
})
// upserted: { form: { id: string; name: string; published: boolean }; inserted: boolean }[]
```

The field `form` is the record of the row, with the keys and the types of the columns that `columnsOf` takes, as a query of the table returns it.
`select` reads it from the result columns that `columnsOf` names in the statement, such as `id`, not from a column named `form`.
`columnsOf` applies the [read expression](../custom-types#reading-values-by-an-expression) of the type of each column that has one.

As with [`select`](./selecting#fields), name the columns explicitly: `"*"` takes all the columns of the table, and a list of keys, such as `columnsOf(db.form, ["id", "name"])`, takes those columns in its order.
As in `select` by keys, a column whose key is chosen at runtime is optional in the record unless the list also names it explicitly.

To name the type of the record, pass the columns to `RecordOf`; for the columns of `nullable`, it includes `null`:

```ts
import type { RecordOf } from "kern-orm"

type FormRecord = RecordOf<typeof form>
// FormRecord: { id: string; name: string; published: boolean }
```

When the statement gives the table an alias, pass the table of [`aliasOf`](#columns-of-tables-under-an-alias) with the alias to `columnsOf`:

```ts
import { aliasOf, columnsOf } from "kern-orm"

const f = aliasOf(db.form, "f")
const d = aliasOf(db.field, "d")
const form = columnsOf(f, "*")
const firstField = columnsOf(d, "*").nullable()

const forms = await db.$query`
  SELECT ${form}, ${firstField}
  FROM ${f}
  LEFT JOIN ${d} ON ${d.formId} = ${f.id} AND ${d.position} = 1
`.select({
  form,
  firstField,
})
// forms: { form: { id: string; ... }; firstField: { id: string; ... } | null }[]
```

The result columns of each table are named by its alias, such as `f__id`, or by the `prefix` option when you pass it, such as `columnsOf(f, "*", { prefix: "form" })`, and by the keys of the columns alone without both; they must differ for several tables of one statement.

`nullable` makes the record `null` when the statement has no row of the table, such as without a match of a `LEFT JOIN`.
It tells such a row by the columns in its `by` option, which must never be `NULL` in a row, or by the whole primary key of the table without the option.
For a view, or for columns without the primary key, pass `by`: `columnsOf(db.formStats, "*").nullable({ by: ["formId"] })`.

## Columns of tables under an alias

To write the columns of a table in a statement by their keys, checked against the table, take the table under an alias with `aliasOf`, interpolate it where the statement names the table, and interpolate its columns:

```ts
import { aliasOf } from "kern-orm"

const f = aliasOf(db.form, "f")
const d = aliasOf(db.field, "d")

const labels = await db.$query`
  SELECT DISTINCT ${d.label} FROM ${d}
  JOIN ${f} ON ${f.id} = ${d.formId}
  WHERE ${f.published}
`.pluck(t.text)
// SQL: SELECT DISTINCT "d"."label" FROM "form_field" AS "d" JOIN "form" AS "f" ON "f"."id" = "d"."form_id" WHERE "f"."published"
```

The table becomes its name with the alias, such as `"form_field" AS "d"`, in `FROM`, `JOIN`, `UPDATE`, `DELETE FROM`, and `INSERT INTO` alike, and each column its database name after the alias, such as `"d"."form_id"` for `formId`.
A column is an expression of the type of the column, as in the callback of [`where`](./filtering), so it has the operators of its type, such as `${f.name.eq(name)}`, which encodes `name` as the column does.

To write one expression for several aliases of a table, build it in a function of the alias, such as to compare the labels of fields after trimming spaces and converting them to lowercase:

```ts
const a = aliasOf(db.field, "a")
const b = aliasOf(db.field, "b")
const labelKey = (field: typeof a) => sql`lower(trim(${field.label}))`

// Fields whose label repeats the label of another field of the same form.
const repeated = await db.$query`
  SELECT ${a.id} FROM ${a}
  WHERE EXISTS (
    SELECT FROM ${b}
    WHERE ${b.formId} = ${a.formId} AND ${b.id} <> ${a.id} AND ${labelKey(b)} = ${labelKey(a)}
  )
`.pluck(t.uuid)
```

A query interpolated into the statement can compare its own columns with the columns of an alias, such as `${db.field.where(field => field.formId.eq(f.id)).exists()}`.

## Columns of common table expressions and derived tables

To write the columns of a common table expression or a derived table by their keys, declare its rows with `declareRows`, give them their name in the statement with `rowsOf`, and interpolate the result wherever the statement writes the name, also where it defines it, so that every place writes the same name:

```ts
import { aliasOf, declareRows, rowsOf } from "kern-orm"

import { form } from "./schema"

/** Rows of a form with the number of its fields. */
const countedForm = declareRows({
  ...form.columns,
  fields: t.integer,
})

const f = aliasOf(db.form, "f")
const d = aliasOf(db.field, "d")
const published = rowsOf(countedForm, "published")
const p = rowsOf(countedForm, "p")

const names = await db.$query`
  WITH ${published} AS (
    UPDATE ${f} SET published = true
    WHERE NOT ${f.published}
    RETURNING *, (SELECT count(*) FROM ${d} WHERE ${d.formId} = ${f.id})::integer AS fields
  )
  SELECT ${p.name} FROM ${published} AS ${p}
  WHERE ${p.fields.gt(0)}
`.pluck(t.text)
// SQL: WITH "published" AS (UPDATE "form" AS "f" ... RETURNING *, (...)::integer AS fields)
//      SELECT "p"."name" FROM "published" AS "p" WHERE ("p"."fields" > $1)
```

`declareRows` takes the columns as [`declareTable`](../tables#columns) does, without a name and without primary or unique keys: here, the columns of the declaration of the table `form` and one more.
It declares the columns that you expect the statement to give the rows, and kern-orm checks nothing of it against the SQL.

The rows become their name alone, such as `"published"`, without a PostgreSQL schema, and each column its database name after the name, as a column of a [table under an alias](#columns-of-tables-under-an-alias) does.
For another name of rows of the same columns, such as the alias of the common table expression in `FROM ${published} AS ${p}`, call `rowsOf` with the declaration again.

A column that the declaration takes from a table, a view, or other declared rows keeps its database name, such as `form_id` for `formId` of `field`, under any key.
A column of a type is named after its key unless `columnName` names it, or by the convention of your [table factory](../tables#naming-conventions) when you take `declareRows` from it.

In `FROM` and `JOIN`, PostgreSQL reads a name without a schema as the common table expression of that name where one is visible: to read a table of the same name there, give the common table expression another name or qualify the table by its schema.

`columnsOf` takes no declared rows.
To get such rows from the statement, pass the types of their columns to [`select`](#rows), and where the database name of a column is not the name of its field, rename the column in the SQL, such as `${p.id} AS "formId"`.
Select a column of a type with a [read expression](../custom-types#reading-values-by-an-expression) by that expression, which `columnsOf` applies for a table.

## Column names without the alias

A column of `aliasOf` or `rowsOf` becomes a reference qualified by its alias, such as `"f"."name"`, which PostgreSQL rejects where it takes the name of a column alone, such as on the left of `=` in `SET`.
There, interpolate the column with `columnNameOf`, which gives its database name alone:

```ts
import { aliasOf, columnNameOf } from "kern-orm"

const f = aliasOf(db.form, "f")

await db.$query`UPDATE ${f} SET ${columnNameOf(f.name)} = trim(${f.name}) WHERE ${f.id} = ${formId}`
// SQL: UPDATE "form" AS "f" SET "name" = trim("f"."name") WHERE "f"."id" = $1
```

The name is quoted and follows the database name of the column, such as `"form_id"` for `formId` of `aliasOf(db.field, "d")`.
Write it likewise in the column list of `INSERT` and in the columns of `ON CONFLICT`.
To name a column of declared rows in the list of `RETURNING`, write `AS ${columnNameOf(published.fields)}` in place of `AS fields` in the common table expression above.

## Comments

To find the statement in PostgreSQL, label it with `comment`, as you [label a query](./#comments):

```ts
const total = await db.$query`SELECT count(*) FROM ${db.form}`.comment("forms:count").get(t.integer)
// SQL: /* forms:count */ SELECT count(*) FROM "form"
```

A later `comment` replaces the label, and `comment(null)` removes it.

## Queries in statements

To compute what queries cannot, such as the median number of fields of published forms, interpolate a query into the statement.
It becomes a subquery in parentheses; name its columns after its alias, in the order of the fields of the query, leaving out [literals](./selecting#values-from-code):

```ts
const median = await db.$query`
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY field_count)
  FROM ${db.form.where({ published: true }).select(form => ({
    fieldCount: form.fields.count(),
  }))} AS form (field_count)
`.get(t.doublePrecision.nullable())
// median: number | null
```

A query of one value, such as of [`count`](./aggregates#aggregates), becomes its value, as in a [condition](./filtering#values-of-other-queries).
Start the query from the same `Db` as the statement.

## Lists

To build a list whose length is known only at runtime, such as the rows of a multi-row `VALUES`, pass its items to `joinSql`, which joins them with commas:

```ts
import { joinSql, sql } from "kern-orm"

await db.$query`
  INSERT INTO ${db.form} (id, name)
  VALUES ${joinSql(forms.map(form => sql`(${form.id}, ${form.name})`))}
`
```

An item is anything that you interpolate into `sql`, such as a fragment, an expression, or a value, which becomes a parameter.
To join with another separator, pass it as a fragment, such as ``joinSql(conditions, sql` AND `)``.

When there are no rows to insert, skip the statement: `joinSql` throws for an empty array, since PostgreSQL rejects an empty list in most places, such as `VALUES` and `IN`.

## Names known at runtime

To name a column or another object known only at runtime, interpolate `identifier` with its name:

```ts
import { identifier } from "kern-orm"

await db.$query`UPDATE ${db.form} SET ${identifier(column)} = ${value}`
```

`identifier` does not add a PostgreSQL schema to the name.
To name an object in a schema, pass the schema before the name:

```ts
await db.$query`ANALYZE ${identifier(schemaName, tableName)}`
```

## Values in statements without parameters

PostgreSQL takes a parameter for a value of a query, such as `SELECT`, `INSERT`, or `UPDATE`, and rejects one in statements such as `ALTER`, `COMMENT`, and `SET`.
To write a value into such a statement, such as the default of a column into `ALTER TABLE`, interpolate `literal` of `kern-orm/db` with it:

```ts
import { literal } from "kern-orm/db"

await db.$query`ALTER TABLE ${db.form} ALTER COLUMN name SET DEFAULT ${literal(defaultName)}`
// SQL: ALTER TABLE "form" ALTER COLUMN name SET DEFAULT 'Untitled'
```

`literal` writes the value into the SQL as a literal, so add no quotes around it.
To interpolate SQL that your code computes as a string, such as a type with its modifiers, pass it to `unsafeSql` of `kern-orm`, and never pass it input of a user.
See [SQL Queries and Scripts](../../database/sql#values-in-statements-without-parameters) for the values that `literal` takes and where it is safe.

## Fragments from functions

To share a part of SQL between statements, such as a condition, return it from a function as a fragment of `sql`, and interpolate the result:

```ts
import { aliasOf, sql } from "kern-orm"
import type { SqlPart } from "kern-orm"

/** Condition of a time earlier than `days` days ago. */
function isOlderThan(time: SqlPart, days: number) {
  return sql<boolean>`${time} < now() - make_interval(days => ${days})`
}

const s = aliasOf(db.submission, "s")

await db.$query`DELETE FROM ${s} WHERE ${isOlderThan(s.createdAt, 90)}`
await db.$query`DELETE FROM import_log WHERE ${isOlderThan(sql`finished_at`, 7)}`
```

Type a part of SQL that a function takes as `SqlPart`: an expression, such as a fragment of `sql` or a column of an [alias](#columns-of-tables-under-an-alias), or a fragment of `kern-orm/db`, such as of [`literal`](#values-in-statements-without-parameters) or `columnsOf`.
To pass something else that a statement interpolates, such as a table of `db` or a table under an alias for the source that a function reads in `FROM`, pass a fragment of `sql` that interpolates it, such as ``sql`${db.submission}` ``.

The function returns the expression that `sql` or `param` gives it, such as an `UntypedExpression<boolean>` of `sql<boolean>`, which is also a condition of [`where`](./filtering#sql-fragments), as in `db.submission.where(submission => isOlderThan(submission.createdAt, 90))`.

To take the rows of a [common table expression](#columns-of-common-table-expressions-and-derived-tables) that a function reads, with their columns, type the parameter as `NamedRows` of a declaration of the columns that the function needs:

```ts
import { declareRows, rowsOf, sql } from "kern-orm"
import type { NamedRows } from "kern-orm"

import { submission } from "./schema"

/** Rows of a form each, such as submissions. */
const formRows = declareRows({
  formId: submission.columns.formId,
})

/** Query of the number of `rows` of each form. */
function countByFormSql(rows: NamedRows<typeof formRows>) {
  return sql`SELECT ${rows.formId} AS "formId", count(*)::integer AS total FROM ${rows} GROUP BY ${rows.formId}`
}

const deleted = rowsOf(formRows, "deleted")

const totals = await db.$query`
  WITH ${deleted} AS (
    DELETE FROM ${s} WHERE ${isOlderThan(s.createdAt, 90)}
    RETURNING *
  )
  ${countByFormSql(deleted)}
`.select({
  formId: t.uuid,
  total: t.integer,
})
```

The parameter takes the rows of every declaration that has these columns, also among others, under any name, and no table under an alias: for a function that reads either, such as in `FROM`, type the parameter as a union with `TableAlias` of the table.

Build the fragments of an application with `sql`, `joinSql`, `identifier`, `unsafeSql`, and `param` of `kern-orm`, each of which returns an expression.

To bind a value once wherever a statement repeats it, such as the time that several conditions compare with, create it with `param` and its type, and interpolate that expression at each place.

The functions of the same names of `kern-orm/db` build fragments for statements that run without the ORM, such as of a [migration](../../migrations/writing) or of [`database.query`](../../database/sql#sql-fragments).
To share a fragment between such a statement and a statement of a `Db`, build it with the functions of `kern-orm/db`, whose `SqlFragment` both statements take.
`sql` of `kern-orm/db` takes fragments of `kern-orm/db` and values of parameters, and no expression.

## Scripts

To run several statements at once, such as the SQL of a migration file, pass them to `db.$script`:

```ts
import { readFile } from "node:fs/promises"

await db.$script(await readFile("migrations/001-forms.sql", "utf8"))
```

A script has no parameters, so its template interpolates what the template of `$query` does, as long as the statement gets no parameter from it, such as tables and sequences of `db`, names from `identifier`, and values from [`literal`](#values-in-statements-without-parameters):

```ts
await db.$script`
  CREATE INDEX form_name ON ${db.form} (name);
  ANALYZE ${db.form};
`
```

The script runs in the current transaction; outside one, PostgreSQL applies all its statements or none.
Leave transactions to kern-orm: do not write `BEGIN`, `COMMIT`, or `ROLLBACK` in a script.

In code that has the database but no `Db`, run statements with `database.query` and scripts with `database.script`; see [SQL Queries and Scripts](../../database/sql).

## Statements on a connection or a driver

To run a statement on a driver, a connection that your code holds, or an object that wraps one, such as to time its statements, write it with the template that `db.$queryOn` returns for it:

```ts
import { aliasOf, columnsOf } from "kern-orm"
import type { StatementExecutor } from "kern-orm/db"

const j = aliasOf(db.job, "j")
const job = columnsOf(j, ["id", "task"])

function claimJobs(executor: StatementExecutor, worker: string) {
  return db.$queryOn(executor)`
    UPDATE ${j} SET locked_by = ${worker}
    WHERE ${j.lockedBy} IS NULL
    RETURNING ${job}
  `.select({
    job,
  })
}

const claimed = await claimJobs(connection, "worker-1")
// claimed: { job: { id: number; task: string } }[]
```

The template is that of `$query`: it names a table or a sequence of `db` in the PostgreSQL schema of `db` and takes the same values, fragments, and queries, and its query has the same methods.
The statement runs where the object that you pass runs it, not through `db`: a driver runs it on any connection of its pool, outside the current transaction of `db`, and a connection on itself.
To keep the template in a field or take it as a parameter, type it as `DbSqlQueryTemplate` of `kern-orm`.

To run a statement on the connection of a [session that stays open](../sessions#sessions-that-stay-open), return its query from the callback of `run` instead:

```ts
await session.run(() => db.$query`VACUUM ANALYZE ${db.form}`)
```

In code that has no `Db`, write the statement with `queryOn` of `kern-orm/db`, whose template takes the `sql`, `joinSql`, `identifier`, `literal`, `unsafeSql`, and `param` fragments of `kern-orm/db` and the columns of `columnsOf`, but no table or query of a `Db`.

For how such a statement relates to transactions and to the rollback of tests, see [SQL Queries and Scripts](../../database/sql#statements-on-a-connection-or-a-driver).
