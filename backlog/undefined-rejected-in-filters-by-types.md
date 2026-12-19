# `undefined` rejected in filters by types

Without `exactOptionalPropertyTypes`, types accept a value that can be `undefined` in an object passed to `where`, which throws at runtime ([decision](../contributing/decisions/expressions/undefined-in-object-conditions.md)).
A check of the object by its own keys, as `matches` does, would reject a required property that can be `undefined` and still take an object whose properties are optional:

```ts
db.form.where({ id: params.id }) // params.id: string | undefined, a type error
db.form.where(filter) // filter: { id?: string }
```

- It needs a type parameter of the filter, which loses the columns of the conditions of `or` and `and` ([decision](../contributing/decisions/expressions/where-filter-type.md)), so find a form that checks only a plain object, such as an overload.
- Objects in `and`, `or`, and `not` have no table to check against until `where`, so a check of a plain object leaves them out.
- It rejects code that type-checks today, even when the value is never `undefined` at runtime.
- `where` is called on most queries; measure the cost with `bench:types`.
