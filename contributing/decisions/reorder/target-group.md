# A target group within the query of `reorder`

The query bounds the records that a move may touch.
The column values of `group` select the target list within that query and put the moved record in it.

```ts
// Chosen: the query covers both lists
await reorder(db.field.where({ formId }), {
  id: fieldId,
  column: "position",
  group: { sectionId },
  after: otherId,
})
```

A separate `set` could also update unrelated columns, such as a label, and let the query express the full target list.

```ts
// Alternative: the query selects the target list
await reorder(db.field.where({ formId, sectionId }), {
  id: fieldId,
  column: "position",
  set: { sectionId },
  after: otherId,
})
```

A record entering the list would be outside the query.
Looking it up by ID alone would accept a field of another form, and the two values of `sectionId` could disagree.
An explicit source query would restore the boundary at the cost of a second query to specify and still leave the assignment independent of the destination.

With `group`, one set of values serves both purposes.
This limits the grouping conditions to equality and requires the caller to choose values that keep the record within the base query.

Checking membership after the update would catch a query that excludes the destination entirely, but it would miss a filter that excludes only some neighbors.
The check would also fail after the writes, which a caller could commit by catching the error inside its transaction.
