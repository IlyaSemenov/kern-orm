# Conversions of `NULL` by a type

An application may have another value than the database for a missing one, such as an empty string of a form that a column stores as `NULL`, `undefined` for `NULL` where `null` is a JSON `null` value, or `null` for an empty string of a column that is not nullable.
`transformWithNull` of a type takes four optional functions, one for each case: `decode` of a value other than `NULL`, `decodeNull` of `NULL`, `encode` of a value other than `null`, whose `null` passes `NULL`, and `encodeNull` of `null`:

```ts
const form = declareTable("form", {
  id: t.uuid.primaryKey().hasDefault(),
  description: t.text.nullable().transformWithNull({
    decodeNull: () => "",
    encode: (value: string) => (value === "" ? null : value),
  }),
  deadline: t.date.nullable().transformWithNull({
    encode: (value: string) => (value === "" ? null : value),
  }),
  slug: t.varchar.transformWithNull({
    decode: value => (value === "" ? null : value),
    encodeNull: () => "",
  }),
})

await db.form.where({ description: "" }) // IS NULL
await db.form.where({ slug: null }) // = ''
```

It is the last change of the values of a type, and `transform` stays as it is: it converts the values other than `NULL` and can be chained.
The types of the ORM keep the nullability of such a type apart from its values, as [nullability read from the accepted values](nullability-of-accepted-values.md) describes, so that a comparison of `slug` is `boolean`, although its values include `null`, and one of `description` is `boolean | null`, although its values are strings.

Across the 108 [type benchmarks](../../../benchmarks/types/) also measured before the conversions, the total fell from 62,473 to 61,384 instantiations (1.7%).
A `pluck` of an aggregate after `groupBy` rose from 392 to 427 (8.9%), and an update that increments a column from 169 to 223 (32.0%).

The alternatives:

- Rules of constants, such as `mapValue(type, { stored: null, read: "", write: "" })`, would tell types exactly which value is stored as `NULL`, and check at runtime that no two rules map one value.
  But they convert only the values that they list, not a string of spaces or a value of a pattern, their types need to tell a rule of literals from a rule of values chosen at runtime, and `write: ""` reads as the value that the database receives rather than the value that the application passes.
  A prototype of them measured 61,448 instantiations for the same 108 benchmarks.
- One function of each way that also takes `null`, such as `transformWithNull({ decode: value => value ?? "", encode })`, has two names instead of four.
  But `decode` of a column that is not nullable would take `null` too, for the `NULL` of an aggregate without values or of a missing row, and types would not tell the value of `NULL` from the other values that `decode` returns, so `coalesce(hint, "")` of `value ?? undefined` would keep `undefined`.
- A method of each function, such as `.decodeNull(() => "").encode(...)`, would show each in completions.
  But `decode`, `encode`, and `decodeNull` are members of the contract of a type, so the methods would need four other names, a chain would need a contract of each order of two calls, such as whether a later `decode` converts the value of `decodeNull`, and types would carry a state of a type partly converted.
- Options of `transform` would keep one method of conversions.
  But `transform` would be chainable or last by its options, its `decode` would become optional, and its types would cost more for every type that it derives.
- A function, `mapValue(type, ...)`, rather than a method, is how a prototype added it, while the other changes of the values of a type, `of`, `transform`, and `nullable`, are methods.
- `transformNull` or `mapNull` as the name: `transformNull` reads as a conversion of `NULL` alone, while its `decode` and `encode` convert every value, and `mapNull` is a word of its own beside `transform`.
- A shorthand such as `nullableAs(() => "")` saves typing for a read-only conversion.
  The name leaves the write behavior unclear, while `nullable().transformWithNull({ decodeNull: () => "" })` names the operation and also takes an encoder when needed.
- An option of `nullable`, such as `nullable({ decodeNull: () => undefined })`, would keep one method that makes a type nullable.
  But it would be an overload, which TypeScript reads by its last signature alone in `ReturnType<typeof t.text.nullable>` and in the inferred result of `options.map(t.text.nullable)`.
- Passing a value such as `decodeNull: []` would be shorter.
  A callback can create a fresh array for every row.
- An attribute of a column rather than of its type would leave the types of expressions as they are.
  But the columns of a record of SQL text and a field of an expression have only a type, so a record would read `NULL` differently by how a query selects the column.

Orchid ORM has `parseNull` of a column, which changes what a result returns, but on node-postgres also for a JSON `null` value of `jsonb`, which the driver parses to `null` before it ([comparison](../../comparison/schemas.md#null-read-as-another-value)).
