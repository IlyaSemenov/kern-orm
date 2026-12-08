# `reorder` of a composite primary key

`reorder` of `@kern-orm/reorder` for a table whose primary key has several columns, such as the order of the groups of a user in `membership (user_id, group_id, position)`, with `id` as the values of the columns of the key in their order, as `find(userId, groupId)` takes them.

- Needs [`in` of several columns](in-of-several-columns.md), by which the shift and the update of the moved record choose the records by subqueries of the query.
- Compare the key with `id` by the `eq` of each column, in `where` of an object of the columns and in the fields that tell the moved record, and exclude the moved record from the shift by `ne` of any column; the package imports only types from `kern-orm` ([workspaces](../development/workspaces.md)), so it builds the conditions without `and` and `not`.
- Order records of equal values by every column of the key.
- Type `id` as a tuple of the inputs of the columns of the key, and reject a tuple of another length.
