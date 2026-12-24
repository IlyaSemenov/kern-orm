# `map` without a part of the state of its own

In types, `map` sets the `value` part of the state to `"mapped"`, with no part of its own.

```ts
// Chosen: the part that the states of the methods that read the fields narrow
map<S extends SelectQueryState, Binding extends QueryBinding, R>(
  this: SelectQuery<S, Binding>,
  callback: (row: S["result"]) => R & SynchronousResult<R>,
): SelectQuery<
  ChangeState<
    S,
    {
      result: R
      fieldTypes: MappedFieldTypes<S["fieldTypes"], S["result"], R>
      value: "mapped"
    }
  >,
  Binding
>

// select and clearSelect
type RecordQueryState = SelectQueryState & { readonly value: false }
// the aggregate methods, exists, and a row lock, which apply after map
type UnaggregatedQueryState = SelectQueryState & { readonly aggregate: false }
// get, pluck, and groupBy
type UnconvertedQueryState = UnaggregatedQueryState & { readonly value: boolean }

// Alternative: a part of its own, which the states that reject map name too
map<S extends SelectQueryState, Binding extends QueryBinding, R>(
  this: SelectQuery<S, Binding>,
  callback: (row: S["result"]) => R & SynchronousResult<R>,
): SelectQuery<ChangeState<S, { result: R; mapped: true }>, Binding>

type RecordQueryState = SelectQueryState & { readonly value: false; readonly mapped: false }
type UnconvertedQueryState = UnaggregatedQueryState & { readonly mapped: false }
```

- A part of its own adds about 4 instantiations to each method that changes the state, up to 3% of a query, as the `aggregate` part does ([benchmark](../../../benchmarks/types/queries.bench.ts)).
- `RecordQueryState` would need to name it, which also rejects a function generic over the state that narrows only `value`:

  ```ts
  function selectName<S extends QueryStateOf<typeof form> & { readonly value: false }>(
    query: SelectQuery<S>,
  ) {
    return query.select("name") // with a part of map, S may be mapped, so select rejects it
  }
  ```

- With either design, a function generic over the state that calls `get`, `pluck`, or `groupBy` must reject a query of `map` beside narrowing `aggregate`, unlike with `map` that sets the `aggregate` part to `true` too.
  That alternative also makes the aggregate methods and `exists` reject a query of `map`, such as to count the rows of a query that a helper of `map` defines.
