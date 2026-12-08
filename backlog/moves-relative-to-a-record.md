# Moves relative to a record

`reorder` of `@kern-orm/reorder` with `before` or `after` the primary key value of another record of the list in place of `index`, such as `reorder(query, { id: fieldId, column: "position", after: previousFieldId })`, so that a client that shows a filtered or paged part of the list sends the record next to which a drag and drop put the record rather than its index in the whole list.

- Type `index`, `before`, and `after` as exclusive members of the options, with an error that names the reason.
- Decide whether a neighbor outside the query rejects with `NotFoundError`, as the moved record does, and what a move next to the record itself does.
- Read the index of the neighbor in the same order after the lock, so that the move keeps the guarantees of concurrent moves of `index`.
  Count that index among the other records, without the moved one: `before` moves the record to that index, and `after` to the next.
  For example, moving A before C in `[A, B, C]` gives `[B, A, C]`.
