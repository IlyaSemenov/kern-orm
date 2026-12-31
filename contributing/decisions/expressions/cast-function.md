# `cast` as a function

To compare a number of a JSON property, or to add an `integer` column to a `bigint` one, a query converts a value to another PostgreSQL type:

```ts
// Chosen
cast(field.config.getText("limit"), t.integer).gt(3)

// A method of every expression
field.config.getText("limit").cast(t.integer).gt(3)

// An operator of JSON for each type
field.config.getNumber("limit").gt(3)

// A fragment
sql(t.integer)`${field.config.getText("limit")}::integer`.gt(3)
```

- A function takes any expression and a query of one value, which has no operators, as `coalesce` and `caseWhen` do.
  An application that does not call it neither bundles it nor pays for it in type checking.
- A method reads in the order of the chain, and autocompletion shows it.
  But every expression would have it, and an operator of a custom type named `cast` would replace it.
  The method beside the function would give two ways to write the same cast, and a minor version can still add it, while only a major one can remove it.
- An operator such as `getNumber` is shorter for JSON, but must choose between `integer`, `numeric`, and `double precision`, and serves no other expression.
- A fragment repeats the type, and nothing checks that the two are the same.

## Nullability of the result

A cast of a value other than `NULL` can be `NULL`: PostgreSQL 18 and newer cast a JSON `null` value of `jsonb` to a number or a Boolean value as `NULL`.
The type of an operand does not always tell that it is JSON: `transform` hides `jsonNull`, `defineType` drops the JSON operators, and a fragment without a type tells nothing.
So `null` is left out only for an operand of an ordered type, one with `lt`, that has neither the JSON operators nor `jsonNull` among its values: an application can give the operators of ordered types to a JSON type.

Leaving it out for every operand that is not known to be JSON would promise a value in these cases, and a later version could not add `null` without breaking code.
Leaving it out for more types, such as `boolean`, stays possible.
