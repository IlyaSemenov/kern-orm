# Composite types marked by an option

PostgreSQL compares composite values by the operators of `record`, such as `record = record`, so in `size = $1` it types the parameter as `record` rather than as the type of the column, and rejects its text with the error `0A000`, "input of anonymous composite types is not implemented".
So do `<>`, `<`, `BETWEEN`, `IS NOT DISTINCT FROM`, `IN` of one value, and a comparison of rows.
`IN` of several values, `coalesce`, `greatest`, an array of composite values, and a value written to a column type the parameter by the other operands or the column.

A type tells that it is composite by an option of `defineType`, and a query then casts a parameter that it compares with an expression of the type:

```ts
const size = defineType({ sqlType: "size", composite: true }).withOperators(orderingOperators)

// WHERE "item"."size" = $1::size
await db.item.where({ size: "(1,2)" })
```

An index of the column serves the comparison with the cast parameter.

- Casting the parameters of every type of `defineType` would need no option, since a name such as `citext` does not tell whether the type is composite, but it would break comparisons that work without a cast:
  - a comparison with a value that the `CHECK` constraint of a domain rejects would fail with `23514` instead of finding no record;
  - a comparison with a column whose type is in a schema outside `search_path` would fail with `42704`, since the cast names the type.
- Taking the type from the column, `size = CASE WHEN FALSE THEN size ELSE $1 END`, would need neither the name of the type nor an option, and an index serves it too.
  But every comparison of a type of `defineType`, such as `citext`, would have this text, since the query cannot tell which types need it, and an operand other than a column would be repeated.
- Passing the value as `param(size, "(1,2)")` works without the option, but each comparison has to remember it, and a record cannot be passed to `after` as it is.
- An option of the cast rather than of the type, such as `castParameters: true`, would name what the query does, but users would have to know when PostgreSQL needs it, and a query could not use the option for other rules of composite values, such as their tests of `NULL`.

A type without the option keeps the error of PostgreSQL, since nothing tells it from a type that needs no cast.
The option names the type in the cast, so it needs `search_path` or a schema in `sqlType`.
