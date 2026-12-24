# Further capabilities of joins

What [`join` and `leftJoin`](../contributing/architecture/queries/joins.md) leave out; each needs a use case.

- Sort keys of joined columns in [`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys), which reject them, as those of `$through`.
  The values come by column key of the table of the query, so the values of joined columns need keys of their own, as [expressions as sort keys](expressions-as-sort-keys-of-after-and-before.md) do.
  A query over the [rows of the query](../contributing/architecture/queries/sources.md) sorts by them as its own columns.
- A row lock of the rows of joined sources; PostgreSQL rejects it for the nullable side of an outer join.
- The columns of a source of `leftJoin` selected as one record that is `null` without a match, as `nullable` of [`columnsOf`](../contributing/architecture/sql-queries.md) gives it, and as `"author.*"` of Orchid ORM selects the joined record ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/join.md#select-full-joined-records)).
- `RIGHT JOIN`, `FULL JOIN`, and `CROSS JOIN`: the first two make the columns of the table of the query nullable, which its column keys and relations do not tell; `join` with the condition `TRUE` gives the last.
  Kysely and Drizzle ORM [have all three](../contributing/comparison/queries.md#joins-of-tables), and Orchid ORM the first two.
- A join by the condition of a relation, without repeating its keys, as `join("messages")` of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/join.md#join-relation)).
