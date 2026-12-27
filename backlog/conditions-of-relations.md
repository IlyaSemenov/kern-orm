# Conditions of relations

A condition declared once on a relation, which every query through the relation applies without its own `where`:

```ts
export const schema = defineSchema({ form, field, rule, file, fileLink }).$relations({
  form: {
    // `rule` has the unique key ["formId", "kind"].
    closingRule: one(rule, { from: "id", to: "formId", where: { kind: "closing" } }),
    activeFields: many(field, { from: "id", to: "formId", where: { archivedAt: null } }),
    // `fileLink` relates files to records of several tables.
    files: many(file, {
      from: "id",
      through: { table: fileLink, from: "objectId", to: "fileId", where: { objectType: "form" } },
      to: "id",
    }),
  },
})
```

Without it, each query repeats the condition, and one that forgets it reads the records of another kind, such as the files of a record of another table with the same ID, or fails on several records of a relation `one`.

Since `one` and `many` reject unknown keys, a minor version can add `where` without changing what existing declarations do.
Conditions of relations are planned for 1.0 to settle the form of the declaration together with the check of the key.

## Preliminary decisions

- `where` is an object of columns of the target, or of the table of `through` inside it, each with a constant or `null`, as `where` of a query takes them.
  It takes no queries, relations, or `undefined`.
- The columns `to` of a relation `one`, together with the columns that `where` compares with a constant other than `null`, must include a key of the target, in types and at runtime.
  `null` does not complete a key, since a unique index allows several records with `NULL`; a [partial unique key](partial-unique-keys.md) covers it.
- The condition is part of the correlation with the parent, the filter `relation` of a query, rather than of its other filters, so that selections, `exists`, objects of `where`, sort keys, and aggregates apply it, and nothing removes it, including `includeDeleted`.
- A query of a relation `one` with a condition gives `null` without the record.
  `required: true` together with `where` is rejected at first, since a foreign key does not guarantee the condition; allowing it later breaks nothing.

In a prototype of types, `one` inferred `where` and rejected a wrong value, an unknown column, and columns without a key, with TypeScript 6 and 7.
The type of the declaration did not change, so emitted declarations of schemas do not depend on conditions.

## Stages

### Constants of the target

`where` of `one` and `many`, with the check of the key, the tests of every use of a relation, and the documentation.
Measure the added type parameter of `one` with `bench:types`.

### Constants of the join table

`where` of `through`.

## Open questions

- A condition on the source table, such as for the form of a file link only when its `objectType` is `"form"`.
  `where` names the columns of the related table, as in a query of the relation, so this condition needs a name of its own.
- Any condition by a callback, such as `where: field => field.position.gt(0)`: for `many`, and for `one` whose columns `to` include a key without it.
  The object form does not exclude it.
- A value of the current context, such as the tenant of the request, belongs to [default scopes](default-scopes.md).

## Other projects

- Drizzle ORM: `where` of a relation ([docs](https://orm.drizzle.team/docs/relations)).
- Orchid ORM: `on` of a relation ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/relations.md#on-relation-with-a-condition)).
