# Sorting and Pagination

## Column keys

To list forms by name in ascending order, pass the column key to `orderBy`.

```ts
const forms = await db.form.orderBy("name").select("id", "name")
```

## Column directions

To show published forms first, pass an object with the column key and the sort direction.

```ts
const forms = await db.form.orderBy({ published: "desc" }).select("id", "name")
```

Use `"asc"` or `"desc"`, optionally followed by `"nulls first"` or `"nulls last"`, as in `"desc nulls last"`.

If your application lets users choose the sort column and direction, pass both as variables.

```ts
const forms = await db.form.orderBy({ [sort.column]: sort.direction }).select("id", "name")
```

## Callbacks

To sort by a computed value, pass a callback that returns it, or the key of a [computed column](../tables#computed-columns) of the table.
For example, sort by name ignoring case by converting each name to lowercase.

```ts
const forms = await db.form.orderBy(form => form.name.lower()).select("id", "name")
```

## Multiple sort keys

Pass several arguments to `orderBy` to break ties from left to right.
You can mix column keys, objects with directions, and callbacks in any order.

For example, show published forms first, sort each group by name ignoring case, and break ties by ID.

```ts
const forms = await db.form
  .orderBy({ published: "desc" }, form => form.name.lower(), "id")
  .select("id", "name")
```

Chaining calls gives the same order.
Each call appends its sort keys to those of the previous calls.

```ts
const forms = await db.form
  .orderBy({ published: "desc" })
  .orderBy(form => form.name.lower())
  .orderBy("id")
  .select("id", "name")
```

An object can also specify several columns in the order of its keys.
For example, `.orderBy({ published: "desc", name: "asc" })` gives the same order as `.orderBy({ published: "desc" }, "name")`.

## Expressions

To put forms with longer names first, return the length of the name from a callback and wrap it in `desc`.
Use the name itself to break ties.

```ts
import { desc } from "kern-orm"

const forms = await db.form.orderBy(form => desc(form.name.length()), "name").select("id", "name")
```

A callback receives the columns and [relations](#related-records) of the table.
Return an expression or a [query of one value](./expressions#values-of-other-queries) to sort in ascending order.
To specify where `NULL` goes, use the `orderBy` function from `kern-orm` inside the callback, as in `orderBy(form.name, "desc nulls last")`.

You can pass several callbacks or return an array of sort keys from one callback.
The array's keys go where the callback appears, so `.orderBy(form => [desc(form.name.length()), form.name])` gives the same order as the example above.

For an order that operators do not cover, such as by the bytes of text rather than by the rules of the locale, return a [`sql` fragment](./sql-fragments):

```ts
import { sql } from "kern-orm"

const forms = await db.form.orderBy(form => sql`${form.name} COLLATE "C"`).select("id", "name")
```

## Selected fields

To sort by a field you select, such as a computed score, pass its key to `orderBy` after `select`.

```ts
import { sql } from "kern-orm"
import * as t from "kern-orm/types"

const forms = await db.form
  .select("id", "name", form => ({
    score: sql(t.real)`similarity(${form.name}, ${search})`,
  }))
  .orderBy({ score: "desc" }, "id")
```

If a column of the table has the same key, `orderBy` sorts by the column; in a query over [`from(query)`](./queries-as-sources) or [`unionAll`](./unions#common-columns), it can throw an error instead.
To sort by the field instead, or to use it in an expression, take it from the second parameter of the callback:

```ts
const forms = await db.form
  .select("id", form => ({
    name: form.name.lower(),
  }))
  .orderBy((form, selected) => selected.name)
```

You cannot sort by fixed fields and fields of nested rows.
To select and sort by a value of a [related record](#related-records), add `expr()`, as in `formName: field.form.get("name").expr()`.
Call `orderBy` before `map`: after it, a key names only a column.

PostgreSQL sorts by the value of the selected expression before the [read expression](../custom-types#reading-values-by-an-expression) of its type is applied.

After `pluck` or `get`, the second parameter is the expression of the value.

To sort groups of rows by their aggregates, see [Sorting groups](./aggregates#sorting-groups).

## Related records

To list fields by form name and then by position, get the name from the [relation](../schemas#relations) in a callback.

```ts
const fields = await db.field
  .orderBy(field => field.form.get("name"), "position")
  .select("id", "label")
```

You can also sort by whether related records exist, as in `form => desc(form.fields.exists())`, or by an aggregate.
For example, list forms with the most fields first.

```ts
import { desc } from "kern-orm"

const forms = await db.form.orderBy(form => desc(form.fields.count())).select("id", "name")
```

To return the count too, select it and sort by the selected field so PostgreSQL counts the fields once.

```ts
const forms = await db.form
  .select("id", "name", form => ({
    fieldCount: form.fields.count(),
  }))
  .orderBy({ fieldCount: "desc" })
// forms: { id: string; name: string; fieldCount: number }[]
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
  .orderBy(form => positionIn(form.id, pinnedIds), "name")
  .select("id", "name")
```

## Reversing the order

To read a list from either end, define the order once and call `reverseOrderBy` to start at the end.

```ts
import { reverseOrderBy } from "kern-orm"

const fieldsQuery = db.field.orderBy({ hint: "asc nulls last", id: "desc" }).select("id", "hint")

const first = await fieldsQuery.limit(10)
const last = await reverseOrderBy(fieldsQuery).limit(10)
```

The second query sorts by `hint` in descending order with `NULL` first, then by `id` in ascending order.
`reverseOrderBy` flips the direction and `NULL` placement of each sort key, including [expressions](#expressions), and keeps the keys in the same sequence.
Without sort keys it has no effect, and a later `orderBy` appends its keys in the directions you give them.

`limit` and `offset` choose rows in the reversed order even if you call them before `reverseOrderBy`.
With [`distinctOn`](./selecting#first-row-of-each-group), the first row of each group can change too.
To reverse just the rows of a page, call `toReversed()` on the array you get back.

To reverse the order within a chain, pass `reverseOrderBy` to [`use`](./composing#conditional-clauses).
For example, to get the previous page with [`after`](#rows-after-a-record), read the ten fields closest to the first field of the current page, then put them back in list order.

```ts
const rows = await fieldsQuery.use(reverseOrderBy).after(firstField).limit(10)
const prevPage = rows.toReversed()
```

## Pagination

To get a page with any of the orders above, call `limit` and `offset` after sorting.

```ts
const page = await db.form.orderBy("name", "id").limit(20).offset(40).select("id", "name")
```

Sort by columns that tell every row apart, such as `id` last, so that rows with equal values of the other columns come in the same order on every request.
A query with [joins](./joins#pagination) can repeat a record in several rows, so its order must also tell those rows apart.
For a long list, read each page [after the last record](#rows-after-a-record) of the previous one instead.
For Previous and Next links or page numbers with totals, see [Pagination](../extensions/pagination) with `@kern-orm/pagination`.

To get a page together with the number of rows of all pages, select both in [`$select`](./selecting#several-queries-at-once), and call [`count`](./aggregates#aggregates) on the query without `limit` and `offset`:

```ts
const publishedFormsQuery = db.form.where({ published: true })

const page = await db.$select({
  forms: publishedFormsQuery.orderBy("name", "id").limit(20).offset(40).select("id", "name"),
  total: publishedFormsQuery.count(),
})
// page: { forms: { id: string; name: string }[]; total: number }
```

To get the first row in order, call [`take`](./selecting#one-row) after sorting; with `offset` before it, `take` gets the row at that position:

```ts
const second = await db.form.orderBy("name", "id").offset(1).select("id", "name").take()
```

To sort and paginate the related records of each row, see [Related Records](./relations#sorting-and-pagination).

## Rows after a record

To get the next page, pass the last record of the current page to `after`.

```ts
const formsQuery = db.form.orderBy("name", "id").select("id", "name")

const page = await formsQuery.after(lastForm).limit(20)
```

To sort by another value, such as a [computed column](../tables#computed-columns), a column of a [joined table](./joins#pagination), or an [expression](#expressions), select it and sort by the selected field:

```ts
const titlesQuery = db.form
  .select("id", form => ({
    title: form.name.lower(),
  }))
  .orderBy("title", "id")

const page = await titlesQuery.after({ title: "survey", id: formId }).limit(20)
```

Do not give a selected value the key of another column of the table, such as `name` here: `after` takes the value under `name` for the column.

You can also put `isNull()` or `isNotNull()`, optionally negated with `not`, immediately before a [nullable value](#nullable-sort-columns).

`after` and `before` cannot compare aggregates and queries, such as values of [related records](#related-records), and cannot be used with [`distinctOn`](./selecting#first-row-of-each-group).
For such an order or query, see [Pages by any value](./queries-as-sources#pages-by-any-value).

Inserting or deleting records before `lastForm` does not shift the page.
With an index on the sort columns of the table, PostgreSQL can start reading at the values in `lastForm`.
If the sort directions differ, the scan starts at the values of the leading columns that share a direction.
For nullable columns, see [Nullable sort columns](#nullable-sort-columns).

Call `after` after defining the order.
Pass a record with all the values that the query sorts by or just these values, such as `after({ name: "Survey", id: formId })`.
The values need not match an existing record.
`after` skips every row that ties on all sort keys, so include a unique key such as `id` to break ties.
Where a query repeats a record in several rows, such as with [joins](./joins#pagination), also sort by the key of the joined table, since a page that ends between the repeated rows would lose the rest of them.
The value that a nullable column stores as `NULL`, `null` unless its type [converts it](../types#values-that-stand-for-null), stands for the rows of `NULL` in the place that the order gives them.

Sort by columns whose values the query returns exactly, and pass them unchanged: a value read with less precision than the column stores, such as of a `timestamptz` column of a [type](../types#deriving-types) that reads a `Date`, which drops the microseconds, is not the value of its record, so a page would repeat or skip records.
A column of `leftJoin` can also have one value in the record both for a [stored value](../types#values-that-stand-for-null) that its type reads as `null` and for a missing match.
For such columns, [keep the values that PostgreSQL compares](#keeping-the-values-of-sort-columns).

`before` keeps the rows that come before the values instead, in the same order, such as to count the records before a record in a list:

```ts
const position = await db.form.orderBy("name", "id").before(form).count()
```

To get the next record, call `after` in the original order.
For the previous record, [reverse the order](#reversing-the-order) before calling `after`.

```ts
import { reverseOrderBy } from "kern-orm"

const next = await formsQuery.after(form).take().optional()
const prev = await formsQuery.use(reverseOrderBy).after(form).take().optional()
```

`after` and `before` use the sort keys and directions in effect when you call them.
For example, `formsQuery.after(form).use(reverseOrderBy)` keeps the forms after `form` and returns them in reverse order.
Sort columns added later are not compared, and `limit` and `offset` apply to the rows that the filters keep.

A value can also be an expression, such as a column of the row of another query.
The condition may read it several times, so pass one that gives the same value on every read and is cheap to compute, such as a column, rather than a call of `random()` or a query.
For a nullable column, the condition also tests whether the expression is `NULL` on its own, where PostgreSQL cannot tell the type of a lone parameter, so pass a single value as it is, or with its type by [`param`](../types#types-in-queries), rather than as a SQL fragment such as `` sql`${score}` ``.

To load the next and previous fields in the same form for each field, pass the columns of the row to `after` in the callback of `select`.

```ts
const fields = await db.field.select("id", "label", field => {
  const siblingsQuery = db.field.where({ formId: field.formId }).orderBy("position", "id")
  return {
    nextId: siblingsQuery.after(field).take().optional().get("id"),
    prevId: reverseOrderBy(siblingsQuery).after(field).take().optional().get("id"),
  }
})
// fields: { id: string; label: string; nextId: string | undefined; prevId: string | undefined }[]
```

### Nullable sort columns

Where the `NULL` values of a nullable sort column come after the record, such as in ascending order, an index of the sort columns cannot start its scan at the record, so PostgreSQL reads rows before it too.
So that PostgreSQL can start its scan at the record in an index, sort by whether the column is `NULL` right before the column, and create an index of both:

```ts
const fieldsQuery = db.field
  .orderBy(field => field.hint.isNull(), "hint", "id")
  .select("id", "hint")

const page = await fieldsQuery.after(lastField).limit(20)
```

```sql
CREATE INDEX form_field_hint ON form_field ((hint IS NULL), hint, id);
```

`after` takes the values of the columns, as for any order, and derives from `hint` whether the record has no hint.
If other columns precede `hint` in the same direction, PostgreSQL scans the records without a hint that share their values, including those before the record.

In ascending order, `field.hint.isNull()` puts the fields without a hint last.
To put them first, sort by `field.hint.isNotNull()` and index `(hint IS NOT NULL)`.
Then a page after a record without a hint also reads the records without a hint before it.

### Composite sort columns

To sort by a column of a [composite type](https://www.postgresql.org/docs/current/rowtypes.html), define its type with [`composite: true`](../custom-types#composite-types), so that `after` and `before` can compare the column with a value.

For a nullable column, so that PostgreSQL can start its scan at the record in an index, as for [other nullable columns](#nullable-sort-columns), sort by [`matches`](./filtering#combining-conditions) of `null` right before the column, and create an index of both:

```ts
import { matches } from "kern-orm"

const fieldsQuery = db.field
  .orderBy(field => [matches(field, { size: null }), field.size, field.id])
  .select("id", "size")

const page = await fieldsQuery.after(lastField).limit(20)
```

```sql
CREATE INDEX form_field_size ON form_field ((size IS NOT DISTINCT FROM NULL), size, id);
```

Do not put `isNull()` or `isNotNull()`, also negated, before a composite column, even one that is never `NULL`: they also test the fields of the value, so `after` and `before` could skip or repeat records.

## Keeping the values of sort columns

To list form names and resume after the last form, you need both its name and its ID, even though `pluck("name")` returns only names.
`withSortKeyText` returns an array of `{ item, sortKeyText }` objects.

```ts
import { toSortKeyValues, withSortKeyText } from "kern-orm"

const formsQuery = db.form.orderBy("name", "id").pluck("name")
const rows = await withSortKeyText(formsQuery.limit(2))
// [
//   { item: "Contact", sortKeyText: { name: "Contact", id: contactId } },
//   { item: "Survey", sortKeyText: { name: "Survey", id: surveyId } }
// ]

const last = rows.at(-1)
if (last) {
  const values = toSortKeyValues(formsQuery, last.sortKeyText)
  const next = await formsQuery.after(values).limit(2)
}
```

`item` is the value the original query returns, including any `map` conversions.
`sortKeyText` contains the value of each sort column as text, before application conversions, with `null` for SQL `NULL`.
The format of the text may change between versions, so do not parse it.
Pass `sortKeyText` to `toSortKeyValues`, and the result to `after` or `before`.
Only share this text with callers allowed to see the underlying columns.

Sort only by columns of the table and selected columns of [joined tables](./joins), or, after [`from(query)`](./queries-as-sources) and [`unionAll`](./unions), by fields that are columns of tables or `count` in every query that you pass.

The text gives the same values on any connection with the [connection settings](../types#connection-settings) that kern-orm expects, whatever its `TimeZone`.
If the database or the role sets others, such as another `DateStyle`, set the expected ones in the client, or the next page can start at another record without an error.
This applies to columns of [`timestamptzPortable`](../types#points-in-time-on-any-connection) too.

For a column of a custom type, check that PostgreSQL reads the text of a value back as the same value, on another connection too.
For example, the text of `money` depends on the `lc_monetary` setting.

The query must return many rows ordered as for `after`, without grouping, possible aggregates, raw SQL fields, `distinct` or `distinctOn`.
The result of `withSortKeyText` executes and nests like the result of `transform`.
