# Aggregates over fields of one expression

An aggregate does not tell apart two fields of one volatile expression that the query groups or sorts by, and neither does `exists` those that it groups by, while the query itself does:

```ts
const draw = sql(t.integer)`floor(random() * 2)::integer`
const query = db.form.select(() => ({
  first: draw,
  second: draw,
}))
const groups = query.groupBy((_form, selected) => [selected.first, selected.second])
await groups // up to 4 groups
await groups.count() // at most 2
await groups.offset(2).exists() // always false
await query.orderBy("first", "second").limit(5).max("id") // chooses the page by `first` only
```

- The statement of an aggregate does not select the fields, except those of `distinct` and the keys of `distinctOn`, so the names of the others give the shared expression, and PostgreSQL merges equal expressions in `GROUP BY`.
- `from(query)` before the aggregate or `exists` gives the right result.
- Preliminary decision: select the named keys in the derived source and refer to them by position; `lowerAggregate`, `lowerExists`, and `lowerDistinctRows` lower the keys.
