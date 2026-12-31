# JSON `null` of a property as `NULL`

`get(key)` of a JSON expression reads a property as JSON, and a property may hold a JSON `null` value, which PostgreSQL tells from `NULL`, while a query reads both as `null`:

```ts
type Config = { placeholder?: string | null }

coalesce(field.config.get("placeholder"), "Your answer")
```

`get` turns a JSON `null` value into `NULL` by `nullif("config" -> 'placeholder', 'null')`, as `->>` of PostgreSQL does for `getText`.
So `isNull()` holds exactly where the result is `null`, `coalesce` gives its fallback, and `isJsonNull()` tells the two apart where it matters.

The alternatives:

- `->` alone is the shortest SQL, and an index of `(config -> 'placeholder')` serves comparisons of the result.
  But `coalesce` above returns `null` for a JSON `null` value while its type is `string`, and `caseWhen`, `assumeNotNull`, a column that takes the value, and a cursor of a sort by it have the same defect.
- `->` with value conversions in the types, as those of `transformWithNull`, which record that a value other than `NULL` may be `null`, corrects `coalesce` and `assumeNotNull` of the first operand.
  But each function of several operands, each assignment, and each union of queries would have to combine the conversions of its operands, and the fallback of the user still would not apply.
- `jsonNull` for a JSON `null` value, as `jsonbWithJsonNull` reads it, is exact in types and at runtime.
  But every nullable property, such as `parent: { … } | null`, would give a symbol, which JSON leaves out of a response.

An index of `->` serves only `contains` and the tests of keys, which read the property without the `nullif`, and an index of `->>` serves `getText`.
