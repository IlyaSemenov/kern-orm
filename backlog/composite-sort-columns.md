# Composite columns in keyset pagination

Revisit how [`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) handle columns of PostgreSQL composite types.
The [null tests](https://www.postgresql.org/docs/current/functions-comparison.html) used to place `NULL` also inspect the fields of a composite value.

For a nullable column `pair` of a composite type with two integer fields, insert rows `(id, pair)` of `(1, NULL)`, `(2, ROW(1, NULL))`, and `(3, ROW(1, 2))`.

- In the order `pair ASC NULLS FIRST, id`, the IDs are 1, 3, 2.
  After `{ pair: null, id: 1 }`, the condition `pair IS NOT NULL OR (pair IS NULL AND id > $1)` returns only 3.
- In the order `pair IS NOT NULL, pair, id`, the IDs are 2, 1, 3.
  After ID 2 with the value bound by `param` of the column type, the page is empty because the filter assumes that every non-null value passes `IS NOT NULL`.

Evaluate `IS NOT DISTINCT FROM NULL` and `IS DISTINCT FROM NULL` for the implicit checks and compare index plans on ordinary columns.
Keep an explicit `isNull()`, `isNotNull()`, or negation in the order faithful to its SQL.
Decide how to handle a rank that groups non-null values with `NULL`.
Account for a rank that varies even on a column declared `NOT NULL`.

Check both directions against the full order for `NULL`, all-null, mixed and fully populated values, including ties.
Cover anchors from records, parent queries and cursors.
Check whether plain parameters need a cast to the named composite type when PostgreSQL rejects a comparison with SQLSTATE `0A000` for anonymous record input.
