# Pages of a list

`@kern-orm/pagination` builds a query with a result conversion for pages by cursor and by number without totals.
For totals, it executes the query on its `Db`.

```ts
const formsQuery = db.form.orderBy("name", "id").pluck("name")

const pageQuery = paginateByCursor(formsQuery, { limit: 20 }, { cursor })
const result = await db.$select({ page: pageQuery, count: formsQuery.count() })
```

## Sort columns alongside the result

`withSortKeyValues` reads each sort column by position in the PostgreSQL result, adding a projection only when no selected field has its original text.
The result plan pairs those values with each item after its mappings.
The separate `createKeysetAnchor` turns them into operands of `after` and `before`.

Serializing application values could use just the selected fields of a decoded record.
An unselected column, a read expression, a conversion of SQL NULL or a mapping can leave that record without the value that PostgreSQL compared.
A conversion to a JavaScript Date, for example, makes two timestamps a microsecond apart indistinguishable.
The text route requires PostgreSQL types and session settings that round-trip their own output.
It also reveals the underlying values even when a read expression hides them.

orchid-pagination [adds aliases and captures the values before mapping](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/alias.ts).
That works without changing the ORM, but stores the values of one execution on the prepared pagination object.
A public API to inspect the order and add projections after mapping would allow other uses, but would require each extension to understand column references, selected aliases and NULL ranks.
The two functions leave those rules with the keyset filter.

## Cursor contents

The token carries the direction and the PostgreSQL text by the key of the column, or of the selected field for a column of a joined table.
The keys detect missing and extra columns and keep values associated with their columns through reversal.
An order fingerprint could detect direction changes too, but a change of filters, permissions or tenant still requires the caller to choose when to restart a list.

A primary key alone could shorten a token and hide other sort columns.
Looking up the anchor as Prisma ORM does ([comparison](../../comparison/queries.md#rows-after-the-values-of-sort-keys)) would require a lookup under the appropriate access filters and support for composite keys.
A deletion would lose the anchor and an update would move it.

## Execution

orchid-pagination offers [a prepared query and a separate finalizer](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/paginator.ts) and factories that bind a configuration.
The query and finalizer can be passed around independently, but the caller has to match them.
A native query of `transform` keeps both together, including in a nested selection.
The configuration can be shared as an object, at the cost of passing it at each call.

For totals, `$select` gives the items and count the same snapshot with one statement.
It returns a record query, which cannot take a final transformation or nest in a selection.
The extension therefore returns a promise for this option.
Counting first, as [orchid-pagination](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/page/paginator.ts) does, lets the count choose the offset at the cost of another statement for a nonempty page.
Only clamping uses that form.
