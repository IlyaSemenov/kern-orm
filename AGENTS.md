# kern-orm Agent Guide

## Overview

Fully typed relational query builder for PostgreSQL with ambient transactions and single-query relation loading.

Before changing the public API, package behavior, supported runtimes, or user documentation, read the pages of the user documentation in [docs/](docs/) that the change affects.

Before changing a module, read [contributing/architecture.md](contributing/architecture.md), the topics that its map lists for the module, and the parts of those topics that it lists for the files you change, and keep them in sync with the code, as the [architecture conventions](contributing/conventions/documentation/architecture.md) describe.

Before starting a task, find the documents that cover it in the [project documentation](CONTRIBUTING.md#documentation) and read them.

## Scope

- Keep publishable packages in `packages/`, private usage examples in `examples/`, benchmarks in `benchmarks/`, and the test harness that the tests of several packages share in `testing/`.
- Keep production code in `packages/*/src/`, and place tests as [contributing/conventions/testing.md](contributing/conventions/testing.md) describes.
- Keep each package entry point, `src/index.ts` for `.` and `src/<subpath>.ts` for each subpath export, such as `src/db.ts` for `./db` and `src/db/types.ts` for `./db/types`, limited to explicit public exports.
- Export from the public entry points of `kern-db` and `kern-orm` only the types that users or extensions write themselves, such as options, and the other types that the inferred types of values reference from `src/internal.ts`, as [public and internal types](contributing/architecture/compatibility.md#public-and-internal-types) describe; when in doubt, start with `src/internal.ts`.
  Two [exceptions](contributing/decisions/packages/internal-entry-points.md#exceptions) keep the declarations of consumers valid: `src/types.ts` and the `src/builder.ts` of `kern-db` export every type that their values name, and `kern-orm` and `kern-orm/db` export the types of `kern-db/internal`.
  Add to the package test a fixture that imports only a new entry point of values, whose declarations it emits in a program of its own.
- Treat `package.json` exports and supported runtimes as public contracts.
- Name a directory of one concept in the singular, such as `expression/`, and a directory of like items in the plural, such as `builtins/`.

## Design

- With every change, look for refactorings that reduce the complexity of the code it touches, such as duplicated logic or a concept spread over several modules.
  Make those that ease the change, and propose the others in the final report, listed apart from its fixes.
- Before adding a helper, search for an existing one that does the same.
- Give a domain rule or contract a function of its own at its first use, such as how a cache key is built or which values an option accepts, so that the next use finds it; move such a function to a module of its own when several modules use it.
  Do not extract code that only looks alike.
- Split a module when it holds several distinct concepts that read better apart.
- Check a call or a value that types reject against an interface whose only property is named after the reason, such as `NotAKey`, rather than against `never`, so that the error tells the reason.
  Give the property the details that users need to fix the call, such as the accepted keys, or `never` when there are none.
- Do not reshape existing code for an item of the backlog before its work starts.
  When a change introduces a concept that an item of the backlog will extend, such as an option set or an event type, name and shape it for that item too.
- Reserve query methods for common operations such as filtering and sorting.
  Prefer [standalone functions](contributing/decisions/queries/methods-and-functions.md) that compose through `use` for specialized query transformations, even when they need access to query internals.
- Before 1.0, change or remove a public API without a compatibility path in code, such as a deprecated alias, a runtime check of a removed option, or a type that rejects its former use, such as `alias?: never`.
- Design the API and its documentation for the common case of one `Db` imported across the application, such as `import { db } from "#db"`: code of that case must not need to refer to a schema.
  Require schemas in user code only where the code has no `Db`, such as in code shared by several Dbs.

## Refactoring

- When moving or splitting code, move its tests to follow it.

## Tests

- Before writing, changing, or running tests, read the [testing conventions](contributing/conventions/testing.md).
- Tests that use an existing PostgreSQL server run only when `DATABASE_URL` is set, and those of `startTemporaryPostgres` only where the PostgreSQL server programs are installed, as [Setup](CONTRIBUTING.md#setup) describes.

## Performance

- Treat code that runs per query, per parameter, or per row as a hot path: query building, compilation, parameter encoding, statement routing, and result decoding.
- In a hot path, avoid allocations and iterations that readability and safety do not need:
  - build arrays and objects with loops, `push`, and assignment instead of chains of `map`, `filter`, `Object.entries`, and `Object.fromEntries`;
  - assign the fields of a new object instead of spreading another object into it;
  - avoid rest and array destructuring, which copy or iterate;
  - searching an array with `findIndex`, `find`, or `some` is fine.
- Keep copying a node when a query derives a new one: queries and nodes are shared and immutable, so this copy is required.
- Mark a module-level call in production code that only creates a value, such as a type definition, with `/* @__PURE__ */`, including calls in its arguments, so that bundlers of consumers drop the definitions they do not use.

## Code style

- Write every column of a `declareTable` call on its own line, even a single column, in documentation, examples, and tests.
- Write every field returned from the callback of `select`, such as an expression or a relation, on its own line, even a single field, in documentation, examples, and tests.
- Separate the header comment of a file from its imports with a blank line, so that sorting the imports keeps the header at the top.

## Documentation

- Update the affected site pages together with a change to the public API or behavior, as the [user documentation conventions](contributing/conventions/documentation/user-documentation.md) describe.
- When a change makes a statement in a document false or produces knowledge that would change what its reader decides, update the document that owns it, as the [documentation conventions](contributing/conventions/documentation.md) describe.
  Fix a false statement rather than add an explanation next to it.
- Mention a rejected alternative only as a one-clause reason or in a [decision](contributing/conventions/documentation.md#decisions).
- Before changing a design that a decision records, read the decision and update it in the same change.
- Whenever you learn how another ORM, query builder, or migrator handles a scenario of kern-orm, such as from its issues, documentation, or sources, or while researching a design, record it in [contributing/comparison/](contributing/comparison.md) as the [comparison conventions](contributing/conventions/documentation/comparison.md) describe.
- Record deferred work as a [backlog item](contributing/conventions/documentation/backlog.md); when the [backlog](backlog.md) has an item for the task, update the item in the same change.
- Add JSDoc to every exported declaration and to internal helpers whose contract, inputs, output, or failure behavior is not obvious.
- Add inline comments beside every non-obvious invariant, algorithmic choice, safety constraint, and intentionally limited behavior.
- Update nearby JSDoc and inline comments whenever the documented code changes, and remove comments that no longer apply.
- Write public documentation and JSDoc text for package users who do not know the implementation.
- Do not narrate self-evident syntax or restate what a name already communicates.
- Describe a default only when readers need it to make a decision or avoid surprising behavior.
- Use One Sentence Per Line for connected prose, including JSDoc and code comments: do not wrap a sentence across lines.
- Keep semantically connected explanations as prose paragraphs, and use lists for separate assertions.
- Link a file of another repository by a tag or a commit, such as of the version you checked, never by a branch such as `main`, whose file changes.
  Link the description of a library as a whole, such as its README, without a version.

## Changesets

- Add changesets as [.changeset/README.md](.changeset/README.md) describes.
- Do not start a commit subject with `Release `: the test workflow skips such commits as release commits.

## Checks

- Run the `types` and `types:ts6` scripts when public types or TypeScript configuration change.
- When a change touches generic types that user code instantiates on every call, such as the signatures and states of query methods, column references, or table declarations and type definitions, run the `bench:types` script of `benchmarks`, as [benchmarks](contributing/development/benchmarks.md#type-check-cost) describes, report the change of every count in percent, and write the new counts with `-u` in the same change.
  Warn when the growth is substantial, such as when existing queries become more expensive to type-check.
- Run the `test` and `test:node` scripts when behavior changes.
- Run the `test:package` script when package exports, declarations, the build configuration, or supported versions change, or when module-level code changes; it builds the packages first.
- Run the `docs:build` script when site pages, the VitePress configuration, or links in the READMEs, `AGENTS.md`, or the project documentation, such as `contributing/architecture/`, change.
- Run `bun dedupe` after changing dependencies: the test workflow fails when `bun.lock` has duplicate versions.
