# `fixed` for a field of a value from code

`fixed` creates a field of a selection whose value comes from code and never reaches PostgreSQL, and its name tells what the field is: its value is fixed for the result, the same in every record, whatever the rows are.

```ts
import { fixed } from "kern-orm"

const fields = await db.field.select(field => ({
  kind: fixed("field"),
  id: field.id,
  hint: withHints ? field.hint : fixed(null),
}))
```

The name does not tell that the value stays out of the SQL statement, which types and an error tell instead: a fixed field is not an expression, so nothing but a selection takes it.

The alternatives:

- `literal` would name the value as TypeScript does, whose type the field keeps, such as `"field"` rather than `string`.
  But `literal` of `kern-db`, which `kern-orm/db` re-exports, writes a value into SQL text, so one package would have two functions of the name with opposite meanings, where every other function of a name of both packages does the same in each, and an editor would offer both to import.
- `constant` would name the value as SQL does a value that no row changes.
  But the name fits as well the constants that a statement selects, `TRUE`, `FALSE`, and the expression of `param`, so it would not tell the field from them.
- `jsValue` would tell at the call that the value stays a JavaScript value, where `param` makes it an expression.
  But the JavaScript values of the documentation are the values that every query returns and accepts, so the field would have no name of its own in prose, such as in "a fixed field has no projection".
- `fromCode` and `localValue` would tell where the value comes from.
  But the value of `param` comes from code too, and the name would not tell what the field is.
- `value` would be the shortest.
  But a variable of that name, which code that builds a query often has, would shadow it.
- A plain value without a function, such as `kind: "field"`, would need no name.
  But a selection would then take the result of JavaScript written in place of an expression, such as `missingHint: !field.hint`, which is `false` in every record, where types reject it.
