# Reordering Records

To let users reorder a list by drag and drop, keep the order in an integer sort column and move a record with `reorder` of `@kern-orm/reorder` to a new index or next to another record.

## Install

```sh
npm install @kern-orm/reorder
```

## Moving a record

Pass `reorder` the query of the list and `{ id, column, index }`:

```ts
import { reorder } from "@kern-orm/reorder"

const query = db.field.where({ formId })

await reorder(query, { id: fieldId, column: "position", index: 3 })
```

- `id`: the primary key value of the record.
- `column`: the [sort column](#the-sort-column).
- `index`: the zero-based index of the record in the resulting list, among all the records of the query; an index past the last record moves it to the end.
  A client that shows only a part of the list, such as a page or the results of a search, can [pass the ID of a neighbor](#moving-next-to-another-record) instead of the index in the whole list.

Choose the records of the list with filters, as for an [update](../queries/mutations#rows-to-change), or call `all()` to sort every record of the table.
The updates of `reorder` must not change which records match the filters: for example, do not filter by the sort column or by a column of [`defaultOnUpdate`](../tables#defaults-of-updates).

Read the list in the order of the sort column and then of the primary key:

```ts
const fields = await query.orderBy("position", "id").select("id", "label")
```

## Moving next to another record

Pass `after` or `before` with the primary key of a neighbor instead of `index`:

```ts
// Right after another field
await reorder(query, { id: fieldId, column: "position", after: otherFieldId })

// Right before another field
await reorder(query, { id: fieldId, column: "position", before: otherFieldId })

// To the start
await reorder(query, { id: fieldId, column: "position", after: null })

// To the end
await reorder(query, { id: fieldId, column: "position", before: null })
```

Unlike an index, the ID places the record next to its neighbor in the current order, also when other users have changed the list since the client read it.
`null` stands for the start or the end of the whole list, also when the client shows only a page of it; for a record dropped first on a page, pass `before` with the ID of the record that follows it.

## Errors

Before it changes anything, `reorder` rejects:

- with `NotFoundError` of `kern-orm` when the query has no record of `id`, such as a field of another form;
- with `NeighborNotFoundError` of `@kern-orm/reorder` when the query has no record of `after` or `before`, such as one that another user has deleted since the client read the list; its `option` and `id` tell which record is missing;
- with `RangeError` when `index` is not a non-negative safe integer, or `after` or `before` is the moved record itself.

## The sort column

The sort column is a non-nullable column of `t.smallint`, `t.integer`, or `t.bigint` outside the primary key and without a `transform` of its values.
The table needs a single-column primary key whose type provides `eq`, `ne`, and `in` from [`equalityOperators`](../custom-types#operators).

The values need not be unique or consecutive, so you can add the column to existing records with one value, such as `0`, and they keep the order of their primary key until users move them.
To add a record at the end, insert it with the largest value plus 1, as [Locking rows](../locks#locking-rows) shows.

`reorder` may change the sort values of other records and leave gaps between them, so the values grow with the moves; prefer `integer` or `bigint` to `smallint` for lists that users reorder often.

A unique constraint that includes the sort column must be deferred, such as `UNIQUE (form_id, position) DEFERRABLE INITIALLY DEFERRED`, since the records may take the values of each other during a move.
`reorder` preserves uniqueness within the query but may create duplicates with records outside it, so the constraint must not compare the records of the query with others: `UNIQUE (form_id, position)` may fail at `COMMIT` when the query also filters the fields of the form, such as by their status.

## Transactions and concurrent moves

`reorder` runs in the current [transaction](../transactions), or in a transaction of its own outside of one.
In your transaction, its changes commit or roll back with it; to roll back only the changes of `reorder` after an error, run it in a [nested transaction](../transactions#nested-transactions).

It [locks the rows](../locks#locking-rows) of the records of the list before it reads their order, so moves in one list run one after another, while moves in other lists, such as of other forms, do not wait for these locks.
Records that join the list meanwhile, such as an inserted field or a field moved from another form, escape that first lock, and the moved record may then not end up at its position.
To keep every change of a list from running at once, lock the row of the parent in each of them, also before `reorder`:

```ts
await db.$transaction(async () => {
  await db.form.find(formId).forUpdate()
  await reorder(db.field.where({ formId }), {
    id: fieldId,
    column: "position",
    index,
  })
})
```

In a transaction of the isolation level `REPEATABLE READ` or `SERIALIZABLE`, a move that waits for another one that changes the list may reject with a serialization failure; retry the whole transaction then.
