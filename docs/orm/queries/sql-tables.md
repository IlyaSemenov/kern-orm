# Tables in SQL Statements

## Columns of tables under an alias

To write the columns of a table in a statement by their keys, checked against the table, take the table under an alias with `aliasOf`, interpolate it where the statement names the table, and interpolate its columns:

```ts
import { aliasOf } from "kern-orm"
import * as t from "kern-orm/types"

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
import { sql } from "kern-orm"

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

As with [`select`](./selecting#fields), name the columns explicitly: `"*"` takes all the columns that the table has in the database, and a list of their keys, such as `columnsOf(db.form, ["id", "name"])`, takes those columns in its order.
Unlike `select`, `columnsOf` takes no [computed columns](../tables#computed-columns).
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
To get such rows from the statement, pass the types of their columns to [`select`](./sql-statements#rows), and where the database name of a column is not the name of its field, rename the column in the SQL, such as `${p.id} AS "formId"`.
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

## Rows passed to functions

To pass the rows of a [common table expression](#columns-of-common-table-expressions-and-derived-tables) to a [function that returns a fragment](./sql-fragments#fragments-from-functions), such as to count the deleted submissions of each form, type its parameter as `NamedRows` of a declaration of the columns that the function needs:

```ts
import { aliasOf, declareRows, rowsOf, sql } from "kern-orm"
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

const s = aliasOf(db.submission, "s")
const deleted = rowsOf(formRows, "deleted")

const totals = await db.$query`
  WITH ${deleted} AS (
    DELETE FROM ${s} WHERE ${s.createdAt} < now() - interval '90 days'
    RETURNING *
  )
  ${countByFormSql(deleted)}
`.select({
  formId: t.uuid,
  total: t.integer,
})
```

The parameter takes the rows of every declaration that has these columns, also among others, under any name, and no table under an alias: for a function that reads either, such as in `FROM`, type the parameter as a union with `TableAlias` of the table.
