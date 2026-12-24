# First rows in another order

Rows of [`distinctOn`](../contributing/architecture/queries/distinct.md#first-row-of-each-group) in an order that does not start with its keys, such as the latest submission of each user, newest first, which lowering rejects, since PostgreSQL requires the order of `DISTINCT ON` to start with its keys.

- [`from(query)`](../contributing/architecture/queries/sources.md) of the first rows gives them, with the fields selected first and without the relations of the table, so decide whether the direct form is still worth it.
- A derived source of the first rows, sorted by the keys and then by the order of the query, read in the order of the query with its limit and offset, gives them; an order that starts with the keys keeps one statement.
- The direct form only turns orders that lowering rejects into valid ones, so no query that runs changes.
