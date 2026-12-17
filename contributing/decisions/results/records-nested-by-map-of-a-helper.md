# Records nested by `map` of a helper

Where a helper is applied to a query, other than the one in the callback of another helper, types remove the marker of the input fields from the records that its `map` nests in its result, within a few levels of object literals, arrays, and tuples:

```ts
const withForm = defineHelper(db.form, form =>
  form.select("name").map(row => ({ form: row, length: row.name.length })),
)

const forms = await db.form.select("id").use(withForm)
// { form: { name: string }; length: number }[]
```

So a record written in code, such as of a test, fits `ResultOf` of the query, and a record of a nested query does not pass for that of a helper that takes it out of its rows.

It adds 14% to the instantiations of the first use of a helper whose `map` nests the record ([benchmark](../../../benchmarks/types/queries.bench.ts)), or 30% with code that reads the records, and 19 instantiations to each further use.
One whose `map` keeps the fields of the query costs the same within 0.2% until code reads the records, as types check each field then: 4% more on its first use, or 12% where its records have an object and the records of a relation of four fields, and 26 instantiations on each further use.

In a function that applies a helper and is generic over the type of a value that its `map` gives, types do not tell whether the value holds a record, so a field of this type in the result does not fit the type parameter.

- The marker left in the nested records costs nothing.

- The marker removed in the effect of the helper, rather than where it is applied, would cost the types of each use nothing.
  But a helper that applies it and takes the record out of its result would lose the fields of the query in types, such as that of `id` here, which the record keeps where the callback does not give it:

  ```ts
  const withId = defineHelper(db.form, form =>
    form.use(withForm).map(row => ({ ...row.form, ...(flag ? { id: 1 } : {}) })),
  )

  db.form.select("id").use(withId)
  // `id?: string | number` rather than `id?: number`, which the record does not fit
  ```

- The marker removed at any depth and in types of any kind, such as classes, would leave it nowhere.
  But a mapped type over a class does not give its instances, and for some recursive types, such as of JSON values beside a `Map`, TypeScript reports TS2589.
