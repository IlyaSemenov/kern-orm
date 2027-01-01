# Fields computed at runtime

Fields of a table that code computes from its selected columns, such as a full URL of a stored path, which queries select by their keys, as `computeAtRuntime` and `computeBatchAtRuntime` of Orchid ORM 1.78.47 ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/computed-columns.md)): the first computes the field of each record from the columns that it lists, and the second gets all the records at once and can be asynchronous.

Preliminary decisions:

- They are not in the `computed` option of `declareTable`, whose [computed columns](../contributing/architecture/queries/selection.md#computed-columns) are SQL expressions that queries also filter and sort by.

Open questions:

- Whether [`map`](../contributing/architecture/queries/results.md#converting-results) of a query or of a helper covers the need.
  Unlike `map`, a field of a table reads columns that the query does not select, so the query must load them and leave them out of the result.
- Whether a field can be asynchronous, such as one that loads the values of all the records from another service.
