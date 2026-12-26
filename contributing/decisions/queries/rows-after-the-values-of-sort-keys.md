# Rows after the values of sort keys

`after` and `before` are filters that keep the rows after, or before, the values of the sort keys of a query, in the order that the query has when the method is called.
The values are an object with the keys of columns and selected fields:

```ts
const formsQuery = db.form.orderBy("name", "id").select("id", "name")

// Chosen
const page = await formsQuery.after(lastForm).limit(20)

// Positional values
const page = await formsQuery.after(["Survey", formId]).limit(20)

// A method of pages with cursors
const page = await formsQuery.paginate({ first: 20, after: cursor })
```

## Values by key

For a column of the table, `after` and `before` look up the column key first, then a selected field of the column, so a record of the table, or the columns of the row of a parent query, is the object of values as it is.

Positional values, such as `after([3, 17])`, would also serve sort keys that no field has selected.
But a value would be compared with another sort key when the order changes, such as when a helper adds a sort key before the others, the values of a record would have to be listed in the order of the sort keys, and types could not check them, since they do not know the order.
An array is rejected, so a positional form stays free.

## Values of selected fields

For another sort key, such as a joined column or an expression, they look up the key of its selected field, so that the last record of a page is the object of values here too:

```ts
const page = await db.field
  .join({ form: db.form }, field => field.$joined.form.id.eq(field.formId))
  .select("id", field => ({
    formName: field.$joined.form.name,
  }))
  .orderBy("formName", "id")
  .after(lastField)
  .limit(20)
```

- With values of only the columns of the table, such a list would need `from(query)`, although `orderBy` takes its sort keys.
- A field under the key of a column of the table, such as `name` of the form in a query of fields with a column `name`, is rejected as such a sort key rather than read.
  The types and a record of the table give the value of the column under this key, so one key would have two meanings.
- An aggregate and a query are rejected rather than compared, since `WHERE` cannot hold an aggregate, and the condition would repeat a query.

## Types without the order

Types do not track the order of a query, so every property of `SortKeyValues` is optional, and an object that lacks the value of a sort key is rejected at runtime, naming the column or the field.

A part of the state that tracked the order could require the values of the sort keys.
But `orderBy` would then change the state, so that, as a [method that changes the state](state-changing-methods-on-unions.md), it would no longer apply to a union of queries, and a conditional order would no longer assign back in `query = query.orderBy(...)`.
The cost of this part in instantiations was not measured.

## A condition built at the call

The condition is built when the method is called, from the sort keys that the query has then, as `where` builds its condition.

A condition built at lowering from the final order would also compare a sort key that a later `orderBy` adds.
But a missing value would be reported when the query is compiled, far from the call, and a helper that adds a sort key would change a filter that was applied before it.

## A filter apart from pagination

`after` and `before` keep the order, the limit, the offset, and the fields of the query, and read no cursor.

