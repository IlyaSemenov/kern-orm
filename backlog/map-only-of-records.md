# `map` only of records

`map` converts the records of a query, but also applies to a query of values, such as of `get`, `pluck`, or an aggregate method, where it has no records to convert, so a query of one value has both `map` and `transform`.

- Decide whether `map` rejects a query of one value, and of `pluck`, or keeps converting its values.
- `map` of a query of one value differs from `transform` in what the [user documentation](../docs/orm/queries/selecting.md) shows: it skips the callback for a missing row, such as of `optional().map(slugify)`, where `transform` would receive `undefined`, and the query keeps `where` and `orderBy` after it; a query of `pluck` also keeps `limit` and `take` after `map`.
