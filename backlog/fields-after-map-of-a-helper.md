# Fields selected by a helper that calls `map`

The types of the fields that a [helper](../contributing/architecture/queries/helpers.md) selects before `map` are lost where the helper is applied, so `after` and `before` do not know them:

```ts
const byTitle = defineHelper(form, query =>
  query
    .select(form => ({
      title: form.name.lower(),
    }))
    .orderBy("title", "id")
    .map(form => ({ ...form, isLong: form.title.length > 20 })),
)

db.form.use(byTitle).after({ title: "survey", id: formId }) // a type error, although the query runs
```

- If the query had selected `title` with another type before the helper, the types check the value against that type, so they accept a wrong value and reject the right one.
- `MappedFields` in `query/selection.ts` replaces the types of the fields with the keys that `map` gives, and `ReadEffect` in `query/helper.ts` drops them for a mapped result.
- Calling `map` outside the helper works.
- Check only the values of the sort keys: `after` takes a record with other fields, such as one whose `title` has another type than the field that the helper selects, when the query sorts by `id` alone.
