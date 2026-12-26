# Package compatibility

The packages of the repository have independent versions: a release of one package releases another only when the other depends on it and the new version leaves its range.

Until 1.0, a new minor version of a package may break its contract, so a published package that depends on another package of the repository requires it by a range of one minor line, such as `^0.1.0`, which rejects `0.2.0` ([decision](../decisions/packages/database-package.md)):

- A package that does not work without the other requires it in `dependencies`, such as `kern-orm` requires `kern-db`.
- A companion package, which works with the objects that the application creates with the other package, such as the migrator with its database, requires it in `peerDependencies`, and in `devDependencies` as `workspace:*`, which links the workspace package.
- A new minor version that leaves the range of a dependent makes changesets release the dependent with a patch and its new range, so an application that also imports the new version gets two copies until it updates the dependent ([backlog](../../backlog/releases-of-a-dependent-for-a-new-minor-version.md)); a dependent that changes for the new version needs a changeset of its own.
- A dependent that needs a newer version within its range gets a changeset of its own: a release of both packages raises the minimum in `dependencies`, and a minimum in `peerDependencies` is raised by hand once the newer version is released.
- A change does not keep published versions of other packages working: a published version that a change breaks gets no fix and no deprecated alias.
- A range may widen once a pair of versions is tested together and the contract settles.

Every workspace links the packages of the repository that it requires: Bun links a workspace package for a range that its version satisfies.
For another range, Bun would install a published version from the registry.

A peer dependency does not ensure one copy of a package in an application.
Only the error classes and `isDatabase` recognize the values of another copy, by brands of `Symbol.for`, and `jsonNull` is one symbol of `Symbol.for` in every copy, so that a type of one copy takes and returns the marker of another; other values that a module of one copy brands, such as types and SQL fragments, are not values of another copy.

Every error class that a package exports extends `brandErrorClass` of [fehler](https://github.com/IlyaSemenov/fehler#readme) with the key `<package>.<class>`, such as `kern-db.QueryError`, so that `instanceof` recognizes the errors of another copy ([decision](../decisions/packages/error-recognition.md)).
Every version must keep the keys and the fields of the errors, such as `code` of a `QueryError`, which an application or another package reads from an error of another copy.

An extension that calls standalone functions on the application's queries, such as [pagination](pagination.md#compatibility), must resolve the same copy of `kern-orm` as the application.

Each companion package lists what it relies on, such as [drivers](drivers.md#compatibility) and [migrations](migrations.md#compatibility).

## Public and internal types

TypeScript names a type in an emitted declaration only through a module that the program loads and that the consumer resolves, so every type that the inferred types of values reference must have an entry point that exports it.
In the declaration of a generic function, TypeScript spells out a conditional type that no entry point exports, and fails with TS4058 when its body names a private symbol, so such types that depend on a table or an operand, such as `OperandMapping`, need an export too.

- The public entry points of `kern-db` and `kern-orm` export the types that users write, such as options, a `Db`, and the contracts of drivers and operators, and those that the extensions write, such as `ListQueryState`.
- The parts of the state of a query are not a contract, except `result`, the record or value of a row.
  A function that takes the queries of others, such as of an extension, must name their state by `QueryStateOf`, `ListQueryState`, `RecordListQueryState`, or `FoundKey`, and a query of `transform` in a return type that it writes by `TransformedQueryOf`, so that a minor version can change the other parts.
- The members of the descriptors of tables and columns that an extension reads at runtime, which its Compatibility section lists, are a contract.
  `columns` of a table or view holds only columns of the database, which extensions read and declarations reuse as such, so anything else that queries read by a key, such as a [computed column](../../backlog/computed-columns.md), needs a member of its own.
- `kern-db/builder` also exports the types that a query builder declares its own types with, such as the rows modes and the members of a derivable type; the ORM takes them from there.
- `kern-db/internal` and `kern-orm/internal` (`src/internal.ts`) export the types that declarations name and that are not a contract, such as the initial state of a query ([decision](../decisions/packages/internal-entry-points.md)).
  - A type that an internal entry point exports itself, rather than from the root, is not a public contract and may change in any minor version, unless `kern-db/builder` exports it too, where it is part of the contract for query builders.
    A library whose declarations name such types must require one minor line of the package and emit its declarations again for another one.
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
