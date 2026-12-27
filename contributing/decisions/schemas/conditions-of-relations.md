# Conditions of relations

`where` of `one`, `many`, and `through` takes an object of constants of the columns of its table:

```ts
form: {
  // `message` has the unique key ["formId", "kind"].
  thanks: one(message, { from: "id", to: "formId", where: { kind: "thanks" } }),
  activeFields: many(field, { from: "id", to: "formId", where: { archivedAt: null } }),
},
```

## Constants rather than a callback

A callback, such as `where: field => field.position.gt(0)`, would take any condition of the columns.
But neither types nor the runtime can tell which columns such a condition fixes to one value, so the columns `to` of a relation `one` would have to include a whole key of its target, and `thanks` above could not be declared.
The object tells it by its keys and values, and a condition can be compared with another one, such as of a partial unique index.

A callback can be accepted later beside the object, for `many` and for `one` whose columns `to` include a key alone.

## SQL `=` rather than `eq` of the type

An object condition of a query calls `eq` of the type of the column, which a custom type can replace, such as with a comparison that ignores case.
Such an `eq` can match several values, so a constant would not fix the column to one, and the key of a relation `one` would not hold.
The constants are compared as the keys of the relation are, so a type without SQL `=` takes only `null`.

## `IS NOT DISTINCT FROM NULL` rather than `IS NULL`

`IS NULL` also holds for a composite value whose fields are all `NULL`, such as `(,)`, which a query reads as a value rather than as `null`, so `where: { size: null }` would relate records that have a size.
For values of other types, PostgreSQL parses both into the same test, so an index, also a partial one with `IS NULL`, serves them alike.

## `NULL` completes no key

A unique index allows several records with `NULL` in a column, so `where: { revokedAt: null }` does not make a relation `one` of `["formId", "revokedAt"]`, although `NULLS NOT DISTINCT` of an index would allow it.
The keys of a table do not tell how its index treats `NULL`.

## No required relation with a condition

A foreign key guarantees a record, but not that it matches the condition, so `required: true` with `where` would most often promise more than the database does.
Rejecting it leaves out the applications that ensure the record by other means, such as a trigger; their queries call `required`.
Accepting it later breaks no declaration.
