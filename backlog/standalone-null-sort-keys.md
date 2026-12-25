# Standalone null tests as sort keys

[`after` and `before`](../docs/orm/queries/sorting.md) accept the rank of `NULL` immediately before the same column, and on its own only as a selected field, whose Boolean value they read.
A query may need to group rows by whether a value is present and order each group by other columns.

For example, list published forms with a deadline first, newest first within each group regardless of the deadline itself.

```ts
db.form
  .where({ published: true })
  .orderBy(form => [form.deadline.isNull(), { createdAt: "desc" }, { id: "desc" }])
```

Support `column.isNull()`, `column.isNotNull()`, and their negations on their own without selecting them, in both directions, including mixed orders like the one above.
Unlike [arbitrary expressions](expressions-as-sort-keys-of-after-and-before.md), these keys can derive their value from a record by testing the column for `null`.
Decide whether `withSortKeyValues` and `createKeysetAnchor` should carry the boolean or the column text, considering what a public cursor exposes.
Test `paginateByCursor` in both directions when the group boundary falls inside a page and when it falls exactly between pages.

Compare query plans with indexes on `(published, (deadline IS NULL), created_at DESC, id DESC)`, `(published, (deadline IS NOT NULL), created_at DESC, id DESC)`, and `(published, created_at, id)`.
Document which conditions bound each scan and whether a sort remains.
Update the [query architecture](../contributing/architecture/queries.md), the [decision on sort keys](../contributing/decisions/queries/rows-after-the-values-of-sort-keys.md), the sorting guide, tests and a changeset.
