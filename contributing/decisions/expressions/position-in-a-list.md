# `positionIn` of an expression and a list

To read records in the order of a list, such as IDs from a search engine, users sort by `positionIn`, which is `array_position` of PostgreSQL:

```ts
// Chosen
db.form.where(form => form.id.in(ids)).orderBy(form => positionIn(form.id, ids))

// A query of a list of keys
db.form.findMany(ids)

// A filter and a sort key in one method of a query
db.form.inOrderOf("id", ids)

// A method of an expression
db.form.where(form => form.id.in(ids)).orderBy(form => form.id.positionIn(ids))
```

- `findMany` is the shortest for the IDs of a search engine, and takes the list once.
  But its name tells neither whether it sorts nor whether it rejects when a record is missing.
  `find` rejects, as does `find` of a list in Rails, which also sorts, while a search engine may return IDs of deleted records.
  It would apply only to keys, while a list also orders other values, such as statuses, or only puts some records first.
- `inOrderOf`, as `in_order_of` of Rails, takes any column, and the list once.
  But it needs an option to also return records that are not in the list, and gives no position, which a query can also select with `positionIn`.
- A method of an expression would be found by autocompletion beside `in`.
  But a query of one value has no operators, and the types that have `in` include arrays, whose values `array_position` does not find in an array.

How Rails does it is in the [comparison](../../comparison/queries.md#records-in-the-order-of-a-list).

`array_position` searches the list for each record that the query sorts, while a join of `unnest(...) WITH ORDINALITY` reads the list once.
But a sort key cannot add a join to its query, and lists of IDs from a search engine, of up to about a thousand values, do not need one.
