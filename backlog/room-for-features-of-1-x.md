# Room for features of 1.x

Before 1.0, check by prototypes that the larger planned features fit the API of 1.0 as additions, as [computed columns](computed-columns.md) and [conditions of relations](conditions-of-relations.md) were checked.
A prototype covers the types, including declarations emitted without the feature, and the nodes, not the whole feature.
Record its result in the item of the feature; if it needs a breaking change, make that change before 1.0.
The features themselves can come in 1.x.

- [Default scopes](default-scopes.md): a last type parameter of `Table` whose default is no scopes tells that a relation to the table may give no record, even a required one, and `includeDeleted` removes only the condition of soft delete.
- [Partial unique keys](partial-unique-keys.md): a member of the table beside `keys.unique`, which code reads as keys that hold for every record, and an entry of the option `unique` that is an object rather than a list of columns.
- [Relations through several tables](relations-through-several-tables.md): what `$through` gives for several tables, since it holds the columns of one table directly, and whether `through` names tables or relations.
- [Selecting records that have nested records](records-that-have-nested-records.md): a name other than `required`, which rejects the query.
- [Rows of SQL fragments as sources](rows-of-sql-fragments-as-sources.md): `from` and `join` take a new kind of source, while they keep rejecting declared rows without SQL.

Remove a feature from this list once its item records that it is an addition.
