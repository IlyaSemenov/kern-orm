# Hidden columns of queries chosen by a condition

When a condition chooses the query of `from`, TypeScript reduces the type of the choice to the query with fewer fields, so the source can have a column that its type lacks.
`select("*")` and a spread of the columns select it, also in place of another field:

```ts
const source = from(withName ? db.form.select("id", "name") : db.form.select("id"))

const forms = await source.select(form => ({
  name: form.id,
  ...form,
}))
// Typed as { id: string; name: string }[], but with `withName`, `name` is the name of the form rather than its `id`.
```

With a field of another type than the column, such as a number, a value does not match its type at all.

Decide before 1.0, since a fix can reject queries that work:

- Reject `select("*")` and a spread, as over `unionAll` ([decision](../contributing/decisions/queries/unions-of-queries.md#columns-selected-by-name)).
  But over `from`, which starts without fields, `select("*")` is the usual way to select them, and only a query chosen by a condition has hidden columns.
- Keep TypeScript from reducing the choice, so that `from` rejects a union of queries with different fields.
  A member of `SelectedFieldTypes` with the type of a function of the keys, `(fields: { [K in keyof Fields]?: never }) => void`, does this and still lets a helper take a query with more fields, for up to 5% more instantiations in queries that read the types of the fields, such as `groupBy`.
  But whether the choice takes a method that changes the state, such as `take`, then depends on which of the two queries the code creates first and on the version of TypeScript, which infers the state from one of them, while without the member it takes such a method.
- Leave it as it is: TypeScript types a spread of any object with a property that its type lacks the same way.
