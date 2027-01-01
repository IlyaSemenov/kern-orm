# Pagination

Use `@kern-orm/pagination` to give a list Previous and Next links or to let readers jump to a page by number.
Both functions take the query of the list, a page size policy and optional request parameters.
They return lazy queries unless you request [totals](#with-totals).

## Install

```sh
npm install @kern-orm/pagination
```

Make sure your application and `@kern-orm/pagination` use the same copy of `kern-orm`.

## Previous and next links

For a feed with the newest records first, sort by creation time and then by ID to tell records with identical timestamps apart.
Pass the cursor from the URL, leaving it `undefined` for the first page.

```ts
import { paginateByCursor } from "@kern-orm/pagination"

const formsQuery = db.form
  .where({ published: true })
  .orderBy({ createdAt: "desc", id: "desc" })
  .select("id", "name")

const page = await paginateByCursor(formsQuery, { limit: 2 }, { cursor })
// First page of three forms
// {
//   items: [{ id: surveyId, name: "Survey" }, { id: contactId, name: "Contact" }],
//   limit: 2, prevCursor: undefined, nextCursor: "WzEsZmFsc2Us…"
// }

const prevLink = page.prevCursor && `?cursor=${page.prevCursor}`
const nextLink = page.nextCursor && `?cursor=${page.nextCursor}`
```

`page.items` contains up to `page.limit` forms in the order of the query, even when you follow a Previous link.
Pass `prevCursor` or `nextCursor` as `cursor` to get the corresponding page.
A missing link has an `undefined` cursor, and an empty page has neither link.

### When the list changes

The cursor keeps its position even if the record is deleted or its sort values change.
The list itself can change between requests, so a link can lead to an empty page, and a record that moves across the boundary can appear again or be missed.

Start without a cursor whenever you change the filters or order: a cursor from another list can give you the wrong page without an error.

A cursor stores the value of a [joined](#joins-and-groups) column under the key of its selected field.
If you rename that field, such as `formName` to `form`, `paginateByCursor` throws a `TypeError` for the old cursors.

### Cursors in URLs

Cursors are neither signed nor encrypted, so anyone with the URL can read or change the sort values:

- **Only sort by values you can disclose**, including columns omitted from the selection and values hidden by a conversion.
- Apply access restrictions in the query on every request.
- Handle the `TypeError` that `paginateByCursor` throws for a malformed cursor, and the database error that a modified one can cause.

### Sort columns

Sort by columns of the table and selected columns of [joined tables](../queries/joins#pagination), in any directions and with any place of `NULL`.

Pages by a cursor cannot be sorted by an expression, such as `form.name.lower()` or a [computed column](../tables#computed-columns).
To page by an expression, select it and pass the last record to [`after`](../queries/sorting#rows-after-a-record).
If the expression contains a query, [page over the rows of your query](../queries/queries-as-sources#pages-by-any-value) instead.

If your database changes the default [connection settings](../types#connection-settings), such as `DateStyle`, or you sort by a column of a custom type, check the [requirements for sort values](../queries/sorting#keeping-the-values-of-sort-columns).

### Joins and groups

In a query with [joins](../queries/joins#pagination), several rows can have the same form, so end the order with keys that together tell every row apart, such as those of the form and of the field in a list of forms with their fields.

To paginate groups or the rows of `distinct` and `distinctOn`, pass the query to [`from`](../queries/queries-as-sources):

```ts
import { count, from } from "kern-orm"

const totalsQuery = db.submission.groupBy("formId").select("formId", () => ({
  submissions: count(),
}))

const page = await paginateByCursor(
  from(totalsQuery).orderBy({ submissions: "desc" }, "formId").select("*"),
  { limit: 20 },
  { cursor },
)
```

Of the computed values, only `count` can be a sort column.

## Page numbers and totals

Use `paginateByPage` to jump to a page by number.
By default you get the items and the page numbers for Previous and Next links.
Set `total: true` to also show “Page 2 of 3” or “5 results”.

### Without totals

Page numbers start at one, and omitting `page` gives you the first page.
Suppose the published forms are Contact, Feedback, Registration, Survey and Waitlist.
Here is the second page with two forms per page.

```ts
import { paginateByPage } from "@kern-orm/pagination"

const formsQuery = db.form.where({ published: true }).orderBy("name", "id").pluck("name")
const page = await paginateByPage(formsQuery, { limit: 2 }, { page: 2 })
// {
//   items: ["Registration", "Survey"],
//   page: 2, limit: 2, offset: 2,
//   prevPage: 1, nextPage: 3
// }
```

`limit` is the maximum number of items on the page, and `offset` is its starting position in the list, counting from zero.
`prevPage` is `undefined` on the first page and `nextPage` is `undefined` on the last.

### With totals

`total: true` adds two fields to the same page.
`totalItems` is the number of items matching the filters across all pages.
`totalPages` is the number of pages at the current page size.

```ts
const page = await paginateByPage(formsQuery, { limit: 2, total: true }, { page: 2 })
// {
//   items: ["Registration", "Survey"],
//   page: 2, limit: 2, offset: 2,
//   prevPage: 1, nextPage: 3,
//   totalItems: 5, totalPages: 3
// }
```

### Pages past the end

In either mode, requesting page 4 of this list returns `page: 4`, `items: []`, `prevPage: 3` and `nextPage: undefined`.
To return the last page instead, set `clampPage: true` with `total: true`.

```ts
const page = await paginateByPage(
  formsQuery,
  { limit: 2, total: true, clampPage: true },
  { page: 4 },
)
// {
//   items: ["Waitlist"],
//   page: 3, limit: 2, offset: 4,
//   prevPage: 2, nextPage: undefined,
//   totalItems: 5, totalPages: 3
// }
```

An empty list counts as one page with `totalItems: 0` and `totalPages: 1`.
Clamping returns page one for any request on an empty list.

## Page sizes

Set `limit` in the configuration.
To let a client choose a size, set `maxLimit` too.

```ts
const sizes = { limit: 20, maxLimit: 100 }
const page = await paginateByCursor(formsQuery, sizes, { cursor, limit: requestedSize })
```

Without a maximum, the configured size wins.
With one, the maximum caps both the default and the requested size.
Page numbers and sizes must be positive safe integers.
The offset must be a safe integer and the effective page size must be less than `Number.MAX_SAFE_INTEGER`.

## Supported queries

Both functions require an ordered query of many rows without `limit`, `offset`, a row lock or a whole-result `transform`.
Include a tie-breaker yourself; for numbered pages of a query with [joins](../queries/joins#pagination), it may need the keys of several tables to tell all rows apart.
You can use `select`, nested relations, `pluck` and `map`.
Both functions accept fields defined by built-in expressions such as `form.name.lower()`, and numbered pages can also sort by them.

You can use raw SQL in filters.
Without `groupBy`, keep aggregates and raw SQL fragments out of the list's selection, sort order and `distinctOn` keys.
For a display field you can compute in JavaScript, select its inputs and use [`map`](../queries/selecting#results-converted-in-code).

With `total: true`, the selection must produce exactly one item per row or group.
Selecting a set-returning function such as `generate_series` can give you incorrect totals and page links.

For an unbound query, pass the page query to `db.$execute`.
Totals require a query bound to a `Db`.

## Loading a page with other data

To show a page of published forms and a count on the Drafts tab, pass both queries to [`db.$select`](../queries/selecting#several-queries-at-once).

```ts
const formsQuery = db.form.where({ published: true }).orderBy("name", "id").select("id", "name")

const { page, draftCount } = await db.$select({
  page: paginateByCursor(formsQuery, { limit: 20 }, { cursor }),
  draftCount: db.form.where({ published: false }).count(),
})
```

This approach doesn’t work with [`total: true`](#with-totals).
In that case, await `paginateByPage` directly.

::: info Row mappings and concurrent changes
For cursor pages and numbered pages without totals, [`map`](../queries/selecting#results-converted-in-code) can run on one item beyond the page.
Keep side effects out of the callback.
The array that it receives includes that item, and on a cursor page requested by `prevCursor`, the index counts from the end of the page.
To number the items, use the `items` of the page instead.

Inserts and deletions can shift items between numbered pages.
With `clampPage: true`, use a [transaction](../transactions) with repeatable read isolation if the items and totals must reflect the same snapshot during concurrent writes.
:::
