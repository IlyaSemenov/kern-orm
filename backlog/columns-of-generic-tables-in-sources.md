# Columns of generic tables in sources

`from`, `cte`, and `unionAll` reject a query of a function generic over its table when it selects a column of that table, while they take it with the table itself:

```ts
function readNames<T extends typeof form>(table: T) {
  return from(from(table).select("name")) // rejected
}
```

Their checks of the selected fields, such as `UnionCheck`, stay unresolved while the type of the column depends on `T`, so no query satisfies them.
