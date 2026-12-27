# Workspaces

Where to place code, how to add workspace packages and entry points, and how to declare the dependencies of packages.

## Directories

- Keep publishable packages in `packages/`, private usage examples in `examples/`, and benchmarks in `benchmarks/`.
- Keep production code in `packages/*/src/`, and place tests and their shared harness as the [testing conventions](testing.md#placing-tests) describe.
- Name a directory of one concept in the singular, such as `expression/`, and a directory of like items in the plural, such as `builtins/`.

## Packages

- Name a workspace directory by the responsibility of its package rather than by its npm name, such as `packages/db` for `kern-db`.
- Register every workspace package and its subpath exports in `paths` of the root `tsconfig.json`; tests, examples, and typecheck resolve packages to their sources through it.
- Copy the root `LICENSE` into the directory of every published package: npm packs only the license file of the package directory.

## Entry points

- Write the entry point `.` in `src/index.ts` and each subpath export in `src/<subpath>.ts`, such as `src/db.ts` for `./db` and `src/db/types.ts` for `./db/types`, and keep only explicit public exports in it.
- Choose the entry point that exports a type as [public and internal types](../architecture/compatibility.md#public-and-internal-types) describe; when in doubt, start with `src/internal.ts`.
- Declare an error class that an entry point exports as extending `/* @__PURE__ */ brandErrorClass(Error, "<package>.<class>")` of fehler, so that `instanceof` [recognizes the errors of another copy](../architecture/compatibility.md) of the package.
- Cover a new entry point in the package test, as the [testing conventions](testing.md#placing-tests) describe.

## Dependencies

- Do not use the `workspace:` and `catalog:` protocols in `dependencies`, `peerDependencies`, and `optionalDependencies` of a published package: `changeset publish` publishes with npm, which does not rewrite them.
- Declare the dependency of a published package on another package of the repository by a range of its major line, such as `^1.0.0`, under the contract in [contributing/architecture/compatibility.md](../architecture/compatibility.md).
  - Declare it in `dependencies` when the package does not work without the other, such as `kern-orm` on `kern-db`.
  - Declare it in `peerDependencies` for a companion package, which works with the objects that the application creates with the other package, such as the migrator with the database of the application, and in `devDependencies` as `workspace:*`, which links the workspace package.
  - Declare a range that the current version in the manifest of the other package satisfies, such as `^0.0.0` for a package before its first release: Bun links the workspace package only for such a range, and otherwise installs a published version.
    Changesets writes the new range at the release.
  - When a new version leaves the range of a dependent, changesets releases the dependent with a patch and its new range.
    Add a changeset of the dependent when it changes for the new version, and also when its range in `peerDependencies` drops the former versions, which is a breaking change: `minor` of a package before 1.0, and `major` of another.
    A range that keeps them, such as `^1.0.0 || ^2.0.0`, is a `minor`.
  - When a dependent needs a newer version within its range, add a changeset of the dependent, which changesets does not release by itself.
    In `dependencies`, changesets raises the minimum to the new version when it releases both packages.
    In `peerDependencies`, it keeps a range that the new version satisfies, so release the newer version first, then raise the minimum by hand together with the change of the dependent.
  - For ORM extensions that import standalone query functions, require the extension and the application to share the same copy of `kern-orm` ([decision](../decisions/packages/extension-packages.md)).
  - In other companion packages, import from the package they depend on only types and values that behave the same with any copy of it, such as error classes, which recognize the errors of another copy, so that a duplicate copy cannot change runtime behavior.
    When a companion package needs runtime identity of that package, such as its transaction context, stop and reconsider how it depends on it.
    The one exception is the database that `kern-migrations` creates over a driver target, as [contributing/architecture/migrations.md](../architecture/migrations.md#targets) describes.
- Declare a workspace package used only by the tests of a published package in its `devDependencies` as `workspace:*`: package managers do not install the dev dependencies of an installed package, and changesets neither rewrites the protocol nor releases the package for it.
- Declare a registry package that several workspaces use in development, such as `postgres`, in their `devDependencies` as `"catalog:"`, with its version in `workspaces.catalog` of the root `package.json`.
  A driver for an older major version of its client declares that client by its own range instead; Bun installs it for that workspace alone, and typecheck resolves its types from there.
- Keep `typescript` at 7.1 or later: tsdown generates declarations through the API of TypeScript 7, which 7.0 does not provide.
  Pin a prerelease of `typescript` to its exact version: a caret range resolves to a nightly `-dev` build.
  Typecheck uses `bun check`.
- In scripts of `benchmarks`, call TypeScript 7 by its path: `tsc` there is TypeScript 6 of `typescript-6`, which the profiler of types patches.
