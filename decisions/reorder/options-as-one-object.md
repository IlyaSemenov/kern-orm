# Options of `reorder` as one object

`reorder` of `@kern-orm/reorder` takes the query of the list and one object of the primary key value of the record as `id`, the key of the sort column as `column`, and its destination: the zero-based index of the record in the resulting order as `index`, or the primary key value of the record that it goes right after or before as `after` or `before`.

```ts
// Chosen
await reorder(db.field.where({ formId }), { id: fieldId, column: "position", index: 3 })

// Alternative: the ID as an argument, and the sort column as the key of the index
await reorder(db.field.where({ formId }), fieldId, { position: 3 })

// Alternative: the ID as an argument beside an object of the column and the index
await reorder(db.field.where({ formId }), fieldId, { column: "position", index: 3 })
```

- The key of the column is shorter, names the sort column once, and takes the ID as `find` does.
- An object of a column and a number reads as the value of that column, as in `update({ position: 3 })`, while `reorder` puts the record at an index, whose value in the column differs, such as `17`.
- Separate `column` and `index` tell the place in the list from the stored value, and the other ways to give the destination, `after` and `before` another record of the list, are members of the same object exclusive of `index`, while an object keyed by the column would nest them, such as `{ position: { after: otherId } }`.
- The ID as an argument drops the label `id:`, as in `find(fieldId)`, while one object of `ReorderOptions` holds the whole move, which code can build, store, and pass at once.
- `position` as the name of the index is also a usual name of the sort column, so `column: "position", position: 3` repeats it and reads as a value of the column rather than an index in the order.
- objection-reorder takes one object of the ID under the name of the ID column and of the index under the name of the sort column, such as `reorder(query, { id: 5, position: 3 })` ([source](https://github.com/IlyaSemenov/objection-reorder/blob/v2.0.0/src/index.ts#L4-L34)).
