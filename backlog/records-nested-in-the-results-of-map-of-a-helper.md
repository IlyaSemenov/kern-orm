# Records nested in the results of `map` of a helper

The callback of `map` of a [helper](../architecture/queries.md#helpers) can put the record that it receives inside its result, such as in an object or an array.
Types remove the marker of the input fields only from the result itself, so the nested record keeps the marker in its type:

```ts
import { declareTable, defineHelper, from } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})

export const withForm = defineHelper(form, query =>
  query.select("name").map(row => ({ form: row, extra: 1 })),
)

export const forms = from(form).select("id").use(withForm)
// ResultOf<typeof forms>:
// { form: { readonly [helperFields]: FieldKeys<"name">; name: string }; extra: number }
```

- A module that exports such a helper, or a query that it is applied to, does not emit its declarations: TypeScript reports TS4023 for `helperFields` and `FieldKeys`, which the package does not export and a module cannot name.
- The type of the nested record shows the marker, and has only the fields that the helper selects, while the record also has those selected before the helper, such as `id`.

Removing the marker at any depth needs a recursion over every result of `map` in a helper, so measure its cost with `bench:types` before choosing a design, also against a marker that declarations can name, which stays in the types of the records.
Decide whether the nested record also gets the fields selected before the helper, as a record that the callback spreads does.
