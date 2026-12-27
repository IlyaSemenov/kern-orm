# Ranks of `NULL` of composite columns

[`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) take `isNull()`, `isNotNull()`, or the negation of either right before its column for the exact place of `NULL`.
The [null tests](https://www.postgresql.org/docs/current/functions-comparison.html) also read the fields of a composite value, so a page can skip or repeat records, and the [documentation](../docs/orm/queries/sorting.md#composite-sort-columns) recommends sorting by the column itself.

For a nullable column `pair` of a composite type with two integer fields, insert rows `(id, pair)` of `(1, NULL)`, `(2, ROW(1, NULL))`, and `(3, ROW(1, 2))`.
In the order `pair IS NOT NULL, pair, id`, the IDs are 2, 1, 3, and the page after ID 2 is empty, with its value bound by `param`.
A rank also varies on a column declared `NOT NULL`.

`matches(row, { pair: null })` and its negation, which test only for `NULL`, give the right rows as the rank of such a column.
Decide whether the documentation should recommend them, or whether `isNull()` and `isNotNull()` before the column should work too.

The rank as a sort key of its own and the column as a nullable one after it give the right rows, but an index of the rank and the column then bounds a page only by the rank.
Of 20000 rows of an enum, a page of 20 rows after a value read 9820 rows, and a page after `NULL`, where `NULL` comes first within the rank, read 9020.
An option is to compare this way only the columns of types that the application marks, such as with `composite: true` of `defineType`, which can be added without breaking existing types.
A type cannot be recognized without a mark: `citext` and a composite type are defined alike.
The mark does not cover an expression whose type only decodes the value, such as `` sql(t.text)`${row.pair}` ``.
