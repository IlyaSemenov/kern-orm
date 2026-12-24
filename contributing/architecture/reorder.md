# Reorder

`packages/reorder/` is the package `@kern-orm/reorder`, an extension of the ORM that moves a record to a position among the records of a query, which an integer sort column orders.
Its entry point exports `reorder`, `NeighborNotFoundError`, and the types of its options and of their errors.

## Compatibility

The package follows the [contract of package compatibility](compatibility.md) as a companion of `kern-orm` ([decision](../decisions/packages/extension-packages.md)).
For `group` it imports `or`, `matches`, and `equalityOperators` from the root of `kern-orm`.
For a table with `softDelete` it imports `includeDeleted`, which it applies with `use`.
The application and extension must resolve the same copy for these operators and expressions to work together.

It relies on `db`, `table`, `where` with a callback or column values, `orderBy`, `offset`, `take`, `pluck`, `select` of a callback, `forUpdate`, also of a subquery, `find`, `get`, `max`, and `update` with column values or a callback whose references have `add`.
Building the update must reject a query whose rows it cannot change.
The package also relies on `expr()` of a query of one value with `add` and `sub`, on the references of `select` and `where` with `eq`, `ne`, and `in` of a query, on `$ensureTransaction`, `$schema.$tables`, and the entries of the tables of a `Db`, on `keys.primaryKey`, `name`, `attributes.name`, `attributes.defaultOnUpdate`, and `type.operators.eq` of the columns of a table, and on the types `AnyTable`, `AnyType`, `BoundSelectQuery`, `EqualityOperators`, `PrimaryKeyColumn`, `PrimaryKeyValues`, `RecordListQueryState`, `TypeInput`, `TypeOperators`, and `TypeOutput`.

## Contract

- The query is bound to a `Db` and of many records, and bounds the records of the move as the query of `update` must: by filters, or every record after `all()`, and without an order, a limit, an offset, selected fields, or a row lock.
  The deleted records of a table with soft delete move only when the query chooses them.
  `reorder` builds `update({})` of the query without running it before its first statement, so that the methods of the ORM reject any other query.
  It takes only a query of a `Db`, which runs its statements, so code without a `Db` cannot call it ([backlog](../../backlog/reorder-of-queries-of-a-schema.md)).
- The updates of `reorder` must keep the records in the query, so its filters must stay true when the sort column, group columns, or columns of `defaultOnUpdate` change: the value of the moved record is read from the shifted records by a subquery of the query, which would miss them.
- The target list is the query narrowed by the optional [`group`](../decisions/reorder/target-group.md).
  Its non-empty object gives concrete inputs of columns with `equalityOperators.eq`, each physical column once, excluding the sort column and primary key.
  The values must match the assigned row under the comparisons of `where`.
  A group column must have no `defaultOnUpdate` under any key, so that shifting other records keeps them in the list.
  The caller must authorize the destination independently of the records found there.
  The extension snapshots the values before the first statement and rejects `undefined`, expressions and queries, including where the column input accepts them structurally.
- The order is of the sort column and then of the primary key, which tells apart the records of equal values, so the values need not be unique, such as all `0` in a column added to existing records.
- The sort column must be a non-nullable column of `t.smallint`, `t.integer`, or `t.bigint` outside the primary key and without a transform of its values, also by its physical column: `reorder` adds to its values in SQL, and a transform could reverse its operands.
  Types accept a column whose type decodes to a `number` or a `bigint` and has `mod` of exact arithmetic, which floating-point types lack.
- The primary key must have one column whose type has the operators of `equalityOperators`, and `id` must be a value of the key rather than a SQL fragment or a query, which could choose another record in each statement.
  Types check only that `id` is assignable to the input type of the key column, so a SQL fragment or a query that matches that type structurally passes, such as any one for a key of `jsonb` ([decision](../decisions/reorder/type-of-id.md)).
- The options are one object of `id`, `column`, optional `group`, and exactly one destination of `index`, `after`, and `before` ([decision](../decisions/reorder/options-as-one-object.md)).
  Types reject another number of destinations, checking a destination given beside another one against `NotTheOnlyDestination`, and `reorder` rejects them with a `TypeError` before any statement, since the options may come from an untyped request; a destination of `undefined` counts as missing, as in types, also under `exactOptionalPropertyTypes`.
