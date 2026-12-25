# Optional fields of an earlier `map` of a helper

In a [helper](../contributing/architecture/queries/helpers.md), a later `map` can read `slug` as a string even when an earlier `map` leaves the numeric `slug` of the query in the record:

```ts
const withSlug = defineHelper(form, query =>
  query
    .map(row => ({ ...row, ...(flag ? { slug: "a" } : {}) }))
    .map(row => row.slug?.toUpperCase()),
)

from(form)
  .select(columns => ({
    slug: columns.id,
  }))
  .use(withSlug)
```

The helper does not know the fields of the query it is applied to, so its callback could only get such a field as `unknown`.

That would also reject correct helpers, whose queries have no such field, which 1.x allows only in a [major version](compatibility-rules-of-1-0.md#rules).
So decide before 1.0 whether to change the type or to keep it and document the limit.
