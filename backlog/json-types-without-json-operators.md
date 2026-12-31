# JSON types without the JSON operators

`cast` gives a result without `null` in types although PostgreSQL gives `NULL`, when types cannot tell that its operand is JSON:

```ts
const payload = defineType(dbTypes.jsonbWithJsonNull)
  .of<number | JsonNull>()
  .withOperators(orderingOperators)
  .transform({ decode: value => (value === jsonNull ? 0 : value) })

cast(job.payload, t.integer) // number in types, NULL for a JSON null value
```

The type has the operators of an ordered type and no JSON operators, and `transform` hides `jsonNull`, so nothing in the TypeScript type of the column tells what it stores.

Find out whether a type can carry that its values are stored as JSON, such as in the `storedJson` of the signatures of its operators, without a cost for the types of other columns.
