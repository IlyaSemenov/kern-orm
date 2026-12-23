# Workspaces

How to add workspace packages and subpath exports, and how to declare the dependencies of packages.

## Packages

- Name a workspace directory by the responsibility of its package rather than by its npm name, such as `packages/db` for `kern-db`.
- Register every workspace package and its subpath exports in `paths` of the root `tsconfig.json`; tests, examples, and typecheck resolve packages to their sources through it.
- Link `kern-db` for the ranges of the packages that require it through `overrides` of the root `package.json`: Bun links a workspace package for a plain range only when its version satisfies the range, and otherwise fetches the range from the registry.

## Dependencies

- Do not use the `workspace:` and `catalog:` protocols in `dependencies`, `peerDependencies`, and `optionalDependencies` of a published package: `changeset publish` publishes with npm, which does not rewrite them.
- Declare the dependency of a published package on another package of the repository by a range of one minor line, such as `^0.1.0`, under the contract in [contributing/architecture/compatibility.md](../architecture/compatibility.md).
  - Declare it in `dependencies` when the package does not work without the other, such as `kern-orm` on `kern-db`.
  - Declare it in `peerDependencies` for a companion package, which works with the objects that the application creates with the other package, such as the migrator with the database of the application, and in `devDependencies` as `workspace:*`, which links the workspace package.
  - Declare a range that the current version in the manifest of the other package satisfies, such as `^0.0.0` for a package before its first release: the package tests reject another range, and changesets writes the new range at the release.
  - When a new minor version leaves the range of a dependent, changesets releases the dependent with a patch and its new range; add a changeset of the dependent when it changes for the new version.
  - When a dependent needs a newer version within its range, add a changeset of the dependent, which changesets does not release by itself.
    In `dependencies`, changesets raises the minimum to the new version when it releases both packages.
    In `peerDependencies`, it keeps a range that the new version satisfies, so release the newer version first, then raise the minimum by hand together with the change of the dependent.
  - For ORM extensions that import standalone query functions, require the extension and the application to share the same copy of `kern-orm` ([decision](../decisions/packages/extension-packages.md)).
  - In other companion packages, import from the package they depend on only types and values that behave the same with any copy of it, such as error classes, which recognize the errors of another copy by a symbol of `Symbol.for`, so that a duplicate copy cannot change runtime behavior.
    When a companion package needs runtime identity of that package, such as its transaction context, stop and reconsider how it depends on it.
    The one exception is the database that `kern-migrations` creates over a driver target, as [contributing/architecture/migrations.md](../architecture/migrations.md#targets) describes.
- Declare a workspace package used only by the tests of a published package in its `devDependencies` as `workspace:*`: package managers do not install the dev dependencies of an installed package, and changesets neither rewrites the protocol nor releases the package for it.
- Declare a registry package that several workspaces use in development, such as `postgres`, in their `devDependencies` as `"catalog:"`, with its version in `workspaces.catalog` of the root `package.json`.
  A driver for an older major version of its client declares that client by its own range instead; Bun installs it for that workspace alone, and typecheck resolves its types from there.
- Keep `typescript` at 7.1 or later: tsdown generates declarations through the API of TypeScript 7, which 7.0 does not provide.
  Pin a prerelease of `typescript` to its exact version: a caret range resolves to a nightly `-dev` build.
  Typecheck uses `bun check`.
- In scripts of `benchmarks`, call TypeScript 7 by its path: `tsc` there is TypeScript 6 of `typescript-6`, which the profiler of types patches.
