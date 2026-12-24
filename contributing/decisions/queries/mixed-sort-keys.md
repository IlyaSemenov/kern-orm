# Mixed sort keys

TypeScript checks a call of `orderBy` first against an overload that takes only columns, so that such a call does not compute the keys of the selected fields.
The other three overloads are shared by keys, objects with directions, and callbacks:

- That of records also takes the keys of the selected fields, and gives callbacks their expressions.
- That of values gives callbacks the expression of the value.
- The last gives callbacks just the columns and relations, which are available even after `map` or when the query type does not specify a result mode.

The first overload costs more in calls with callbacks, which TypeScript tries against it too.

Instantiations with TypeScript 7 of a query of `db.field`, with the same calls warmed up on another table:

| Query                                                     | Shared overloads alone | With the first overload |
| --------------------------------------------------------- | ---------------------: | ----------------------: |
| `select` of two columns, `orderBy("position")`            |                    511 |                     385 |
| The same with `orderBy({ position: "desc" }, "id")`       |                    528 |                     413 |
| `select` of an expression, `orderBy("position")`          |                    767 |                     617 |
| `select` of two columns, `orderBy` of a callback and `id` |                    669 |                     697 |
| `select` of an expression, `orderBy` of its key           |                    784 |                     835 |
| `orderBy` of a callback alone                             |                    294 |                     334 |

Without the check that every record has the field, a call with a callback or the key of a field after `select` would cost about 100 instantiations less, but a query that selects a field conditionally could then sort by it and fail at runtime.

A separate overload for columns alone in the last place saves 10 instantiations on each query below.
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
