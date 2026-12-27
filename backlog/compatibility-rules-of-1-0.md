# Compatibility rules of 1.x

Apply these rules when releasing 1.0 of `kern-db`, `kern-orm`, and `kern-migrations`.
The packages that stay before 1.0 keep the rules of that time, such as `minor` for a breaking change, until they reach 1.0 themselves.

## Versions

- `kern-db`, `kern-orm`, and `kern-migrations` reach 1.0.0 together and keep independent versions afterwards.
- `@kern-orm/pagination`, `@kern-orm/reorder`, `@kern-orm/orchid-interop`, and `@kern-orm/knex-interop` stay before 1.0 and require the packages of 1.x by `^1.0.0`.
  The declarations of `pagination` and `reorder` name only types of the root of `kern-orm`, so the range holds for every 1.x.
- One changeset with `major` of the three packages is enough: in a simulation of `changeset version`, they became 1.0.0, and every range between the packages became `^1.0.0`.

## Rules

- The contract is what the user documentation and the JSDoc of the public entry points describe.
  Anything else, such as `node` of a query, may change in any version, except what the rules below keep.
- Patch for compatible fixes, minor for additions, major for incompatible changes of the contract.
  A minor version may also make a call work that always failed, even with a documented error, such as `recover` in `Promise.all`.
- Deprecate an API before removing it when that is useful; otherwise the release notes of the major version tell how to migrate.
  There are no maintained older majors and no minimum time between majors.
