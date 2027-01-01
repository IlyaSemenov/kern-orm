# Selecting

## Fields

List the columns you need in `select`:

```ts
const forms = await db.form.select("id", "name")
```

A query starts without fields, so a result never carries data that the code did not ask for; only [`unionAll`](./unions) starts one with the fields of its queries.

To select all columns that the table has in the database, call `select("*")`.
To include [computed columns](../tables#computed-columns), add their keys, as in `db.field.select("*", "kind")`.

To add computed fields, such as results of [operators](./operators), [functions](./expressions), and [`sql` fragments](./sql-fragments), or [related records](./relations), pass a callback as the last argument, after the columns or `"*"`:

```ts
import { sql } from "kern-orm"
import * as t from "kern-orm/types"

const forms = await db.form.select("id", "name", form => ({
  isDraft: form.name.ilike("draft%"),
  slug: sql(t.text)`regexp_replace(lower(${form.name}), '[^a-z0-9]+', '-', 'g')`,
}))
// forms: { id: string; name: string; isDraft: boolean; slug: string }[]
```

To use the same computed field in many queries, declare it as a [computed column](../tables#computed-columns) of the table.

A field keeps the type of its expression, so a column or a fragment of `sql(type)` returns values of its type.
A selected fragment needs a type, such as `t.text` of `slug` above.

To rename a column, return it from the callback under another key:

```ts
const forms = await db.form.select("id", form => ({
  title: form.name,
}))
// forms: { id: string; title: string }[]
```

To select only such fields, pass the callback alone.

When the callback returns a field under the key of a listed column, the field replaces the column:

```ts
const forms = await db.form.select("id", "name", form => ({
  name: form.name.length(),
}))
// forms: { id: string; name: number }[]
```

To add fields to a query that already selects some, call `select` again:

```ts
const publishedForms = db.form.where({ published: true }).select("id", "name")

const forms = await publishedForms.select(form => ({
  fieldCount: form.fields.count(),
}))
// forms: { id: string; name: string; fieldCount: number }[]
```

Selecting a key again replaces its field and keeps the others.

To select other fields instead, call `clearSelect` first, which removes all selected fields and keeps the other clauses:

```ts
const names = await publishedForms.clearSelect().select("name")
// names: { name: string }[]
```

To select columns that the code chooses when it runs, spread a list of their keys, such as `select("id", ...keys)`: `id` is required, and the fields that the list may lack are optional.

`where` filters by the columns and the relations of the table, even when a selected field has the same key.

## One row

To get one row instead of an array, call `take`:

```ts
const form = await db.form.where({ name: "Survey" }).select("id", "published").take()
// form: { id: string; published: boolean }
```

`take` can come before `select`: `take().select("id")` also returns one record.
Call [`limit` and `offset`](./sorting#pagination) before `take`.

Without a row, `take` rejects with `NotFoundError`, unless the query is of a [singleton table](../singleton-tables), which resolves to `undefined`; when the row may be missing, add `optional` to get `undefined` instead:

```ts
const form = await db.form.where({ name: "Survey" }).select("id").take().optional()
// form: { id: string } | undefined
```

To get `null` instead, add `nullable`:

```ts
const form = await db.form.where({ name: "Survey" }).select("id").take().nullable()
// form: { id: string } | null
```

`required` makes such a query reject without a row again.

## Record by key

To get a record by its primary key, pass the value of the key to `find`:

```ts
const form = await db.form.find(formId).select("name", "published")
// form: { name: string; published: boolean }
```

For a primary key of several columns, pass the value of each column in the order of the key, such as `db.membership.find(userId, groupId)`.

To get a record by a unique key, pass the values of its columns to `findBy`:

```ts
const user = await db.user.findBy({ email }).select("id")
// user: { id: string }
```

`find(formId)` filters like `where({ id: formId })` and returns one row like `take()`, and `findBy({ email })` works the same way.
Without the record, they reject with `NotFoundError` unless you add `optional` or `nullable`, or the query is of a [singleton table](../singleton-tables), as for [one row](#one-row).
Call them on any query of a table with such a key, such as `form.fields.find(fieldId)` of a [relation](./relations), and pass them what `where` takes, such as a column of the parent row in [another nested query](./relations#other-queries), except a value stored as [`NULL`](../types#conditions-and-expressions).
A key that [leaves out the deleted records](../soft-delete#reusing-the-keys-of-deleted-records) finds only a record that is not deleted, and `findBy` cannot use it with `includeDeleted` or `onlyDeleted`.

## Values

To get the values of a column or an expression instead of records, call `pluck`; it replaces the selected fields:

```ts
const names = await db.form.where({ published: true }).pluck("name")
// names: string[]

const draftFlags = await db.form.pluck(form => form.name.ilike("draft%"))
// draftFlags: boolean[]
```

The callback also receives the [relations](./relations#values-of-related-records) of the table, as do those of `get` and of aggregates.

To exclude `NULL` values from the array, call [`isNotNull()`](./operators#testing-for-null) on the column in `where`.
To keep `null` out of the result type as well, use [`assumeNotNull(column)`](./expressions#values-that-are-never-null) in the callback of `pluck`.

## One value

To get one value, such as the ID of a form, call `get` with a column or an expression:

```ts
const id = await db.form.where({ name: "Survey" }).get("id")
// id: string

const isDraft = await db.form.where({ name: "Survey" }).get(form => form.published.eq(false))
// isDraft: boolean
```

`get("id")` is a shorthand for `pluck("id").take()`.

Without a row, `get` rejects with `NotFoundError`; when the row may be missing, add `optional` to get `undefined` instead:

```ts
const id = await db.form.where({ name: "Survey" }).get("id").optional()
// id: string | undefined
```

`optional` gives `undefined` without the row, and a `NULL` value of the row is `null`, or the value that the column [reads `NULL` as](../types#values-that-stand-for-null).
When that value is `undefined` too, select the column in a record to tell a missing row, as [JSON `null` as `null`](../types#json-null-as-null) shows.

To get another value instead of `NULL`, pass it to `coalesce`:

```ts
const hint = await db.field.find(fieldId).get("hint").coalesce("")
// hint: string
```

`coalesce` replaces only `NULL`: without a row, the query still rejects or gives `undefined`.
After `pluck`, it replaces each `NULL` value.
To replace a missing row too, or `NULL` of a column of each record, use the [function `coalesce`](./expressions#replacing-null).

## Whether rows exist

To check whether a query has rows, such as whether any form is published, call `exists`:

```ts
const hasPublished = await db.form.where({ published: true }).exists()
// hasPublished: boolean
```

`exists` keeps the filters of the query and ignores its selected fields, apart from those that [`distinct`](#distinct-rows) compares and those that the query groups by; with [`limit` and `offset`](./sorting#pagination), it checks the rows of the page.

To check whether a record exists by its key, call `exists` after [`find` or `findBy`](#record-by-key), which resolves to `false` without the record rather than rejecting with `NotFoundError`:

```ts
const formExists = await db.form.find(formId).exists()
// formExists: boolean
```

To filter records by whether related records exist, see [Filtering](./filtering#related-records).

## Distinct rows

To remove duplicate rows, such as to list the labels of the fields once each, call `distinct`:

```ts
const labels = await db.field.pluck("label").distinct()
// labels: string[]
```

`distinct` compares the selected fields, so select the ones that tell the rows apart:

```ts
const placements = await db.field.select("formId", "position").distinct()
```

To sort the rows, sort by the selected fields, since duplicates can differ in any other column:

```ts
const labels = await db.field.pluck("label").distinct().orderBy("label")
```

A query with `distinct` cannot select [related records](./relations).

To count the distinct rows, such as for the number of the rows of all [pages](./sorting#pagination), call `count` after `distinct`:

```ts
const total = await db.field.select("formId", "position").distinct().count()
// total: number
```

The other [aggregates](./aggregates#aggregates) and `exists` read the distinct rows too.
An aggregate of a column takes only a selected column, since duplicates can differ in any other column:

```ts
const labels = await db.field.pluck("label").distinct().orderBy("label").stringAgg("label", ", ")
// labels: string | null
```

To count the distinct values of one column, call [`countDistinct`](./aggregates#aggregates) without `distinct`.

## First row of each group

To get one row of each group of rows, such as the latest submission of each user, list the columns of the groups in `distinctOn`, and sort the query by them first and then by the order that chooses the row:

```ts
const latest = await db.submission
  .distinctOn("userId")
  .orderBy("userId", { createdAt: "desc" })
  .select("id", "userId", "createdAt")
```

Each group gives its first row in the order of the query, and the rows keep that order.
To sort them otherwise, such as newest first, [pass the query to `from`](./queries-as-sources#rows-chosen-first).
Without an order, each group gives any of its rows.

To use an expression as a key, such as the day of a submission, select it and take it from the second parameter of the callbacks of `distinctOn` and `orderBy`, as for [grouping](./aggregates#keys-of-expressions):

```ts
import { sql } from "kern-orm"
import * as t from "kern-orm/types"

const firstOfDay = await db.submission
  .select(submission => ({
    day: sql(t.date)`${submission.createdAt}::date`,
    id: submission.id,
  }))
  .distinctOn((submission, selected) => selected.day)
  .orderBy((submission, selected) => [selected.day, submission.createdAt])
```

To count the groups, such as the users who submitted, call `count` after `distinctOn`:

```ts
const latest = db.submission.distinctOn("userId").orderBy("userId", { createdAt: "desc" })

const users = await latest.count()
// users: number
```

The other [aggregates](./aggregates#aggregates) and `exists` read the first rows too, in the order of the query, such as `latest.min("createdAt")` for the latest submission of the user who submitted least recently.

## Several queries at once

To load the results of independent queries in one round trip, such as the forms of a page and the number of users, pass the queries to `db.$select` under keys of your choice:

```ts
const page = await db.$select({
  forms: db.form.where({ published: true }).select("id", "name"),
  userCount: db.user.count(),
})
// page: { forms: { id: string; name: string }[]; userCount: number }
```

The queries run as one SQL statement, and each field gets the result that its query gives when awaited, such as an array of records or one value.
A field can also hold an expression, such as a fragment of `sql(type)`.

When a query of one row, such as one of `find`, finds no row, `$select` rejects with `NotFoundError`, whose `path` names its field; add `optional` to the query to get `undefined` in its field instead, or `nullable` to a query of records to get `null`.

## Values from code

To fill a field with a value from code instead of reading it from the database, such as a constant that tells the records of several queries apart, pass the value to `fixed`:

```ts
import { fixed } from "kern-orm"

const forms = await db.form.select(form => ({
  kind: fixed("form"),
  id: form.id,
  name: form.name,
}))
// forms: { kind: "form"; id: string; name: string }[]
```

The field has the type of the value, such as `"form"` rather than `string`.
So in one list of [`unionAll`](./unions#records-of-different-kinds), TypeScript can tell these records from those with `kind: fixed("field")`.

The value stays out of the SQL statement, and every record gets that value itself rather than a copy, whatever it is, such as an object or a `Date`.
To skip a column or a nested query that a call does not need, fill its field with `fixed` in that case, as [Conditional fields](./composing#conditional-fields) shows.

`fixed` works as a field in the callback of `select`, including of nested rows and mutations, and in `$select`.
To use a value in a condition or another expression, pass it directly or through [`param`](./expressions#constant-values).

## Results converted in code

To compute what SQL cannot, such as a slug by a function of your application, pass each record or value to `map`:

```ts
const forms = await db.form.select("id", "name").map(form => ({
  ...form,
  slug: slugify(form.name),
}))
// forms: { id: string; name: string; slug: string }[]
```

Like a callback of `Array.map`, the function receives the record, its index, and the array of records, such as to number the records:

```ts
const forms = await db.form
  .orderBy("name", "id")
  .select("name")
  .map((form, index) => ({ ...form, number: index + 1 }))
// forms: { name: string; number: number }[]
```

Each `map` finishes processing all rows before the next `map` starts, and the next function receives the array of converted rows.

As with `Array.map`, wrap a function that takes something else as its second parameter, such as `map(value => parseInt(value))`.

On a query of one row, `map` converts that row, with the index 0 and an array of only that row.
A missing row stays missing without a call:

```ts
const slug = await db.form.where({ name: "Survey" }).take().get("name").optional().map(slugify)
// slug: string | undefined
```

A `NULL` value is a value of its row, so handle `null`, or the value that the column [reads `NULL` as](../types#values-that-stand-for-null), in the callback, or replace it with [`coalesce`](#one-value) before `map`.

SQL does not see what `map` converts, so keep choosing the rows after it, such as with `where`, `orderBy`, `limit`, and `take`:

```ts
const formViews = db.form.select("id", "name").map(toView)
const published = formViews.where({ published: true })

const page = await published.orderBy("name", "id").limit(20)
```

To get the total before pagination, call `count` on the filtered query.
Like `exists` and the other [aggregates](./aggregates), it does not call the function of `map`:

```ts
const total = await published.count()
// total: number
```

Call the methods that read the fields, such as `select`, `get`, `pluck`, and `groupBy`, before `map`.
A query with `map` cannot be used in a condition, an operator, or `sql`.

To convert the whole result at once, such as to return the rows of a page with its cursor, pass it to `transform`, which receives what the query resolves to, also `null` or `undefined` of a missing row:

```ts
const page = await db.form
  .orderBy("id")
  .limit(20)
  .select("id", "name")
  .transform(forms => ({
    forms,
    cursor: forms.at(-1)?.id,
  }))
// page: { forms: { id: string; name: string }[]; cursor: string | undefined }
```

Call `transform` after the methods that choose the rows and the fields of a query, since they would change what it receives.
After it, the query can only be executed, nested in a selection, converted with `transform` again, or given a [comment](../query-comments).

Both also convert the field of a nested query, such as of [related records](./relations):

```ts
const forms = await db.form.select(form => ({
  name: form.name,
  labels: form.fields.pluck("label").transform(labels => labels.join(", ")),
  nextPosition: form.fields
    .max("position")
    .coalesce(0)
    .transform(position => position + 1),
}))
// forms: { name: string; labels: string; nextPosition: number }[]
```

To apply `select` and `map` to several queries and mutations alike, define them in a [helper](./helpers#fields-computed-in-code).
To convert what a mutation returns, see [Inserting, Updating, and Deleting](./mutations#results).

A callback that throws rejects the query with `ResultDecodeError`, whose `cause` is the error and whose `path` tells the field and the row, when there are any.
Return the result of a callback of `map` and `transform` synchronously.
A returned thenable, such as a Promise or a bound query, rejects the query with `ResultDecodeError`.
