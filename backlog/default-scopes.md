# Default scopes

Let a table leave records out of its queries and the relations to it by default, such as archived ones, unless a query includes them, as [soft delete](../docs/orm/soft-delete.md) does for deleted records.
Defer this work until an application needs a default scope of its own.

```ts
await db.form.select("id", "name")
// without the archived forms
```

Until then:

- A helper of `defineHelper` applies a condition by name, but each query, nested query, and relation must call it, and one that forgets it shows the records silently.
- An updatable view with the condition, [declared with `declareTable`](../docs/orm/views.md), applies it to the records that every query reads, updates, or deletes, and with `WITH CHECK OPTION` also to those that it writes.
  But it is another table of the schema beside the one it reads, with relations of its own, and must be replaced to show a new column.

`scopes` of Orchid ORM 1.78.47 ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/scopes.md)) has both scopes that a query applies by name and one named `default`, which applies to every query until the query removes it.

- Decide whether a table or a schema declares the scopes, whether they may use relations or values of the current context, and how a query leaves one out.
- The `scope` filter of a query holds one condition, so scopes removed apart from each other need another representation.
- Measure how much the callbacks of conditions in the options of `declareTable` slow down the type check of table declarations.
