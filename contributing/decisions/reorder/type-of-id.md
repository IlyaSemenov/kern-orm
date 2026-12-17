# The type of `id` of `reorder` as the input of the key

`id` of the options of `reorder` has the input type of the primary key column, and `reorder` and `ReorderOptions` have no type parameter of their own for it.

```ts
// Chosen: the input type of the key
const options: ReorderOptions<typeof document, "position"> = {
  id: { key: 1 },
  column: "position",
  index: 0,
}

// Alternative: a type parameter `Id` checked apart from the key, which rejects SQL fragments and queries
const options: ReorderOptions<typeof document, "position", { key: number }> = {
  id: { key: 1 },
  column: "position",
  index: 0,
}
```

- A SQL fragment or a query in `id` could choose another record in each statement of `reorder`.
  The input type of most keys, such as of `uuid`, `integer`, `text`, or `bytea`, already rejects them; a type whose input takes any object, such as `jsonb`, or that a query matches structurally, takes them.
- A parameter `Id` checked against the operands of SQL rejects them also for such keys, by their type and by the symbols of the types of expressions and queries.
- It costs a third type parameter of `reorder` and `ReorderOptions`, three more exported types of errors, an explicit `Id` or a narrowed column such as `jsonb.of<T>()` for stored options of a `jsonb` key, a type of the symbols in the inferred type of `id`, which consumers must import to emit their declarations, and a tail of that type in the errors of other checks, such as of a table without a primary key of one column.
  A primary key of `jsonb` or of a custom type that a query matches is not a key of an ordered list in practice.
