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

const withForm = defineHelper(form, query =>
  query.select("name").map(row => ({ form: row, extra: 1 })),
)

const forms = from(form).select("id").use(withForm)
// ResultOf<typeof forms>:
// {
//   form: { readonly [Symbol.isConcatSpreadable]: HelperFieldKeys<"name">; name: string }
//   extra: number
// }
```

- A record written in code, such as of a test, does not fit `ResultOf<typeof forms>` without the marker.
- The marker also stays in the records of a nested query, such as `forms: from(form).use(withForm)`, so a helper that selects the query and takes a record out of its rows with `map` has its result as an extension of its own record: types then keep fields selected before it that the result does not have.
- The nested record has only the fields that the helper selects in types, while it also has those selected before the helper, such as `id`.
- An optional field that the callback adds to the nested record, such as `{ form: { ...row, ...(flag ? { slug } : {}) } }`, has only the type that the callback gives, while the record keeps a field of the query under its key where the callback does not give it.

Remove the marker where the helper is applied to a query whose records lack it, and keep it in a helper that applies another, whose `map` may take the record out again:

- Rewrite only a type that has the marker within a few levels of object literals and arrays, and leave any other as it is: a mapped type over every result copies classes, and fails with TS2589 for some recursive types, such as of JSON values beside a `Map`.
- The marker stays in what the rewrite leaves as it is, such as in a `Map`, so check that a record of a nested query taken out of one does not extend the record of the helper.
  Comparing keys is not enough: the marker of the record of the helper lists every key that the helper has selected, but that of the nested query may list the same keys.
- Add the type of the field of the query to an optional field and to fields of any string key of the nested record.
- A prototype adds about 150 instantiations to the first use of a helper whose `map` keeps its fields, about 90 to that of one that nests the record, and up to 9 to each further use.

Decide separately whether the nested record also gets the fields selected before the helper, as a record that the callback spreads does: it also needs the keys of the fields that an earlier `map` gives, which the state does not keep after a result that replaces the record.