Pagination by a cursor, as MikroORM, Prisma ORM, and Hibernate ORM have, would also read the previous page in the opposite order, and return an encoded cursor of the next page in MikroORM or a `KeyedPage` in Hibernate ORM ([comparison](../../comparison/queries.md#rows-after-the-values-of-sort-keys)).
As filters, `after` and `before` also give the next record of each record in a nested query and the number of rows before a record with `count`, and leave cursors and pages to [a package on top of them](pages-of-a-list.md).

## A rank of `NULL` chosen by the order

An index of a nullable column does not bound the rows after a value where the rows of `NULL` come after it, which the condition then joins with `OR`, so a list of a nullable column whose every page starts at its values in an index sorts by the rank of `NULL` before the column, with an index of both:

```ts
const formsQuery = db.form.orderBy(form => [form.archivedAt.isNull(), form.archivedAt, form.id])
// CREATE INDEX ON form ((archived_at IS NULL), archived_at, id)
```

`after` reads the rank from the value of the column, so the values stay those of the columns.

orchid-pagination rewrites the order of its query to the rank and the column itself, so that users write no rank ([source](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/order.ts#L13-L25)).
It reads every page of a list, while `after` is a filter of a query whose order users write, and the first page of a list is a query without it:

- An order rewritten only for a query of `after` would read the first page by `archived_at, id` and the other pages by the rank, which need two indexes, or a sort of the first page.
- An order rewritten for every query that sorts by a nullable column would read none of them in the order of a plain index of the column.
- `distinct` rejects a sort key that is not one of the fields that it compares, so it would reject a query of `after` that sorts by a nullable column, which it takes without the rank.

## SQL forms

The condition compares adjacent sort keys of one direction as rows, `(a, b) > ($1, $2)`, joins the others as alternatives, `a > $1 OR (a = $1 AND ...)`, and adds the bound of the first sort keys before alternatives, `a >= $1 AND (a > $1 OR ...)`.
A nullable column without its rank whose rows of `NULL` come after the values is compared as alternatives, `a > $1 OR a IS NOT DISTINCT FROM NULL`, since `a IS NULL` also holds for a composite value whose fields are all `NULL`; it is the same condition for other types, so the form does not depend on the type.
A rank and its column are compared as rows, `(a IS NULL, a, id) > (FALSE, $1, $2)`; where no rank comes after that of the value, the condition selects the rows of its rank, `a IS NULL AND id > $1`, and for `NULL` of the rank that comes first, it compares the rank and the sort keys after the column as rows, `(NOT a IS NULL, id) > (FALSE, $1)`; a rank after sort keys of its direction continues their comparison of rows, `(b, a IS NULL, a, id) > ($1, FALSE, $2, $3)`, which an index of all of them bounds.
A value whose `NULL` only PostgreSQL tells, such as a column of the row of a parent query, is compared as alternatives also after the rank, since rows that compare `NULL`, `(a IS NULL, a, id) > (TRUE, NULL, $2)`, leave out the rows of `NULL` after it.

Three other forms are from orchid-pagination ([source](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/where.ts#L20-L65)):

- Rows of swapped sides, `(a, $2) > ($1, b)`, compare a sort key of the other direction with its sides swapped.
  They get the same plan as the bound with alternatives, but sort keys that may read `NULL` need alternatives anyway, so they would be a second form for the same plan.
- Rows with the rank of `NULL`, `(a IS NULL, a, id) > (false, $1, $2)`, in a query that sorts by the column, are one form for every place of `NULL`, but no index of the columns bounds them.
- Rows of the rank without the column for `NULL` of the rank that comes last, `(a IS NULL, id) > (true, $1)`, are the form of the rank that comes first, but an index of the rank, the column, and `id` bounds a comparison of rows only by its columns up to the first that it leaves out, so the scan reads the rows of `NULL` up to the value.

For a page of 20 rows after row 15100 of 30000, or after the row with id 15000, the 5000th of 10000 rows with a score of `NULL`, read through an index of the sort keys on PostgreSQL 18.4 ([benchmark](../../../benchmarks/suites/keyset-filter.ts)):

- For sort keys of one direction, rows read only the rows of the page, 22 blocks.
  Alternatives alone, as Rails and Hibernate ORM write them, read and remove the 15076 rows up to the values, about 15000 blocks, and take about 150 times as long; a bound with alternatives, as MikroORM writes it, reads and removes the 76 rows of the value of the first sort key up to the values, 99 blocks, and takes about 1.5 to 2 times as long as rows.
- For sort keys of two directions, a bound with alternatives and rows of swapped sides read and remove the 75 rows of the value of the first sort key up to the values, while alternatives alone read and remove the 15075 rows up to the values and take about 100 times as long.
- For a nullable column without its rank whose rows of `NULL` come first, rows read only the rows of the page, while rows with the rank of `NULL` read about 10000 blocks and take about 250 times as long.
- For a nullable column without its rank whose rows of `NULL` come after the values, alternatives and rows with the rank of `NULL` both read and remove the 10051 rows up to the values, about 10000 blocks, in the same time.
- With the rank before the column and an index of both, rows after a score read only the rows of the page, 22 blocks, as for sort keys of one direction.
  After `NULL` of the rank that comes last, the rows of the rank read 5 blocks, since PostgreSQL 18 skips over the column, whose only value in the rank is `NULL`, to `id`, while rows of the rank without the column pass over the rows of `NULL` up to the value in the index, 22 blocks, and take about 16 times as long.
- After `NULL` of the rank that comes first, rows of the rank without the column pass over the rows of `NULL` up to the value too, while alternatives of the other rank and the rows of `NULL` after the value read and remove the 5000 rows of `NULL` up to the value and take about 3 times as long ([backlog](../../../backlog/index-bounds-of-nullable-sort-keys.md)).