- Types:
  - The contract is the types that the public entry points export for users, and that a correct use of the public API type-checks and emits its declarations with the supported versions of TypeScript.
  - The [internal types](../contributing/architecture/compatibility.md#public-and-internal-types), the exact text of an inferred type, and compiler errors are not a contract.
  - Declarations that a 1.x version emitted for exported values, such as tables, schemas, queries, rows of `cte`, helpers, custom types, and expressions, type-check with every later 1.x and keep their results, although they name internal types.
    So a package that exports them requires the version that it was built with or later, such as `^1.3.0`.
  - Within this guarantee, a minor version may change the internal types:
    - A type that is renamed or moved, also to a public entry point, stays exported under its former name from its former entry point.
    - A new type parameter comes after the others and has a default that keeps the former meaning.
    - A new part of the state of a query or of the effect of a helper is optional, since the declaration of a query or a helper writes these parts out, and its absence keeps the former meaning.
      `ChangeState` gives `unknown` for a part of `SelectQueryState` that such a state lacks, as that of `unionAll`, so add the part beside `SelectQueryState`, as `FoundKey` is, or make `ChangeState` keep its absence.
  - A change that needs declarations to be emitted again is a major change.
  - The guarantee includes the types of `kern-db`, also those of `kern-db/internal`: the declarations of consumers and of `kern-orm` itself name them, and `kern-orm` accepts every later 1.x of `kern-db`.
  - Any version, also a patch, may infer types more precisely and reject calls that always fail at runtime or in PostgreSQL; the release notes tell when this may break code that compiled.
    A change that rejects a correct call of the public API is a major change, also of a combination of methods that the documentation does not show, and so is one that breaks an emitted declaration.
  - A minor version may add an operator to a built-in type other than `boolean`.
    Emitted declarations [name the operators of the type](../contributing/architecture/compatibility.md#public-and-internal-types), such as `JsonbTypeOperators`, so they type-check, and their columns get the operator.
    Not covered are code and declarations that rely on the exact operators of a built-in type, or on another type having all of them, which the release notes tell:
    - They may stop type-checking, such as `Record<keyof TypeOperators<typeof t.jsonb>, string>`, an emitted declaration of `defineType(t.jsonb).withOperators({ ...t.jsonb.operators })` where `typeof t.jsonb` is required, or a choice between two results of `cte` whose columns no longer have the same operators.
    - An emitted declaration of a field that is a column of either type, such as `flag ? form.date : form.name`, may offer the new operator, which the other type lacks at runtime.
  - A minor version may add members to a union used only for inputs to the package if all previously valid calls remain valid.
  - A union of values the package returns or passes to a callback is closed by default.
    Adding a member to a closed union or making it open requires a major version because an exhaustive `switch` or a `Record` keyed by the union may fail to compile.
  - A minor version may add members to an open output union.
    Its JSDoc must say so in 1.0 or, for a new union, in the release that introduces it.
    Existing cases keep their original values.
    Examples of open unions include `StatementEvent.kind`, `StructureObjectKind` (the type of `StructureObject.object`), and `StructureDifference.object` (`StructureObjectKind | "column order"`).
- SQL: any version, also a patch, may change the text of generated statements, not what they do.
  Statements that PostgreSQL 19 accepts keep working on it in every 1.x; a feature that needs a newer version is an explicit choice, such as by the [version that the application states](older-versions-of-postgresql.md).
- Unknown options: a key of an object of options that a version does not know is not a use of the contract, also where the version ignores it, so a minor version may give the key a meaning or reject it.
  This does not cover objects that take other fields by their documentation, such as the record of `after`.
- Checks of a database and of migrations: any version, also a patch, may make `findSchemaMismatches`, `checkStructure`, `verifyMigrations`, and the structure check of `migrate` that adopts a schema report a problem that they missed, so that a test or an adoption that passed fails; the release notes tell about it.
- Checks of results: a new check that rejects results that decoded before, such as of the [types of result columns](types-of-result-columns.md), is an option that is off by default.
- Structures of `describeStructure`, also saved as JSON, compare only with those of the same version of `kern-migrations`.
- The text of `withSortKeyText` is opaque, and a minor version may change its format, such as for [cursors across sessions](portable-pagination-cursors.md).
  `toSortKeyValues` reads the text of an earlier 1.x as that version did or rejects it, since cursors outlive a deployment and must not skip records silently.
- Advisory locks: the lock of a string key, `hashtextextended` with seed `0`, is the same in every 1.x, so that different versions exclude each other during a rolling update.
- Contracts that users implement, such as `Driver`, `Connection`, `StatementExecutor`, `ExternalConnection`, and `ParameterBinder`:
  - A new required member is a major change, and a new optional one is a minor change.
    This is an exception to the guarantees of types above: an implementation that already has a member of its own under that name, and its emitted declaration, may stop type-checking.
  - A new operation is an optional method of its own, and where the method is missing and the other methods do not give all that the caller asked for, it rejects before sending SQL ([decision](../contributing/decisions/drivers/new-operations-of-contracts.md)).
  - Any version, including a patch, may check more of the existing contract in `describeDriverContract`, so that a driver that broke the contract unnoticed fails.
- Objects that only the packages create, such as a `Database` and a `Db`: a minor version may add members to their types, so an object of an application that implements such a type, such as a test double, may stop compiling.
- Minimum versions: a minor version may drop a runtime that its project no longer maintains; raising another documented minimum, such as of TypeScript or a client library, is a major change.
- A new major version of `kern-db`: `kern-orm` moves to it only in a major version of its own, since it re-exports the entry points of `kern-db`, also `kern-db/builder`.
  `kern-migrations` does too, unless its peer range also keeps the former version, such as `^1.0.0 || ^2.0.0`, which is a minor change.
  Both need a changeset of their own for it.
- Two copies of a package in one application: only what [package compatibility](../contributing/architecture/compatibility.md) lists works across them, such as the error classes and `isDatabase`.
- Migrations: every 1.x applies the valid histories of earlier 1.x versions, also to an empty database, and keeps the table of versions and the key of the lock, so that runs of different 1.x versions on one target exclude each other.
  Nothing else is promised for such runs.

## Test of emitted declarations

In the change that releases 1.0, commit the declarations that it emits, and type-check modules that use them with the current version in the package tests:

- for `kern-orm`, of a few tables, schemas, queries, rows of `cte`, helpers, custom types, and expressions, whose modules call methods on the queries, read the rows by `from`, apply the helpers, use the custom types in tables and the expressions in queries, and compare the types of the results;
- for `kern-db`, of types and queries of SQL text.

Once 1.0 is published, and before the next release, add a test of `kern-orm` 1.0.0 from the registry, at that exact version, with the current `kern-db`: its declarations type-check, and it runs.

Add declarations to the set when a version emits a new form of a type or names a new internal type, so that the set also covers what 1.0 did not have.
No matrix of earlier versions is needed.
Such declarations of an earlier 0.x version would fail at each breaking change.

## Documents to change

- [AGENTS.md](../AGENTS.md#design): replace the rule "Before 1.0, change or remove a public API without a compatibility path in code" by the rule of deprecation above, and keep it for the packages before 1.0.
- [.changeset/README.md](../.changeset/README.md): limit "Before 1.0, use `minor` for breaking changes instead of `major`" to the packages before 1.0.
- [Package compatibility](../contributing/architecture/compatibility.md): replace the ranges of one minor line by `^1.0.0`, and add the rules above.
  The types of `kern-db/builder` become a contract there, although `kern-db/internal` exports many of them too.
- [Workspaces](../contributing/conventions/workspaces.md) and [supported versions](../contributing/conventions/supported-versions.md): the range of a dependency on a package of the repository, and the minimum versions.
- [Extension packages](../contributing/decisions/packages/extension-packages.md) and [the database package](../contributing/decisions/packages/database-package.md): the ranges that they describe, also in the [index](../contributing/decisions.md).
- [Internal entry points](../contributing/decisions/packages/internal-entry-points.md): what a minor version may change in the internal types.
- [Architecture](../contributing/architecture.md): "The public API is not settled before 1.0 and may change in any release".
- Warnings that the API changes between minor versions, to remove: the [README](../README.md) of the repository and those of [kern-orm](../packages/orm/README.md), [kern-db](../packages/db/README.md), and [kern-migrations](../packages/migrations/README.md), the Getting Started pages of the [ORM](../docs/orm/getting-started.md), the [database layer](../docs/database/getting-started.md), and [migrations](../docs/migrations/getting-started.md), and the comparisons of the [ORM](../docs/orm/comparison.md) and [migrations](../docs/migrations/comparison.md).
  Tell in the READMEs instead that the packages follow semantic versioning, and that what the documentation does not describe may change in any version.
- User documentation: [packages on kern-db](../docs/database/packages.md), [query builders](../docs/database/query-builders.md#depending-on-kern-db), and [published packages with queries](../docs/orm/queries/composing.md#queries-in-a-published-package).
  Each recommends the range of the version that the package was built with, such as `^1.3.0`, without releasing the package again for a new minor version.
- Backlog: delete [releases of a dependent for a new minor version](releases-of-a-dependent-for-a-new-minor-version.md), since a new minor version stays in the range `^1.0.0` of its dependents.
