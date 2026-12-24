# Sort keys of fields that generic functions select

`orderBy` rejects the key of a field that a function adds to the selection of a generic query, while a callback takes the field:

```ts
function sortByLowerName<S extends RecordListQueryState<typeof form>, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
) {
  const named = query.select(form => ({
    lowerName: form.name.lower(),
  }))
  named.orderBy("lowerName") // rejected
  return named.orderBy((form, selected) => selected.lowerName)
}
```

`Pick<R, K> extends Record<K, unknown>` instead of `R extends Record<K, unknown>` in `OrderFields` takes the string, but not an object of directions.
It costs 57 to 81 instantiations more in each `orderBy` of a callback or the key of a field after `select`, also outside generic functions.
