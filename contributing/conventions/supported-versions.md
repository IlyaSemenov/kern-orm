# Supported versions

For packages on 1.x, only a major version raises a minimum that this page describes, except that a minor version may drop a runtime that its project no longer maintains, by the [compatibility rules](../architecture/compatibility.md#rules-of-1x).
For packages before 1.0, use a minor release to raise a minimum version.

## PostgreSQL

- State the minimum version of PostgreSQL, 17, in the install section of the Getting Started page of each package, such as [docs/orm/getting-started.md](../../docs/orm/getting-started.md), and keep it equal to the minimum of `postgresVersion` of `createDatabase`.
  Where a package needs `postgresVersion` on an older server, such as kern-orm, state there the version that it writes SQL for by default, and that an older server requires the option.
- Describe what kern-orm does differently on an older server, and what it does not support there, in [docs/orm/postgresql-versions.md](../../docs/orm/postgresql-versions.md), and link it from the pages of the affected methods.
- Pin the PostgreSQL major version of the CI service.
  The main job runs every check on PostgreSQL 19, and a job for each older supported version runs only the `test` script.
- Develop and run the tests locally on PostgreSQL 19.
  To run them on an older server, state its major version in `POSTGRES_VERSION` beside `DATABASE_URL`.
- Skip a test that needs a newer server, such as for its syntax, with `it.skipIf(serverVersion < 18)`, where `serverVersion` comes from `testing/postgres.ts`; do not branch on the version inside a test.
- Choose a statement for an older version by `postgresVersion` of the `Database`, and test it also on PostgreSQL 19, which must support that SQL, with `postgresVersion` of `describePostgres`.
- When raising the version of CI, regenerate `packages/db/src/error-condition-codes.ts` from `src/backend/utils/errcodes.txt` of that version, as its header describes.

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
