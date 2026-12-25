# Columns of rows of SQL text from a query

[`declareRows` and `rowsOf`](../contributing/architecture/types/sql-fragments.md) declare the columns of the rows that SQL text names, which nothing checks.
Decide whether named rows can take their columns from a query that the text interpolates as the common table expression, such as `WITH ${s} AS ${query}`, rather than from a declaration.
