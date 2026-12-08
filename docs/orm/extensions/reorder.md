# Reordering Records

To let users reorder a list by drag and drop, such as the fields of a form, keep the order in an integer sort column, and move a record with `reorder` of `@kern-orm/reorder`.
It takes the primary key of the record and its new index in the list, or the primary key of a neighboring record, rather than the order of the whole list.

## Install

```sh
npm install @kern-orm/reorder
```

## Moving a record

To move a field, pass `reorder` the query of the fields of its form and `{ id, column, index }`:

```ts
import { reorder } from "@kern-orm/reorder"
import { NotFoundError } from "kern-orm"

app.post("/forms/:formId/fields/:fieldId/move", async c => {
  const { index } = await c.req.json<{ index: number }>()
  try {
    await reorder(db.field.where({ formId: c.req.param("formId") }), {
      id: c.req.param("fieldId"),
      column: "position",
      index,
    })
  } catch (error) {
    if (error instanceof NotFoundError) {
      return c.notFound()
    }
    if (error instanceof RangeError) {
      return c.json({ error: error.message }, 400)
    }
    throw error
  }
  return c.body(null, 204)
})
```

The options:

- `id`: the primary key value of the record, whatever the primary key column is named.
- `column`: the [sort column](#the-sort-column).
- `index`: the zero-based index of the record in the resulting list, among all the records of the query.
  A client that shows only some of them, such as the fields that match a search, sends the index of the record in the whole list, or the primary key of a neighboring record, as [Moving next to another record](#moving-next-to-another-record) shows.
  An index past the last record moves the record to the end.

Before it changes anything, `reorder` rejects:

- with `NotFoundError` when the query has no record of `id`, such as a field of another form;
- with `RangeError` when a given `index` is not a non-negative safe integer.

Validate the shape of the request body as the rest of the application does: `c.req.json` checks no types, and a body such as `null` fails before `reorder`.

Read the list in the order of the sort column and then of the primary key, which tells apart the records of equal values:

```ts
const fields = await db.field.where({ formId }).orderBy("position", "id").select("id", "label")
```

Choose the records of the list with filters, as for an [update](../queries/mutations#rows-to-change), such as by the parent of the records, or call `all()` to sort every record of the table.
The updates of `reorder` must keep the records in the query: a filter of the sort column itself, such as `field.position.lt(10)`, loses the records that a move shifts out of it, and so does a filter of a column that an update sets, such as one of [`defaultOnUpdate`](../tables#defaults-of-updates) under a filter of the time of the last change.

## Moving next to another record

To put a record right after another one, pass `after` with the primary key of that record instead of `index`, or `after: null` to move the record to the start.
Unlike an index, the ID places the record next to its neighbor in the current order of the query, also when other users have changed the list since the client read it.
A client that shows only a part of the list, such as a page, needs only the ID of the neighbor rather than the index in the whole list:

```ts
import { NeighborNotFoundError, reorder } from "@kern-orm/reorder"
import { NotFoundError } from "kern-orm"

app.post("/tasks/:taskId/move", async c => {
  const { status, after } = await c.req.json<{ status: string; after: string | null }>()
  try {
    await reorder(db.task.where({ status }), {
      id: c.req.param("taskId"),
      column: "position",
      after,
    })
  } catch (error) {
    if (error instanceof NotFoundError) {
      return c.notFound()
    }
    if (error instanceof NeighborNotFoundError) {
      return c.json({ error: "The list has changed; reload it" }, 409)
    }
    throw error
  }
  return c.body(null, 204)
})
```

After a drag and drop in a client that shows every record of the query, such as every task of a status, send the ID of the record that precedes the moved one once the list has it at its new place, such as `list[newIndex - 1]?.id ?? null` for `newIndex` of SortableJS.

Pass `before` instead to move the record right before another one, or `before: null` to move it to the end.
Give exactly one of `index`, `after`, and `before`.

When the client shows only a part of the list, such as a page, `null` stands for the start or the end of the whole list.
For a record dropped first in the part, send `before` with the ID of the record that follows it instead:

```ts
await reorder(db.task.where({ status }), { id: taskId, column: "position", before: nextTaskId })
```

Before it changes anything, `reorder` also rejects:

- with `NeighborNotFoundError` when the query has no record of `after` or `before`, such as a task that another user deleted or moved to another status since the client read the list; its `option` and `id` tell which record is missing;
- with `RangeError` when `after` or `before` is the moved record itself.

## The sort column

The sort column is a non-nullable column of `t.smallint`, `t.integer`, or `t.bigint` outside the primary key and without a `transform` of its values.

The table needs a single-column primary key whose type provides `eq`, `ne`, and `in` from [`equalityOperators`](../custom-types#operators).

The sort column values need not be unique or consecutive, so you can add the column to existing records with one value, such as `0`, and they keep the order of their primary key until users move them.
To add a record at the end, insert it with the largest value plus 1, as [Locking rows](../locks#locking-rows) shows.

When the order changes, `reorder` increases the values of the records after the index by 2, so the values grow with the moves rather than staying within the number of records.
Prefer `integer` or `bigint` to `smallint` for lists that users reorder often.

A unique constraint that includes the sort column must be deferred, such as `UNIQUE (form_id, position) DEFERRABLE INITIALLY DEFERRED`, since the records may take the values of each other while `reorder` shifts them.
If the sort column values are unique among the records of the query, `reorder` keeps them unique among those records alone: with this constraint, the fields of other forms may have the same positions, but a field of the same form that the query leaves out, such as by another filter, may have a value that `reorder` gives a field of the query and make the transaction fail at `COMMIT`.

## Transactions and concurrent moves

`reorder` runs in the current [transaction](../transactions), or in a transaction of its own outside of one.
In your transaction, its changes commit or roll back with it; to roll back only the changes of `reorder` after an error, run it in a [nested transaction](../transactions#nested-transactions).

It [locks the rows](../locks#locking-rows) of the records of the list before it reads their order, so moves in one list run one after another, while moves in other lists, such as of other forms, do not wait for these locks.
Records that join the list meanwhile, such as an inserted field or a field moved from another form, escape that first lock, and the moved record may then not end up at its position.
To keep every change of a list from running at once, lock the row of the parent in each of them, also before `reorder`:

```ts
await db.$transaction(async () => {
  await db.form.find(formId).forUpdate()
  await reorder(db.field.where({ formId }), { id: fieldId, column: "position", index })
})
```

In a transaction of the isolation level `REPEATABLE READ` or `SERIALIZABLE`, a move that waits for another one that changes the list may reject with a serialization failure; retry the whole transaction then.
