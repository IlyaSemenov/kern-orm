# Releasing 1.0

## Last version before 1.0

Once all planned breaking changes are in place, run the last 0.x versions in applications that use the packages and in the extension packages, also emitting the declarations of their helpers, and fix what breaks.

Run also a scenario that joins what applications combine, as a consumer of the packed packages, with TypeScript 6 and 7:

- tables that a package exports, in two schemas with different relations over one database;
- two helpers that this package exports, `visible`, which filters the records, and `card`, which selects nested records with `map`, applied together in a query and in a relation, and around an update, as in `db.parent.use(visible).update(values).use(card)`;
- the same helpers after the application adds tables and relations to the schema.

Measure the type-check cost of a chain of several such helpers.

## Release

Apply the [compatibility rules of 1.x](compatibility-rules-of-1-0.md) to the documents that they list, and add the changeset of the three packages.
After the release, add the [test of the published `kern-orm` 1.0.0](compatibility-rules-of-1-0.md#test-of-emitted-declarations) with the current `kern-db`.
