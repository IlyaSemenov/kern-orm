# Changes of JSON properties

An application changes one property of a `jsonb` column whose shape `of` declares, without reading the value first or overwriting a concurrent change of another property:

```ts
type FieldConfig =
  | { kind: "text"; placeholder?: string }
  | { kind: "choice"; choices: string[]; settings: { limit: number } }

await db.field.find(id).update(field => ({
  config: field.config.set(["settings", "limit"], 5).remove("placeholder"),
}))
```

`set` is `jsonb_set`, and `remove` is `#-`.
Both keep the type of the column, so the types must reject a change after which the value may no longer fit the shape.

## What the types take

- The value must fit the property in every member of the shape that has it, so `set("kind", "choice")` is an error: it would leave a text field of the kind `choice` without choices.
- The last key must be one that every member of its object has.
  PostgreSQL adds a missing last key, so `set("choices", [])` would add choices to a text field.
  A key before the last one may be missing in some members, since PostgreSQL then changes nothing.
- `remove` takes what the shape lets be missing: an optional key, a key of a record, or an index of an array.
- A key of a wider type, such as `string`, serves only records, since it may be a declared property of an object at runtime.

Taking any key of a member, as `get` does, would be shorter to learn and would serve a query that filters by `kind` first, which types cannot see.
But a wrong change is stored, while a wrong key of `get` gives `NULL`.
Such a query writes `jsonb_set` in `sql`, or the whole value.
Accepting more keys later is compatible, while rejecting them is not.

## A missing parent

Without `settings`, `set(["settings", "limit"], 5)` changes nothing, as in PostgreSQL.
Creating the parent would store `{ limit: 5 }` in a text field, or an object without its other required keys.
An error would need a SQL function of the application, since `jsonb_set` has no such mode.

## Alternatives

- A SQL expression as the value, such as `set("limit", field.position)`, needs `to_jsonb`, whose result follows the SQL type rather than the type of the ORM: a `numeric` column, which queries read as a string, would become a number.
  An expression that is `NULL` would also make the whole result `NULL`.
- `merge` of an object by `||` changes several keys at once, but only at the top level, and replaces a nested object as a whole.
  Several calls of `set` change several keys.
- Standalone functions, such as `jsonSet(field.config, path, value)`, would serve no other type, while the operators that read JSON are methods.
