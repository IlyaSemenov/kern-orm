# Adapter of GraphQL

A separate project: resolving a GraphQL query of nested fields by one query of kern-orm, as `orchid-graphql` does for Orchid ORM.

- The application passes the root query, and a registry of the fields, relations, filters, and sort orders that each GraphQL type allows; the adapter builds `select`, `where`, `orderBy`, `limit`, `offset`, and `transform` from the requested fields.
  Its results need no types.
- `relationNamesOf` lists the relations of the table of a query, to tell them from columns, and `RelationNameOf` rejects a misspelled name in types.
- Two fields of one relation with other arguments are two fields of `select` under their aliases.
  In a trial through the public API, such a query with nested filters, limits, and pages gave the right rows.
- Fields computed asynchronously, also those that load their data in one batch for the request, run in the adapter after the query, since `map` and `transform` are synchronous.
- The function that builds the query must not be `async`, since returning a query from it runs the query.

It may show the need for:

- [cursors of expressions](expressions-as-sort-keys-of-after-and-before.md), such as for sorting by a computed field;
- a function that gives the targets and kinds of relations beside their names, if a registry written by hand proves too much work.
  `node` and `context` of a query stay internal.
