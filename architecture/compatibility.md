# Package compatibility

The packages of the repository have independent versions: a release of one package releases another only when the other depends on it and the new version leaves its range.

Until 1.0, a new minor version of a package may break its contract, so a published package that depends on another package of the repository requires it by a range of one minor line, such as `^0.1.0`, which rejects `0.2.0` ([decision](../decisions/packages/database-package.md)):

- A package that does not work without the other requires it in `dependencies`, such as `kern-orm` requires `kern-db`.
- A companion package, which works with the objects that the application creates with the other package, such as the migrator with its database, requires it in `peerDependencies`, and in `devDependencies` as `workspace:*`, which links the workspace package.
- A new minor version that leaves the range of a dependent makes changesets release the dependent with a patch and its new range; a dependent that changes for the new version needs a changeset of its own.
- A dependent that needs a newer version within its range raises the minimum of its range by hand, with a changeset of its own.
- A change does not keep published versions of other packages working: a published version that a change breaks gets no fix and no deprecated alias.
- A range may widen once a pair of versions is tested together and the contract settles.

The root `package.json` overrides `kern-db` with `workspace:*`, so that every workspace links the workspace package for its range, also before a release, when the version of the manifest does not satisfy the range, such as `0.0.0` for `^0.1.0`: Bun links a workspace package for a plain range only when its version satisfies the range, and otherwise installs the range from the registry.
The package test checks the ranges as a release publishes them: it installs the packed packages at the versions that the release of the pending changesets gives them, as [testing](testing.md#package-test) describes.

A peer dependency does not ensure one copy of a package in an application.
Only the errors of drivers and transactions and `isDatabase` recognize the values of another copy, by brands of `Symbol.for`, and `jsonNull` is one symbol of `Symbol.for` in every copy, so that a type of one copy takes and returns the marker of another; other values that a module of one copy brands, such as types and SQL fragments, are not values of another copy.
An extension that calls standalone functions on the application's queries, such as [pagination](pagination.md#compatibility), must resolve the same copy of `kern-orm` as the application.

Each companion package lists what it relies on, such as [drivers](drivers.md#compatibility) and [migrations](migrations.md#compatibility).

## Open questions

- Releases of a dependent for a new minor version: changesets releases a dependent whose range the new version leaves with a patch, such as `kern-orm` for a new minor version of `kern-db`; decide whether it is a minor instead, since an application that also imports `kern-db` gets two copies until it updates.
