# Supported versions

How to change the supported versions of PostgreSQL, the client libraries, Node.js, Bun, and TypeScript.

## PostgreSQL

- Pin the PostgreSQL major version of the CI service and state it in the install section of the Getting Started page of each package, such as [docs/orm/getting-started.md](../../docs/orm/getting-started.md).
- When raising it, regenerate `packages/db/src/error-condition-codes.ts` from `src/backend/utils/errcodes.txt` of that version, as its header describes.

## Client libraries

- Before 1.0, raise the minimum version of a peer dependency, such as `postgres` or `pg`, whenever a newer version enables simpler or safer code, instead of working around older ones.

## Runtimes

- Support only Node.js and Bun versions maintained by their projects.
- Prefer DX over older runtimes: when a newer runtime version enables a simpler or safer API, raise the minimum version instead of working around older ones.
- Declare the minimum versions in `engines` of every published package and in the install section of the Getting Started page of each package.
- Use only the APIs of the minimum Node.js version of `engines`, or check that the runtime has a newer one before calling it, as `bytea` checks `toHex`: tsdown builds for that version and lowers newer syntax but not newer APIs.
- Test both runtimes in CI only at the versions pinned in `mise.toml`, against its PostgreSQL service: the `test` script on Bun, the `test:node` script on Node.js, and the `test:package` script, which also runs the scenarios of `node:test` and Vitest.
- Support TypeScript 6.0 or newer with `strictNullChecks` in consumer projects, and state it in the install section of the Getting Started page of each package.
  The package test type-checks its consumer with both the pinned `typescript` and the minimum version, `typescript-6` in `devDependencies` of `kern-orm`, and the `types:ts6` script type-checks the repository with the minimum version.
