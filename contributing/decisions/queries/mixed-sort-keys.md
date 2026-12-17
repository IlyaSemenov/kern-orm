# Mixed sort keys

The overloads of `orderBy` accept column keys, objects with directions, and callbacks together.
The first two give callbacks the selected fields of records or the expression of a value.
The last gives them just the columns and relations, which are available even after `map` or when the query type does not specify a result mode.

A separate last overload for columns alone saves 10 instantiations on each query below.
But when a column key after a callback is misspelled, TypeScript uses that last overload to report an error on the callback and gives its parameter an implicit `any`.
With the shared last overload, TypeScript 7 points to the misspelled key in `db.field.orderBy(field => field.form.get("name"), "postion")`.

```ts
db.field.orderBy(field => field.form.get("name"), "position")
db.field.orderBy(field => field.form.get("name")).orderBy("position")
```

Keeping three more overloads for a single callback ahead of the mixed ones saves 24 instantiations on a query with just that callback.
It costs 90 more on the second query above.
With the shared overloads, both ways to write the order cost the same in this example.

Instantiations with TypeScript 7 and the [query benchmarks](../../../benchmarks/types/queries.bench.ts), with the mixed call warmed up on another table:

| Query                               | Shared overloads | Single-callback overloads first |
| ----------------------------------- | ---------------: | ------------------------------: |
| Callback and `pluck`                |              200 |                             176 |
| Aggregate of a relation and `pluck` |              328 |                             304 |
| Relation and column in one call     |              254 |                             254 |
| Relation and column in two calls    |              254 |                             344 |
