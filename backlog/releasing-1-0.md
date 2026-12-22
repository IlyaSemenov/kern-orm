# Releasing 1.0

## Compatibility policy

Decide the compatibility policy of 1.x:

- Which packages reach 1.0 together, such as `kern-db`, `kern-orm`, and `kern-migrations`, and which stay before 1.0, such as `@kern-orm/orchid-interop`, whose [interoperability](orchid-transaction-interop.md) is still open, `@kern-orm/knex-interop`, which relies on internals of Knex, and each of the extensions `@kern-orm/pagination` and `@kern-orm/reorder`.
  If `@kern-orm/pagination` reaches 1.0, decide how long the cursors that it issued stay readable ([shorter pagination cursors](shorter-pagination-cursors.md)) and which errors invalid input raises ([errors for invalid pagination parameters](pagination-input-errors.md)).
- The ranges between the packages after 1.0, also of a package before 1.0 that depends on one after it, and the combinations of versions that are supported, such as an older extension with a newer compatible ORM ([package compatibility](../contributing/architecture/compatibility.md), [extension packages](../contributing/decisions/packages/extension-packages.md), [releases of a dependent for a new minor version](releases-of-a-dependent-for-a-new-minor-version.md)).
- What two copies of a package in one application may rely on, which [package compatibility](../contributing/architecture/compatibility.md) tells apart for errors, `isDatabase`, SQL fragments, types, and queries.
- What a minor version may change:
  - types that reject code that fails at runtime or that PostgreSQL rejects, such as [helper effects of their calls](helper-effects-of-their-calls.md), [relations of conditions in types](relations-of-conditions-in-types.md), [helpers of a mutation in types](helpers-of-a-mutation-in-types.md), and [aggregates by the type of their argument](aggregates-by-the-type-of-their-argument.md);
  - types that reject code that works, such as a field typed as `unknown` in [optional fields of an earlier `map` of a helper](optional-fields-of-an-earlier-map-of-a-helper.md);
  - the SQL text of statements, which `toSQL` gives and tests of users may compare;
  - the minimum versions of Node.js, Bun, TypeScript, PostgreSQL, and the client libraries ([supported versions](../contributing/conventions/supported-versions.md)).
- What `kern-migrations` keeps for a history that is already written: applying old migrations to an empty database as they applied before, the table of versions of a target, the key of the lock of a target, and runs of different versions of the migrator on one target ([migrations](../contributing/architecture/migrations.md), [applying](../contributing/architecture/migrations/applying.md)).
- How a public API is deprecated before a major version removes it, which [AGENTS.md](../AGENTS.md#design) rules out before 1.0.

## Review of the public contract

Go through each entry point of the packages that reach 1.0 and through their user documentation:

- names that the vocabulary of the documentation no longer uses, exports that no use needs, and types beyond the [contract of exported types](contract-of-exported-types.md);
- observable behavior that applications rely on beyond the signatures, such as the classes and fields of errors, including the [classification](../docs/orm/errors.md#lost-connections) of failures whose outcome is unknown, defaults, and the decoding of the values of PostgreSQL.

## Last version before 1.0

Run the last 0.x versions, which have every breaking change of the bucket, in applications that use the packages and in the extension packages, also emitting the declarations of their helpers, and fix what breaks.

## Release

Release each package that reaches 1.0 with the policy of 1.x, replacing the rules of the time before 1.0 for that package in AGENTS.md, [supported versions](../contributing/conventions/supported-versions.md), [package compatibility](../contributing/architecture/compatibility.md), the [decision of extension packages](../contributing/decisions/packages/extension-packages.md), [changesets](../.changeset/README.md), and the ranges that the user documentation recommends, such as in [packages](../docs/database/packages.md) and [building query builders](../docs/database/query-builders.md#depending-on-kern-db).
