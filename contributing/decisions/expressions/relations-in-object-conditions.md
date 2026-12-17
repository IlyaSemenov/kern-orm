# Relations in object conditions

An object condition takes an object condition on the related table under the name of a relation `one` or `many`, which is `EXISTS` of the related records that match it:

```ts
db.field.where({ label: "Email", form: { published: true } })
// The same as:
db.field.where({ label: "Email" }).where(field => field.form.where({ published: true }).exists())
```

- An operator for each question about the records of a relation `many`, such as `fields: { some: { label: "Email" } }`, beside `every` and `none`, as in Prisma ORM ([comparison](../../comparison/expressions.md#filters-by-related-records)), tells at the call that one matching record is enough.
  It is longer for that common question, and `none` is `not({ fields: { label: "Email" } })`.
- `true` and `false` for any related record and none, such as `where({ fields: false })`, as in Drizzle ORM, are shorter than `form.fields.exists()` in a callback, but need a rule of their own, whereas an empty object follows from that of any other.
- `null` for the absence of a related record, such as `where({ form: null })`, is shorter than `not(field.form.exists())` in a callback, but reads as `formId: null`, which does not find a record whose `formId` refers to a missing form.
- A value of any condition that `where` of the relation takes, such as `fields: or({ label: "Email" }, { label: "Phone" })`, would not need a callback for conditions other than equality, but TypeScript does not type it:
  `where` infers its query from `this`, and TypeScript types an `or` inside the object before it knows the columns of the relation, so it rejects the objects of `or`.
  A callback, such as `fields: field => field.label.in(labels)`, would be typed.
- Relations in `whereDefined` would leave a question of what `{ form: { published: undefined } }` means: no condition, or any related record.

Type-checking costs of relation filters ([benchmark](../../../benchmarks/types/queries.bench.ts)):

- A filter of an object of columns costs the same, and a filter of an object of a relation takes about 44% fewer instantiations than the same filter by `exists` in a callback.
- A filter of a callback takes about 40 more instantiations, 7% to 16% of a query, since TypeScript checks what the callback returns against the object of the relations too.
  A type of the relations that is mapped from the schema context, rather than from the relations and the table key that it holds, takes about 100 more for a filter of an object too.

Postponed until a concrete scenario needs it: an object literal of columns in `where` of a function generic over the schema context of its query, such as of `query: SelectQuery<InitialQueryState<typeof form, C>>`, which TypeScript rejects since the relations of `C` are not known, while it accepts a value typed as `WhereValues<typeof form>`.
The type `WhereValues<T> & ({ [K in keyof RelationValues<C>]?: never } | RelationValues<C>)` of the object would accept the literal, but adds 28 instantiations to a filter of an object of columns, 9% to 23% of a query.
