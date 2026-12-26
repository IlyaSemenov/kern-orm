# Records nested in the results of `map` of a helper

The callback of `map` of a [helper](../contributing/architecture/queries/helpers.md) can put the record that it receives inside its result, such as in an object or an array:

```ts
import { declareTable, defineHelper, from, type ResultOf } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})

const withForm = defineHelper(form, query =>
  query.select("name").map(row => ({ form: row, extra: 1 })),
)

const forms = from(form).select("id").use(withForm)
// ResultOf<typeof forms>: { form: { name: string }; extra: number }
```

- The type of the nested record lacks the fields that only the query selects before the helper, such as `id`, which the record has.
  Adding them as required fields breaks a value written in code, such as `const row: ResultOf<typeof forms> = { form: { name: "A" }, extra: 1 }`.
  Decide whether it gets them, as a record that the callback spreads does: it also needs the keys of the fields that an earlier `map` gives, which the state does not keep after a result that replaces the record.

- Types leave the marker of the input fields in some records, which a record written in code then does not fit:
  - in a type other than an object literal, an array, or a tuple, such as a `Map`, a class, or an interface, and deeper than a few levels;
  - in a field of a helper that holds a query made of the one it receives, such as `query.select(() => ({ same: query.select("name") }))`.

  A helper that takes such a record out of the rows of a nested query also has it for its own record where both have the same keys, so types keep fields of the query that the record does not have.

- In a function that applies a helper and is generic over the type of a value that its `map` gives, the field of the result does not fit the type parameter:

  ```ts
  function withValue<T>(value: T) {
    const forms = from(form).use(defineHelper(form, query => query.map(row => ({ ...row, value }))))
    return (row: ResultOf<typeof forms>): T => row.value // TS2322
  }
  ```
