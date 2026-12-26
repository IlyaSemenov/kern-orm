# Choice between helpers

Helpers of different effects are different types, and a choice between them is made in a callback of `use`, whose result is that of either branch:

```ts
db.form.insert(values).use(query => (returnName ? query.use(selectName) : query))
// number | { name: string }
```

- Without the comparison of effects, TypeScript takes most helpers for one type, and a choice between them for one of them: `insert(values).use(returnName ? selectName : same)` would have the result `number`, and `use(single ? takeFirst : same)` a list.
- A further signature of `use` that takes a union of helpers and gives the union of their results would accept the choice as the argument.
  It must check the table, the relations, and the arguments of each helper separately, since TypeScript 6 infers one table from helpers of two.
  In a prototype without these checks, each use of a helper took 12% to 19% more instantiations, and the error of a wrong argument of one helper listed the types of both signatures.
  It only accepts more calls, so it can be added later.
- Comparing only the parts of the effect that change the result of every query would keep a choice between a helper that filters and one that does not in a variable, such as `const helper = all ? same : published`.
  But a filter can also remove the record of a required relation.
