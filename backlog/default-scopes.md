# Default scopes

Let a table apply a condition to its queries and the relations to it by default, as [soft delete](../docs/orm/soft-delete.md) does for deleted records, unless a query leaves it out.

- A condition of the current context: a table that all tenants share, such as the sessions of a sign-in service, whose queries must see only the rows of the current tenant.
  An application of Orchid ORM relies on such a scope, so `db.session.where({ revokedAt: null }).update({ revokedAt })` revokes the sessions of one tenant there, while the same query of kern-orm would revoke those of all tenants.
- A fixed condition, such as that a record is not archived:

  ```ts
  await db.form.select("id", "name")
  // without the archived forms
  ```

Until then:

- A helper of `defineHelper` applies a condition by name, but each query, nested query, and relation must call it, and one that forgets it reads or changes the other records silently.
- An updatable view with the condition, [declared with `declareTable`](../docs/orm/views.md), applies it to the records that every query reads, updates, or deletes, and with `WITH CHECK OPTION` also to those that it writes.
  But it is another table of the schema beside the one it reads, with relations of its own, and must be replaced to show a new column.
- Row-level security of PostgreSQL also covers SQL text, but needs the [role and settings](options-of-transactions.md#role-and-settings) of a transaction.

`scopes` of Orchid ORM 1.78.47 ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/scopes.md)) has both scopes that a query applies by name and one named `default`, which applies to every query until the query removes it.

## Preliminary decisions

- The scopes of a table are independent: `includeDeleted` removes only the condition of soft delete, never that of the tenant.
  The `scope` filter of a query holds one condition, so scopes removed apart from each other need another representation.
- A value of the current context comes from a function called for each statement, as `schemaName` of `bindSchema` is, so that one query built once serves every tenant.
  When the function throws, such as outside a request, the query rejects before it sends SQL.
- A scope applies to every occurrence of the table: queries of `from(table)`, nested queries, relations, tables of `through`, `exists`, aggregates, joins, updates, deletes, and the existing record of a conflict.
  A left join keeps the rows without a match in the scope, as with soft delete.
- A relation to a table with a scope may give no record, so it gives `null` even when it is required.
- Scopes can come in a minor version of 1.x.
  In a prototype, a table has them in an optional member `scopes`, typed by a last type parameter of `Table` whose default `unknown` means no scopes, so that a table with scopes still fits a type written without the parameter, such as `AnyTable`.
  `GuaranteesRow` read it to make a required relation give `null`, and the filters of a query held the condition of each scope by its name beside `scope`, which `includeDeleted` removes.
  - A type written out by hand for one table, such as `Table<"session", Columns, Keys, false, undefined, undefined>`, takes the table and hides its scopes, so a required relation to it would not give `null` in types.
- A scope does not apply to SQL text, which the documentation must state, since a scope of tenants looks like a guarantee of isolation.

## Open questions

- Whether a table or a schema declares the scopes, whether they may use relations, and how a query leaves one out, such as a job for all tenants.
- What an insert does with a scope of a constant or a value of the context: whether it fills the column, and whether it rejects another value, also in an update that would move a record out of the scope.
- What a conflict with a record outside the scope does; an existing deleted record rejects with `NotFoundError`.
- How much the callbacks of conditions in the options of `declareTable` slow down the type check of table declarations: with them and [partial unique keys](partial-unique-keys.md) in the prototype, a table with keys took 8% more instantiations.
