# Row locks rejected by the state in types

Types reject a row lock of an aggregate query and of a query of `exists` by `UnaggregatedQueryState`.

```ts
// Chosen: reject aggregate queries and exists in types
type UnaggregatedQueryState = SelectQueryState & { readonly aggregate: false }

forUpdate<Q extends QueryOf<UnaggregatedQueryState>>(this: Q, options?: RowLockOptions): Q

// Alternative: a constraint of any query
forUpdate<Q extends AnySelectQuery>(this: Q, options?: RowLockOptions): Q
```

`db.submission.count().forUpdate()` is a type error, whereas with a constraint of any query it passes types and throws "forUpdate cannot be used after an aggregate".

- Compared with a constraint of any query, it adds about 35 instantiations, 13% of a query of `find` and `select`, to a call, and each of the four methods adds about 1% to a helper ([benchmark](../../../benchmarks/types/queries.bench.ts)).
