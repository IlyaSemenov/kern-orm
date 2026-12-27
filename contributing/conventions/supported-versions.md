# Supported versions

For packages on 1.x, only a major version raises a minimum that this page describes, except that a minor version may drop a runtime that its project no longer maintains, by the [compatibility rules](../architecture/compatibility.md#rules-of-1x).
For packages before 1.0, use a minor release to raise a minimum version.

## PostgreSQL

- Pin the PostgreSQL major version of the CI service and state it in the install section of the Getting Started page of each package, such as [docs/orm/getting-started.md](../../docs/orm/getting-started.md).
- Develop and run the tests locally on the same major version as CI, PostgreSQL 19; do not make tests pass on older versions, such as with branches by the version of the server.
- When raising it, regenerate `packages/db/src/error-condition-codes.ts` from `src/backend/utils/errcodes.txt` of that version, as its header describes.

## Client libraries

- State the minimum version of each client in its section of [docs/database/drivers.md](../../docs/database/drivers.md).
  Also state the minimum version of postgres.js in the install section of the ORM and Database Getting Started pages.
- When a release may raise the minimum version of a peer dependency, such as `postgres` or `pg`, raise it if a newer version enables simpler or safer code, instead of working around older ones.

## Runtimes

- Support only Node.js and Bun versions maintained by their projects.
- Prefer DX over older runtimes: when a release may raise the minimum version and a newer one enables a simpler or safer API, raise it instead of working around older ones.
- Declare the minimum versions of Node.js and Bun in `engines` of every published package and in the install section of the Getting Started page of each package.
- Use only the APIs of the minimum Node.js version of `engines`, or check that the runtime has a newer one before calling it, as `bytea` checks `toHex`: tsdown builds for that version and lowers newer syntax but not newer APIs.
- Test on the versions of `mise.toml`, and on the minimum versions of the runtimes only what the test workflow runs there: the tests of the Bun SQL driver on Bun, and the tests that need no `DATABASE_URL` on Node.js.
  CI runs the `test` script on Bun, the `test:node` script on Node.js, and the `test:package` script, against its PostgreSQL service.
  The consumers of the package tests run on Node.js, and some also on Bun.

## TypeScript

- State the minimum TypeScript version for consumers in the install section of the Getting Started page of each package, and keep it in `devDependencies` of the root `package.json` as `typescript-6`, renamed after its major version: the package tests type-check their consumers with it and with the pinned `typescript`.
  Consumers also need `strictNullChecks`; state it beside the minimum version.
  The `types:ts6` script type-checks the repository with the minimum version.