- `index` is the index of the record in the resulting order of the target list, a safe non-negative integer, checked before any statement; one past the last record or more moves the record to the end.
- `after` and `before` take a value of the primary key of another record of the target list, of the type of `id`, so that a client that shows a part of the list, such as filtered or paged, sends the record next to which a drag and drop put the record rather than its index in the whole list.
  `after: null` moves the record to the start, and `before: null` to the end, so that a client sends the ID of the neighbor or `null` without a branch.

## Statements

In the current transaction, or in a transaction of its own outside of one, without a savepoint: a statement that fails aborts an enclosing transaction anyway.

1. It locks the target list together with the record of `id` within the query in one statement with `FOR UPDATE` in the order of the primary key, so that two moves among the same records lock them in one order and the second waits for the first.
2. It reads the same selection in sort order, checking whether the primary key of each record equals `id`, and that of `after` or `before` when it is not `null`, as PostgreSQL compares them, after the lock, so that it sees what the moves it waited for committed; the comparison also matches an ID that differs from the decoded key, such as a `number` of a `bigint` key.
   With `group` it also selects `matches` of its values, so that only a true result for the moved record means it already belongs to the list.
3. Without the record of `id`, it runs `find` of the query, which rejects with the `NotFoundError` of the application.
   Then, without the record of `after` or `before`, it rejects with `NeighborNotFoundError`, which carries the option and its value, so that the application tells a missing neighbor from a missing record to move ([decision](../decisions/reorder/neighbor-not-found-error.md)).
   A record of `after` or `before` that is the record of `id` rejects with `RangeError`, since no place is next to the record itself.
4. The index of `after` or `before` is that of its record among the other records, without the moved one: `before` moves the record to that index, and `after` to the next.
   For example, moving A before C in `[A, B, C]` gives `[B, A, C]`.
   A record already in the target list at its index, at the end for an index past it, changes nothing.
5. To move the record to the end, it sets its value to the largest value of the target list plus 1, or 0 for an empty list.
   Otherwise it increases by 2 the values of the other records from the index on, and then sets the value of the record to that of the first of them minus 1, which is greater than the values of the records before it.
   The update assigns the group values together with the sort value only when the record enters the target list.
   It chooses the record by a subquery of the base query, so that a record that left the query by a change of its own columns since the read keeps its value.

The updates run over a new occurrence of the table, from the entry of the `Db` of the table, since a query cannot nest a query of its own occurrence, and choose their records by subqueries of the query: the shift by the primary keys of `offset` of the other records in the order, and the value of the record by `take` of them.
The new occurrence includes the deleted records of a table with soft delete, since the query may choose them by `onlyDeleted` or `includeDeleted`.
So the order, ties of equal values included, is that of PostgreSQL in every statement, also for keys whose transform decodes them to fewer distinct values, such as `timestamptz` of microseconds to a `Date`, or that have no ordering operators of the ORM, such as `bytea`.
The shift leaves out the moved record, whose value it sets afterwards, so that its value cannot exceed the type in between.

## Concurrency

- The lock serializes moves among the same records in `READ COMMITTED` while no record joins or leaves them, and moves among other records do not wait for it.
- Records that join the target list after the first lock, such as inserted ones or ones moved from another list, escape it, though the updates may lock them, and the values of a move may then not give the record its position; an application that changes the records of a list concurrently must serialize those changes itself, such as by locking the row of the parent in each of them, including `reorder` on either list of a move between lists.
- The subqueries of both updates lock the records that they choose, so that a record that another transaction changed meanwhile, and that the update waits for, is checked against the filters of the query again on the columns of its new version, and the updates change no record that left the query by them.
  A filter of other tables that reads them without a lock, such as of `exists`, sees them as of the start of each statement in `READ COMMITTED`, so a record, also one that the first lock holds, may leave the query through a change of them that the updates do not see.
- In `REPEATABLE READ` and `SERIALIZABLE`, a move that waited for another one that changed the list may reject with a serialization failure, after which the whole transaction must be retried.
