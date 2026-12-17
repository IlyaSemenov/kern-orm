# Conditional clauses without `if`

A callback of `use` adds a clause conditionally by returning the query with or without it, and `TRUE` takes the place of a condition of `where` left out:

```ts
db.form.use(form => (showAll ? form : form.limit(20)))
db.form.where(form => (search !== undefined ? form.name.ilike(search) : TRUE))
```

A method like `if` of Orchid ORM or `$if` of Kysely ([comparison](../../comparison/queries.md#conditional-clauses)) would need no branch that returns the query unchanged:

```ts
db.form.if(!showAll, form => form.limit(20))
db.form.if(search !== undefined, query => query.where(form => form.name.ilike(search!)))
```

- A conditional filter is as short with `TRUE` as with `if`.
- TypeScript does not narrow a value by a condition passed as an argument, so a callback that uses an optional value needs an assertion, such as `search!`, while a conditional expression narrows it.
- If the result were a union of the queries of both branches, as with `use`, the same [methods would reject it](state-changing-methods-on-unions.md), so `if` would only be a second way to write `use`.
- If the fields that the callback adds became optional, as in both projects, the type of the records would show them, where TypeScript can reduce the union of `use` to the query without them.
  But a field of [`fixed`](name-of-fixed.md) in the other case is in the type of every record, and is never missing.
