# Queries as sources

A query that another query reads as its source: in `FROM`, in a [join](../contributing/architecture/queries/joins.md), or by [`WITH`](unions-and-common-table-expressions.md), such as the nearest administrators of a record among those of its ancestors.
Lowering already builds derived sources, and the compiler compiles them, so the work is mostly the API and the types.

- The source takes its columns from the query, without a declaration: a column for each projection of the query, by the key of its field and of the type of its expression.
- The columns are not the fields of the result of the query, so decide which queries a source takes and how types tell its columns from the result:
  - a [fixed field](../contributing/architecture/queries/selection.md) has no projection;
  - nested rows are JSON, which has no type;
  - a [conversion](../contributing/architecture/queries/results.md#converting-results) of `map` or `transform` runs on the decoded result;
  - a value of a type with a [read expression](../contributing/architecture/sql.md#read-expressions) keeps its PostgreSQL type in a projection of a derived source;
  - the [result mode](../contributing/architecture/queries/results.md#result-modes) applies to an executed query, and a source keeps only its rows.
- `SelectQuery` is typed by a single table, and a `Db` rejects an occurrence of a table that is not of its schema, so a query of such a source needs a state of a source that is no table.
  [Tagged unions of queries](tagged-unions-of-queries.md) need it too.
  Settle this change of the state before 1.0, since the [compatibility rules of 1.x](compatibility-rules-of-1-0.md#rules) keep the emitted declarations of queries valid.
  Decide whether a source of a query that selects the key columns of its table keeps the keys and the relations of the table.
- Decide whether a query that a join takes can read the columns of the sources before it, as `LATERAL` lets it, such as for the last three submissions of each form, and whether the compiler writes `LATERAL` only where the query reads them.
  The compiler writes `LATERAL` for a source marked `lateral`, which lowering does not mark yet.
  Kysely and Drizzle ORM join a subquery, and have methods of their own for `LATERAL`; Orchid ORM has them too, and also writes `LATERAL` for `join` whose callback returns a query that a plain join cannot express ([comparison](../contributing/comparison/queries.md#joins-of-tables)).
- Decide whether one API covers a derived source of `FROM`, which lowering already builds, and `WITH`: the two differ for a query that the statement reads several times, and for `MATERIALIZED`.
- An update from a derived source of a query, `UPDATE ... FROM (SELECT ...)` matched by a key, with [window functions](other-options-of-aggregate-functions.md) such as `row_number() OVER (ORDER BY ...)`, would let [`reorder`](../contributing/architecture/reorder.md#statements) of `@kern-orm/reorder` set the values of the shifted records and of the moved record in one statement after its lock, in place of its read and its two updates.
