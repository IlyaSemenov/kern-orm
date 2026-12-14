# Sorting and Pagination

To get rows in order, such as the fields of a form by position, list the columns in `orderBy`:

```ts
const fields = await db.field.where({ formId }).orderBy("position").select("id", "label")
```

Columns sort in ascending order.
To sort in another direction, pass an object of columns with their directions:

```ts
const forms = await db.form.orderBy({ published: "desc", name: "asc" }).select("id", "name")
```

A direction is `"asc"` or `"desc"`, optionally with the placement of `NULL`, such as `"desc nulls last"`.
Without it, `NULL` comes last in ascending order and first in descending order.

Column keys and objects can be mixed, such as `orderBy({ published: "desc" }, "name")`, and each `orderBy` adds its columns after those of earlier calls.

The column and the direction can come from variables, such as the sort of a list that the user chose:

```ts
const forms = await db.form.orderBy({ [sort.column]: sort.direction }, "id").select("id", "name")
```

## Pagination

To get one page of rows, call `limit` and `offset` after sorting:

```ts
const page = await db.form.orderBy("name", "id").limit(20).offset(40).select("id", "name")
```

Sort by columns that tell every row apart, such as `id` last, so that rows with equal values of the other columns come in the same order on every request.
For a long list, read each page [after the last record](#rows-after-a-record) of the previous one instead.

To get a page together with the number of rows of all pages, select both in [`$select`](./selecting#several-queries-at-once), and call [`count`](./aggregates#aggregates) on the query without `limit` and `offset`:

```ts
const published = db.form.where({ published: true })

const page = await db.$select({
  forms: published.orderBy("name", "id").limit(20).offset(40).select("id", "name"),
  total: published.count(),
})
// page: { forms: { id: string; name: string }[]; total: number }
```

To get the first row in order, call [`take`](./selecting#one-row) after sorting; with `offset` before it, `take` gets the row at that position:

```ts
const second = await db.form.orderBy("name", "id").offset(1).select("id", "name").take()
```

To sort and paginate the related records of each row, see [Related Records](./relations#sorting-and-pagination).

## Rows after a record

To get the rows that follow a record in the order of the query, such as the next page of a long list after the last record of the previous one, pass the record to `after`:

```ts
const forms = db.form.orderBy("name", "id").select("id", "name")

const page = await forms.after(lastForm).limit(20)
```

Unlike offset pagination, such a page does not shift when records before it are inserted or deleted, and PostgreSQL can start reading it at the record in an index of the sort columns rather than read the rows before it.
With sort columns of both directions, the scan starts at the values of the leading columns that share the same direction instead; for a nullable column, see [Nullable sort columns](#nullable-sort-columns).

`after` compares the columns that the query sorts by with their values in the record, so call it after `orderBy`, and pass a record that has these columns, or only their values, such as `after({ name: "Survey", id: formId })`; no record needs to have these values.
It leaves out the rows that have the same values, so sort by columns that tell every row apart, such as `id` last.
The value that a nullable column stores as `NULL`, `null` unless its type [converts it](../types#values-that-stand-for-null), stands for the rows of `NULL` in the place that the order gives them.

Sort by columns whose values the query returns exactly, and pass them unchanged: a value read with less precision than the column stores, such as of a `timestamptz` column of a [type](../types#deriving-types) that reads a `Date`, which drops the microseconds, is not the value of its record, so a page would repeat or skip records.

`before` keeps the rows that come before the values instead, in the same order, such as to count the records before a record in a list:

```ts
const position = await db.form.orderBy("name", "id").before(form).count()
```

To get the rows next to a record on that side, such as the previous record, sort in the opposite order and call `after`:

```ts
const previous = await db.form
  .orderBy({ name: "desc", id: "desc" })
  .after(form)
  .select("id", "name")
  .take()
  .optional()
```

Both are filters, as [`where`](./filtering) is: `limit` and `offset` apply to the rows that they keep, and sort columns added after them are not compared.

A value can also be an expression, such as a column of the row of another query.
The condition may read it several times, so pass one that gives the same value on every read and is cheap to compute, such as a column, rather than a call of `random()` or a query.
For a nullable column, the condition also tests whether the expression is `NULL` on its own, where PostgreSQL cannot tell the type of a lone parameter, so pass a single value as it is, or with its type by [`param`](../types#types-in-queries), rather than as a SQL fragment such as `` sql`${score}` ``.

To load the next field in the same form for each field, pass the columns of the row to `after` in a query of the callback of `select`:

```ts
const fields = await db.field.select("id", "label", field => ({
  nextId: db.field
    .where({ formId: field.formId })
    .orderBy("position", "id")
    .after(field)
    .take()
    .optional()
    .get("id"),
}))
// fields: { id: string; label: string; nextId: string | undefined }[]
```

`after` and `before` apply to a query that sorts only by columns of its table, also with `isNull()` of a column or its negation right before the column, as [below](#nullable-sort-columns).
A query that sorts by another [expression](#expressions), a [selected field](#selected-fields) of an expression, or [related records](#related-records) does not take them, and neither does a query with [`distinctOn`](./selecting#first-row-of-each-group).

### Nullable sort columns

Where the `NULL` values of a nullable sort column come after the record, such as in ascending order, an index of the sort columns cannot start its scan at the record, so PostgreSQL reads rows before it too.
So that PostgreSQL can start its scan at the record in an index, sort by whether the column is `NULL` right before the column, and create an index of both:

```ts
const fields = db.field
  .orderBy(field => [field.hint.isNull(), field.hint, field.id])
  .select("id", "hint")

const page = await fields.after(lastField).limit(20)
```

```sql
CREATE INDEX form_field_hint ON form_field ((hint IS NULL), hint, id);
```

`after` takes the values of the columns, as for any order, and derives from `hint` whether the record has no hint.
If other columns precede `hint` in the same direction, PostgreSQL scans the records without a hint that share their values, including those before the record.
`isNull()` puts the fields without a hint last; to put them first, sort by `not(field.hint.isNull())` and index `(hint IS NOT NULL)` instead, but then a page after a record without a hint reads the records without a hint before it too.

## Expressions

To sort by expressions, such as the length of a name, pass a callback that returns one or an array of them:

```ts
import { desc } from "kern-orm"

const forms = await db.form
  .orderBy(form => [desc(form.name.length()), form.name])
  .select("id", "name")
```

An expression sorts in ascending order.
Wrap it in `desc` to sort in descending order, or in `orderBy` with a direction, such as `orderBy(form.name, "desc nulls last")`.

For an order that operators do not cover, such as by the bytes of text rather than by the rules of the locale, return a [`sql` fragment](./sql-fragments):

```ts
import { sql } from "kern-orm"

const forms = await db.form.orderBy(form => sql`${form.name} COLLATE "C"`).select("id", "name")
```

## Order of a list

To get records in the order of a list, such as IDs from a search engine, sort by `positionIn` of the column and the list:

```ts
import { positionIn } from "kern-orm"

const forms = await db.form
  .where(form => form.id.in(ids))
  .orderBy(form => positionIn(form.id, ids))
  .select("id", "name")
```

IDs without a record are skipped.

`positionIn` gives the position of a value in the list, counted from one, and `NULL` for a value that is not in the list.
Without the filter, the records out of the list come last, so you can show pinned forms first and the others by name:

```ts
const forms = await db.form
  .orderBy(form => [positionIn(form.id, pinnedIds), form.name])
  .select("id", "name")
```

## Selected fields

To sort by a field you select, such as a computed score, take it from the second parameter of the callback:

```ts
import { desc, sql } from "kern-orm"
import * as t from "kern-orm/types"

const forms = await db.form
  .select("id", "name", form => ({
    score: sql(t.real)`similarity(${form.name}, ${search})`,
  }))
  .orderBy((form, selected) => desc(selected.score))
```

PostgreSQL sorts by the value of the selected expression before the [read expression](../custom-types#reading-values-by-an-expression) of its type is applied.

After `pluck` or `get`, the second parameter is the expression of the value.

To sort groups of rows by their aggregates, see [Sorting groups](./aggregates#sorting-groups).

## Related records

To sort by an aggregate of related records, such as forms by the number of their fields, call it on the [relation](../schemas#relations) in the callback:

```ts
import { desc } from "kern-orm"

const forms = await db.form.orderBy(form => desc(form.fields.count())).select("id", "name")
```

The callback receives the relations of the table beside its columns.
Sort the same way by whether related records exist, such as `desc(form.fields.exists())`, by a value of a related record, such as `field.form.get("name")`, or by the value of any other [query of one value](./expressions#values-of-other-queries).

To also get the number, select it and sort by the selected field, so that the statement counts the fields once:

```ts
import { desc } from "kern-orm"

const forms = await db.form
  .select("id", "name", form => ({
    fieldCount: form.fields.count(),
  }))
  .orderBy((form, selected) => desc(selected.fieldCount))
// forms: { id: string; name: string; fieldCount: number }[]
```
