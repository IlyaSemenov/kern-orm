# Contributing to kern-orm

This guide covers working on the repository; the [documentation site](https://ilyasemenov.github.io/kern-orm/) covers using its packages.

## Setup

Install the tools of `mise.toml` with [mise](https://mise.jdx.dev), then the dependencies:

```sh
mise install
bun install
```

Tests that use an existing PostgreSQL server run only when `DATABASE_URL` is set; CI provides it.
Locally, set it in `.env.test.local`, copied from [`.env.test.local.example`](.env.test.local.example), to an empty database, connecting as a superuser to a server of PostgreSQL 19 with the pgvector extension installed; `bun test` and the Vitest config load it instead of `.env.local`.
The tests leave the database unchanged.

The tests of `startTemporaryPostgres` start servers of their own from the PostgreSQL server programs installed on the machine, `initdb` and `pg_ctl`.
Outside CI, they are skipped without these programs and when you run them as root.

Run a script below with `bun run <script>`.

## Scripts

- `test`: runs the tests on Bun.
- `test:node`: runs the tests on Node.js under Vitest.
- `test:package`: builds the packages and tests them as a consumer installs them.
- `types`: type-checks the repository.
- `types:ts6`: type-checks the repository with TypeScript 6, the minimum version for consumers.
- `types:stats`: prints the diagnostics of a type check, such as its instantiations and time.
- `lint`: lints and formats the code, fixing what it can.
- `lint:check`: lints and checks the format without fixing.
- `build`: builds the packages.
- `docs:dev`: serves the documentation site and reloads it on changes.
- `docs:build`: builds the documentation site into `docs/.vitepress/dist/` and checks its links.
- `docs:links`: checks the links of the built site, the READMEs, and the project documentation.
- `docs:preview`: serves the built documentation site.
- `release`: releases the pending changesets, as [.changeset/README.md](.changeset/README.md#releasing) describes.

The [benchmarks](contributing/development/benchmarks.md) have scripts of their own in `benchmarks/`.

## Documentation

- [Agent instructions](AGENTS.md): rules for code, documentation, and checks that every change follows.
- [Architecture](contributing/architecture.md): how the packages work and what to preserve when changing them, with a map of modules to topics.
- [Decisions](contributing/decisions.md): trade-offs between designs, to weigh before proposing another design.
- [Comparison with other projects](contributing/comparison.md): how other ORMs, query builders, and migrators handle the scenarios of kern-orm.
- Conventions:
  - [Documentation](contributing/conventions/documentation.md): where to record knowledge, and how to write each kind of document.
    - [Architecture](contributing/conventions/documentation/architecture.md): how to describe the architecture.
    - [Decisions](contributing/conventions/documentation/decisions.md): how to write a decision.
    - [Comparison with other projects](contributing/conventions/documentation/comparison.md): how to write a record of another project.
    - [Backlog](contributing/conventions/documentation/backlog.md): how to keep the items of the backlog.
    - [User documentation](contributing/conventions/documentation/user-documentation.md): how to write the READMEs and the pages and examples of the site in `docs/`.
  - [Testing](contributing/conventions/testing.md): where to place tests, how to write them, and what they need to run.
  - [Checks of arguments](contributing/conventions/argument-checks.md): which arguments of public functions to check at runtime, and which to leave to types.
  - [Workspaces](contributing/conventions/workspaces.md): where to place code, how to add workspace packages and entry points, and how to declare the dependencies of packages.
  - [Supported versions](contributing/conventions/supported-versions.md): how to change the supported versions of PostgreSQL, the client libraries, Node.js, Bun, and TypeScript.
- Development:
  - [Benchmarks](contributing/development/benchmarks.md): how to write and run the benchmarks of SQL, of the time of the JavaScript, and of the type-check cost.
  - [Publishing the documentation site](contributing/development/publishing-docs.md): when the site is published, how to publish it between releases, and how to test workflow changes.
- [Backlog](backlog.md): work to do, ideas, and questions to research.
- [Changesets](.changeset/README.md): how to describe a user-visible change for its release.
