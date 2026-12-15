# `NeighborNotFoundError` of a missing record of `after` or `before`

`reorder` of `@kern-orm/reorder` rejects with `NeighborNotFoundError`, a class of its own, when the target list has no record of `after` or `before`, and with the `NotFoundError` of kern-orm when the query has no record of `id`.

```ts
// Chosen: a class of its own, which an application tells from a missing record of `id`
try {
  await reorder(db.task.where({ status }), { id: taskId, column: "position", after: previousId })
} catch (error) {
  if (error instanceof NotFoundError) {
    return c.notFound()
  }
  if (error instanceof NeighborNotFoundError) {
    return c.json({ error: "The list has changed; reload it" }, 409)
  }
  throw error
}

// Alternative: `NotFoundError` of `find` of the query for both records
```

- Without the record of `id`, nothing is left to move, while without the neighbor, the place that the client chose is gone from the list, and the record to move still belongs to the query, so applications answer them differently, such as with 404 and with 409 and a reload of the list.
- `NotFoundError` for both lets one `instanceof NotFoundError` check handle either missing record, but does not tell which record is missing.
- `NeighborNotFoundError` cannot extend `NotFoundError`, which would let a handler of `NotFoundError` take both: the application’s query supplies its own `NotFoundError` through `find`, while a subclass would extend the class from the extension’s copy of kern-orm.
  A move without `group` can use a query from another copy.
