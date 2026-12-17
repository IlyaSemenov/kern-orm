# Columns of packed rows cast to `text`

Packing casts a column of a table to `text` by `castToText` of its type, a function that gives the SQL of the PostgreSQL text of a value, unless the projection has a read expression, and formats any other scalar with `format`.

For the form of each field:

```ts
const fields = await db.field.select("id").select(field => ({
  form: field.form.select("name", "published"),
}))
```

The type of the name casts it with the cast of PostgreSQL, and the type of the Boolean calls its output function, since the cast of a Boolean gives `true` instead of the `t` that `decode` reads:

```sql
json_build_array("form"."name"::text, textin(boolout("form"."published")))
```

- For rows of 3 to 30 fields, of which up to a sixth are Booleans, PostgreSQL takes 16 to 26% less time than with `format` of every value, the SQL of rows read from a derived source is 44 to 65% shorter, and the query of the rows of one parent takes 8 to 24% less time ([benchmark](../../../benchmarks/suites/packed-scalars.ts)).
- A Boolean member that tells whether `value::text` gives the output of the type would be a smaller contract than a function, but it would leave Booleans, `char`, and `inet` to `format`: in the rows of 10 and 30 fields, PostgreSQL would take 2 to 10% more time, and the query of the rows of one parent up to 6% more.
- `value::text` of every value would need no member, but the casts of `boolean`, `char`, and `inet` differ from their output, and a type that PostgreSQL does not define may have a cast of its own.
- `enum_out` could replace `format` for an enum column, but PostgreSQL rejects it for a domain over an enum, which `enum` can also name.
- Values without a conversion would reach `decode` in another form: JSON has text of its own for some types, such as of numbers, which lose their precision when parsed, and of timestamps.
- A cast of expressions too, by the type that decodes them, would change the values of an expression of another PostgreSQL type, such as `caseWhen(t.text, [[condition, form.code]])` of a `char(3)` column, whose cast drops the trailing spaces.
- A list of the SQL names of such types in the ORM, rather than a member of the type of `kern-db`, would keep the contract of types smaller, but a domain of the application can have the name of a built-in type, and bundles of an application would hold the names of the types that it does not use.
- An option of `defineType` that sets the member would also serve types that users define, but a cast that differs from the output would change values of nested rows without an error.
