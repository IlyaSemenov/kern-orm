# Unions and common table expressions

`UNION ALL` of queries of the same fields, and `WITH` queries, which a query reads as [query sources](../contributing/architecture/queries/sources.md).
[Tagged unions of queries](tagged-unions-of-queries.md) combine queries of different fields.
[Records of a relation at any depth](records-of-a-relation-at-any-depth.md) need `WITH RECURSIVE` too.
A query of `WITH` that locks the rows that the rest of a statement changes, such as `WITH locked AS (SELECT ... FOR UPDATE) UPDATE ...`, is written as SQL text with the query interpolated until then.
[Groups](../contributing/architecture/queries/aggregates.md#groups) of the rows of a union of queries need it too.

- Decide who names a common table expression, the code or the compiler, which creates the other aliases of a statement, and where the statement writes `WITH` of a query that is nested: PostgreSQL reads an unqualified name of a source as the common table expression of that name where one is visible, also in place of a table ([SQL generation](../contributing/architecture/sql.md#statements)).
- A statement that changes rows in `WITH`, such as `UPDATE ... RETURNING` whose rows the rest of the statement reads, is a later step, as `WITH RECURSIVE` is.

Rows of SQL text stay beside it, for the statements that the queries do not build: [`declareRows` and `rowsOf`](../contributing/architecture/types/sql-fragments.md) declare the columns that the text gives the rows, which nothing checks.
Decide whether named rows of SQL text can take their columns from a query that the text interpolates as the common table expression, such as `WITH ${s} AS ${query}`, rather than from a declaration.
