# Conditional filters of required relations in `use`

A callback of `use` that filters a query of a required relation only in some branches gives a union of queries: the filter ends the guarantee of the row and makes the rows `nullable`, or `optional` for a value.
A union of different states rejects the methods that change the state ([decision](../contributing/decisions/queries/state-changing-methods-on-unions.md)), so the same callback applies to a relation `many` but not to a required one:

```ts
db.field.where(
  field => field.form.use(form => (all ? form : form.where({ published: true }))).exists(), // a type error
)
```

Calling `exists` before `use` or in each branch avoids it, and so does a helper of `defineHelper`, whose branches that differ only by a filter give one query ([architecture](../contributing/architecture/queries.md#helpers)).

- A conditional type of the result of `use` that filters the state of the guaranteed branch gives one query here, also when each branch selects the same fields.
  But TypeScript defers it in a function generic over the state, where methods that change the state, such as `query.use(query => query.orderBy("id")).take()`, then fail; find a form that keeps such functions.
- An overload of `use` that applies only to such a union may keep them, but has the drawbacks of the fallback overloads of the decision above; it was not tried.
- Only branches that differ by a filter may become one query: `optional` and `nullable` in a branch also end the guarantee, so a check of the guarantee alone adds `null` to the result of `form => (flag ? form : form.take().optional())`.
  Branches that select different fields must keep the rows of each with its fields.
- `use` is called on most queries with conditional clauses; measure the cost with `bench:types`.
