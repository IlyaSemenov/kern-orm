# Unions and common table expressions

`UNION ALL` of queries, `WITH` queries, and queries of a derived source of another query, such as the nearest administrators of a record among those of its ancestors.
[Tagged unions of queries](tagged-unions-of-queries.md) combine queries of different fields.
[Records of a relation at any depth](records-of-a-relation-at-any-depth.md) need `WITH RECURSIVE` too.
A query of `WITH` that locks the rows that the rest of a statement changes, such as `WITH locked AS (SELECT ... FOR UPDATE) UPDATE ...`, is written as SQL text with the query interpolated until then.
[Groups](../contributing/architecture/queries/aggregates.md#groups) of the rows of a union of queries need it too.

A query that another query reads as its source, by `WITH` or in `FROM`:

- The source takes its columns from the query, without a declaration: a column for each projection of the query, by the key of its field and of the type of its expression.
- The columns are not the fields of the result of the query, so decide which queries a source takes and how types tell its columns from the result:
  - a [fixed field](../contributing/architecture/queries/selection.md) has no projection;
  - nested rows are JSON, which has no type;
  - a [conversion](../contributing/architecture/queries/results.md#converting-results) of `map` or `transform` runs on the decoded result;
  - a value of a type with a [read expression](../contributing/architecture/sql.md#read-expressions) keeps its PostgreSQL type in a projection of a derived source;
  - the [result mode](../contributing/architecture/queries/results.md#result-modes) applies to an executed query, and a source keeps only its rows.
- `SelectQuery` is typed by a single table, and a `Db` rejects an occurrence of a table that is not of its schema, so a query of such a source needs a state of a source that is no table, as [joins](joins.md) need the shape of all the sources of a query.
  Decide whether a source of a query that selects the key columns of its table keeps the keys and the relations of the table.
- Decide who names a common table expression, the code or the compiler, which creates the other aliases of a statement, and where the statement writes `WITH` of a query that is nested: PostgreSQL reads an unqualified name of a source as the common table expression of that name where one is visible, also in place of a table ([SQL generation](../contributing/architecture/sql.md#statements)).
- Decide whether one API covers a derived source of `FROM`, which lowering already builds, and `WITH`: the two differ for a query that the statement reads several times, and for `MATERIALIZED`.
- A statement that changes rows in `WITH`, such as `UPDATE ... RETURNING` whose rows the rest of the statement reads, is a later step, as `WITH RECURSIVE` is.
- An update from a derived source of a query, `UPDATE ... FROM (SELECT ...)` matched by a key, with [window functions](other-options-of-aggregate-functions.md) such as `row_number() OVER (ORDER BY ...)`, would let [`reorder`](../contributing/architecture/reorder.md#statements) of `@kern-orm/reorder` set the values of the shifted records and of the moved record in one statement after its lock, in place of its read and its two updates.

Rows of SQL text stay beside it, for the statements that the queries do not build: [`declareRows` and `rowsOf`](../contributing/architecture/types/sql-fragments.md) declare the columns that the text gives the rows, which nothing checks.
Decide whether named rows of SQL text can take their columns from a query that the text interpolates as the common table expression, such as `WITH ${s} AS ${query}`, rather than from a declaration.
