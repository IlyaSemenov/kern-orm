# `assumeNotNull` of expressions

A filter does not change the types of columns, and the function `assumeNotNull` of an expression tells TypeScript that its value is never `NULL` where the application knows it:

```ts
db.field.where(field => not(field.hint.isNull())).pluck(field => assumeNotNull(field.hint)) // chosen
db.field.where(field => not(field.hint.isNull())).pluck("hint") // a type narrowed by the filter
db.field.where(field => not(field.hint.isNull())).pluck(field => field.hint.assumeNotNull()) // a method
```

- A type narrowed by the filter would need no assertion, which the application can get wrong.
  It could narrow only by the conditions that it knows, such as `not` of `isNull` of a column, and keep the type of the column after any other.
  But the types of `isNull` and `not` would carry the column, and the state of a query its narrowed columns, which each selection would read.
  Filters that all leave out `NULL`, such as `not(field.hint.isNull())` and `field.hint.ne("")`, would give different types.
  Where the filter is a fragment of `sql` or the application guarantees the value otherwise, the assertion would remain.
- A method would be found by autocompletion and match that of a fragment without a type.
  But every expression would carry its type, and an operator of a custom type could replace it, as it can replace `isNull`.

Kysely does not narrow by a filter either, and asserts by a method of an expression ([comparison](../../comparison/expressions.md#nullability-of-expressions)).
