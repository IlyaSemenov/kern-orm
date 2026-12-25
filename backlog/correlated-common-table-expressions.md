# Correlated common table expressions

A query of [`cte`](../contributing/architecture/queries/sources.md#common-table-expressions) that reads a row of a query around its reads, such as `cte(form.submissions.select("id"))` in the callback of `select`.
The compiler rejects it, so a helper that passes its argument to `cte` rejects a correlated argument.

- The definition can stand in `WITH` of the nested query that contains all its reads and sees the row, without a change of the API.
- Decide whether the place then depends on what the query reads, or the code asks for it, since `WITH` in a subquery of `EXISTS` keeps PostgreSQL from joining its rows.
- SQLAlchemy asks for it: `cte(nesting=True)` stands in `WITH` of the query that reads it ([source](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/selectable.py#L2726-L2776)).
