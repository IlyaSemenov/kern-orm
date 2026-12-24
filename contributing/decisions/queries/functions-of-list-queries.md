# Typing functions that take list queries

A function that takes a list query of any table, such as a pagination function, names the state and the binding of the query, and the type of its rows in the callback of `transform`:

```ts
export function firstRows<S extends ListQueryState, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
  limit: number,
) {
  return query.limit(limit + 1).transform((rows: S["result"][]) => ({
    items: rows.slice(0, limit),
    hasMore: rows.length > limit,
  }))
}
```

The signature is hard to guess, so the [documentation](../../../docs/orm/queries/composing.md#functions-that-take-list-queries) gives it as a pattern.
Without the type of `rows`, TypeScript infers `items` as `unknown[]`.
A query written in place, such as `db.form.limit(21).transform(...)`, needs none of these types.

## A function that hides the signature

A function such as `defineQueryTransform` could take only the conversion of the rows:

```ts
const firstRows = defineQueryTransform(<Row>(rows: Row[], limit: number) => ({
  items: rows.slice(0, limit),
  hasMore: rows.length > limit,
}))
```

The conversion alone does not tell the change of the query, `limit(limit + 1)`, which would need a second callback.
TypeScript also cannot type the function that it returns, as prototypes on TypeScript 6 and 7 showed:

- When only the row is generic in the returned function, the call gives the right record, but not whether the query is bound to a `Db`, so its result cannot be awaited.
- When the state and the binding are generic in the returned function, the row of the conversion is not, and `items` is `unknown[]`.

## The result as an interface

The result of the conversion could be an interface that reads the row from `this`, which keeps both the record and the binding:

```ts
interface FirstRows<Row> {
  items: Row[]
  hasMore: boolean
}

interface FirstRowsResult extends RowResult {
  readonly result: FirstRows<this["row"]>
}

const firstRows = defineQueryTransform<FirstRowsResult>()((rows, limit: number) => ({
  items: rows.slice(0, limit),
  hasMore: rows.length > limit,
}))
```

It replaces one signature that is hard to guess by two interfaces that are harder to guess, and a second call, since TypeScript does not infer some type arguments when others are given.

Revisit the choice when TypeScript can infer the types of a returned function that is generic in the state of its argument.
