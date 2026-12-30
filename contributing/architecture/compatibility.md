# Package compatibility

The packages of the repository have independent versions: a release of one package releases another only when the other depends on it and the new version leaves its range.

A published package that depends on another package of the repository requires it by a range of its major line, such as `^1.0.0` ([decision](../decisions/packages/database-package.md)):

- A package that does not work without the other requires it in `dependencies`, such as `kern-orm` requires `kern-db`.
- A companion package, which works with the objects that the application creates with the other package, such as the migrator with its database, requires it in `peerDependencies`, and in `devDependencies` as `workspace:*`, which links the workspace package.
- A dependent that needs a newer version within its range gets a changeset of its own: a release of both packages raises the minimum in `dependencies`, and a minimum in `peerDependencies` is raised by hand once the newer version is released.

Every workspace links the packages of the repository that it requires: Bun links a workspace package for a range that its version satisfies.
For another range, Bun would install a published version from the registry.

A peer dependency does not ensure one copy of a package in an application.
Only the error classes and `isDatabase` recognize the values of another copy, by brands of `Symbol.for`, and `jsonNull` is one symbol of `Symbol.for` in every copy, so that a type of one copy takes and returns the marker of another; other values that a module of one copy brands, such as types and SQL fragments, are not values of another copy.

Every error class that a package exports extends `brandErrorClass` of [fehler](https://github.com/IlyaSemenov/fehler#readme) with the key `<package>.<class>`, such as `kern-db.QueryError`, so that `instanceof` recognizes the errors of another copy ([decision](../decisions/packages/error-recognition.md)).
Every version must keep the keys and the fields of the errors, such as `code` of a `QueryError`, which an application or another package reads from an error of another copy.

An extension that calls standalone functions on the application's queries, such as [pagination](pagination.md#compatibility), must resolve the same copy of `kern-orm` as the application.

Each companion package lists what it relies on, such as [drivers](drivers.md#compatibility) and [migrations](migrations.md#compatibility).

## Rules of 1.x

- `kern-db`, `kern-orm`, and `kern-migrations` follow the rules below and have independent versions.
- `@kern-orm/pagination`, `@kern-orm/reorder`, `@kern-orm/orchid-interop`, and `@kern-orm/knex-interop` are before 1.0, use `minor` for a breaking change, and require the packages of 1.x by a range of 1.x, such as `^1.0.0`.
  The declarations of `pagination` and `reorder` name only types of the root of `kern-orm`, so the range holds for every 1.x.
- The contract is what the user documentation and the JSDoc of the public entry points describe.
  Anything else, such as `node` of a query, may change in any version, except what the rules below keep.
- Patch for compatible fixes, minor for additions, major for incompatible changes of the contract.
  A minor version may also make a call work that always failed, even with a documented error, such as `recover` in `Promise.all`.
- Deprecate an API before removing it when that is useful; otherwise the release notes of the major version tell how to migrate.
  There are no maintained older majors and no minimum time between majors.
- Types:
  - The contract is the types that the public entry points export for users, and that a correct use of the public API type-checks and emits its declarations with the supported versions of TypeScript.
  - The [internal types](#public-and-internal-types), the exact text of an inferred type, and compiler errors are not a contract.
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
    Emitted declarations [name the operators of the type](#public-and-internal-types), such as `JsonbTypeOperators`, so they type-check, and their columns get the operator.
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
  Statements that PostgreSQL 19 accepts keep working on it in every 1.x; a feature that needs a newer version is an explicit choice, such as by `postgresVersion` of `createDatabase`.
  The default of `postgresVersion` is 19 in every 1.x.
- Unknown options: a key of an object of options that a version does not know is not a use of the contract, also where the version ignores it, so a minor version may give the key a meaning or reject it.
  This does not cover objects that take other fields by their documentation, such as the record of `after`.
- Checks of a database and of migrations: any version, also a patch, may make `findSchemaMismatches`, `checkStructure`, `verifyMigrations`, and the structure check of `migrate` that adopts a schema report a problem that they missed, so that a test or an adoption that passed fails; the release notes tell about it.
- Checks of results: a new check that rejects results that decoded before, such as of the [types of result columns](../../backlog/types-of-result-columns.md), is an option that is off by default.
- Structures of `describeStructure`, also saved as JSON, compare only with those of the same version of `kern-migrations`.
- The text of `withSortKeyText` is opaque, and a minor version may change its format, such as for [cursors across sessions](../../backlog/portable-pagination-cursors.md).
  `toSortKeyValues` reads the text of an earlier 1.x as that version did or rejects it, since cursors outlive a deployment and must not skip records silently.
- Advisory locks: the lock of a string key, `hashtextextended` with seed `0`, is the same in every 1.x, so that different versions exclude each other during a rolling update.
- Contracts that users implement, such as `Driver`, `Connection`, `StatementExecutor`, `ExternalConnection`, and `ParameterBinder`:
  - A new required member is a major change, and a new optional one is a minor change.
    This is an exception to the guarantees of types above: an implementation that already has a member of its own under that name, and its emitted declaration, may stop type-checking.
  - A new operation is an optional method of its own, and where the method is missing and the other methods do not give all that the caller asked for, it rejects before sending SQL ([decision](../decisions/drivers/new-operations-of-contracts.md)).
  - Any version, including a patch, may check more of the existing contract in `describeDriverContract`, so that a driver that broke the contract unnoticed fails.
- Objects that only the packages create, such as a `Database` and a `Db`: a minor version may add members to their types, so an object of an application that implements such a type, such as a test double, may stop compiling.
- Minimum versions: a minor version may drop a runtime that its project no longer maintains; raising another documented minimum, such as of TypeScript or a client library, is a major change.
- A new major version of `kern-db`: `kern-orm` moves to it only in a major version of its own, since it re-exports the entry points of `kern-db`, also `kern-db/builder`.
  `kern-migrations` does too, unless its peer range also keeps the former version, such as `^1.0.0 || ^2.0.0`, which is a minor change.
  Both need a changeset of their own for it.
- Two copies of a package in one application: only what the beginning of this page lists works across them, such as the error classes and `isDatabase`.
- Migrations: every 1.x applies the valid histories of earlier 1.x versions, also to an empty database, and keeps the table of versions and the key of the lock, so that runs of different 1.x versions on one target exclude each other.
  Nothing else is promised for such runs.

## Public and internal types

TypeScript names a type in an emitted declaration only through a module that the program loads and that the consumer resolves, so every type that the inferred types of values reference must have an entry point that exports it.
In the declaration of a generic function, TypeScript spells out a conditional type that no entry point exports, and fails with TS4058 when its body names a private symbol, so such types that depend on a table or an operand, such as `OperandMapping`, need an export too.

- The public entry points of `kern-db` and `kern-orm` export the types that users write, such as options, a `Db`, and the contracts of drivers and operators, and those that the extensions write, such as `ListQueryState`.
- The parts of the state of a query are not a contract, except `result`, the record or value of a row.
  A function that takes the queries of others, such as of an extension, must name their state by `QueryStateOf`, `ListQueryState`, `RecordListQueryState`, or `FoundKey`, and a query of `transform` in a return type that it writes by `TransformedQueryOf`, so that a minor version can change the other parts.
  It must type the names of the relations of a query with `RelationNameOf` and their queries with `RelatedQueryOf`, and list the names with `relationNamesOf`.
- The members of the descriptors of tables and columns that an extension reads at runtime, which its Compatibility section lists, are a contract.
  `columns` of a table or view holds only columns of the database, which extensions read and declarations reuse as such, so anything else that queries read by a key, such as a [computed column](../../backlog/computed-columns.md), needs a member of its own.
- `kern-db/builder` also exports the types that a query builder declares its own types with, such as the rows modes and the members of a derivable type; the ORM takes them from there.
- `kern-db/internal` and `kern-orm/internal` (`src/internal.ts`) export the types that declarations name and that are not a contract, such as the initial state of a query ([decision](../decisions/packages/internal-entry-points.md)).
  - A type that an internal entry point exports itself, rather than from the root, is not a public contract and may change in any minor version, unless `kern-db/builder` exports it too, where it is part of the contract for query builders.
    The [rules](#rules-of-1x) keep the declarations of a library that name such types working.
  - Production code must not import them, which `packages/db/tests/boundaries.test.ts` checks; only `kern-orm` and `kern-orm/db` re-export the types of `kern-db/internal`, since TypeScript would otherwise name them through `kern-db` where it resolves ([decision](../decisions/packages/internal-entry-points.md)).
    In `kern-orm` and `kern-orm/db`, they are not a contract either.
  - `kern-orm/internal` also exports the types of the root, and the types of `kern-db` whose names the ORM declares itself under the prefix `Db`, such as `DbType`.
  - The declarations of an entry point whose values have types that it does not export must load the internal one: `tsdown.config.ts` of each package lists them and adds `import type {}` to them, which tsdown drops from the sources.
    `kern-orm/types` and the entry points of `kern-db` other than the root, which `kern-orm` re-exports, export all the types of their values instead ([decision](../decisions/packages/internal-entry-points.md)); those that an internal entry point exports are not a contract in the `types` entry points either.
- Each built-in type of `kern-orm/types` except `boolean` is annotated with a type of its operators from `type/operators.ts`, such as `JsonbTypeOperators`, which the declarations of consumers then name rather than list the operators.
  So a declaration emitted before an operator was added to the type has the operator too, and still fits `typeof t.jsonb`.
  Types whose operators may come to differ, such as `date` and `uuid`, have types of their own even while these are equal, although TypeScript takes a type for another whose operators it has, such as in a choice by a condition.
  A column of `unionAll` whose types have different operators names `OperatorsOfEach` of their sets for the same reason.
  `boolean` has `EqualityOperators`, the default operators of `Expression`, which the results of comparisons have, so an operator cannot be added to it alone.
- Keep type-only members of runtime objects under symbol keys and export the types that read them, such as `StateOf`, through the internal entry point when consumer declarations name them.
  Direct indexed access by a `unique symbol` in the signature of a generic method can prevent TypeScript from emitting its declaration in a consumer (TS2527).
  A symbol-keyed constraint on `this` also needs a name, such as `UnmappedType` for `nullable`, including in the entry point of built-in types (TS4023).
- The other packages have no internal entry point: they export every type that their declarations name.
  The declarations of `kern-migrations/cli` and `kern-migrations/testing` load the root of the package, which exports the types that they share.
