# Testing

## Placing tests

- Keep focused module tests beside their source: `foo.test.ts` and `foo.type-test.ts` test `foo.ts`.
- Test each behavior at the lowest level that can check it: a helper directly, a module that combines helpers by its own unit tests.
- Keep a test of how several modules work together beside the module that combines them, or beside the modules it covers until such a module exists.
- Keep a test helper that builds or reads internals beside them in `src/<module>/testing.ts`, such as `src/ast/testing.ts`, so that nothing outside `src/` imports from `src/`.
- Keep in `packages/*/tests/` the tests of behavior that no module owns, such as a scenario across several entry points of the package, and package-boundary tests, importing packages by name: they see only the public API.
  The test configuration resolves the names to `src/`, and only the package tests check the build; [a decision](../decisions/testing/tests-on-sources.md) weighs the alternatives.
  A need for an external service or a fixture of its own does not move a test there.
- Keep the package test of each package in `packages/*/tests/package/consumer.package-test.ts`, with the modules of its consumer in `fixtures/` beside it.
  Add a scenario to it only if it can pass on the sources and fail because of how a package is built, published, installed, resolved, or imported; npm-consumer's [guide to choosing what to test](https://github.com/IlyaSemenov/npm-consumer#choosing-what-to-test) lists such scenarios.
- Export a value of every new kind that users create with a package, such as a driver or a table, from the consumer modules in `fixtures/` of its package test, so that the test emits its declaration.
- Keep the test harness shared by the tests of a package in `packages/*/testing/`, and that of an example in `examples/*/testing/`, importing packages by name.
  Keep a harness that the tests of several packages share, such as `describePostgres` of a `Database` and the recording driver, in the private workspace `testing/`, `@kern-orm/test-harness`, which they import by name and declare in `devDependencies` as `workspace:*`.
- Use `examples/` as acceptance tests of the public API in realistic multi-schema setups.
- Give each kind of test a file suffix that tells which script runs it:
  - `*.test.ts`: runtime tests, which the `test` and `test:node` scripts run.
  - `*.type-test.ts`: compile-only type tests, which only the `types` and `types:ts6` scripts check.
  - `*.package-test.ts`: package tests, which the `test:package` script runs after the build.
- Give a new kind of test that needs a run of its own, such as browser tests with a separate runner, a suffix of its own, so that the `test` and `test:node` scripts do not pick it up.

## Writing tests

- Keep tests deterministic so a failure repeats on every run.
  Generate random inputs from an explicit seed and print the seed in failure messages so the failing input can be replayed.
- Order the tests of a file and of each `describe` block as the chapters of a description of the contract: the main case first, then its variations, errors, and edge cases.
  Add a new test at its place in this order rather than at the end of its file or block.
- Add a `describe` block where the file gives a reason for it: several APIs or behaviors in one file, or a fixture that belongs to some cases but not all.
  Name such a block after what it covers and keep its fixtures inside it.
- Distinguish several same-kind values by role rather than by order.
  When values differ only by order, number them with digits instead of ordinal words.
- Structure type tests with `describe` and `test` from `bun:test`, like runtime tests; `bun test` does not run them, and typecheck checks their bodies.
- Put a call that no overload accepts on one line under `@ts-expect-error`: TypeScript 6 reports it at the call, and TypeScript 7 at the argument.

## Test runners

- Write runtime tests for both runners: the `test` script runs them under `bun:test`, and the `test:node` script under Vitest, which resolves `bun:test` to `vitest`.
  - Import the test API from `bun:test` and use only what Vitest also has, apart from the matchers that `vitest.setup.ts` takes from `jest-extended`, such as `toStartWith`.
    Register there by name any other matcher of `jest-extended` that a test needs, rather than all of them: some, such as `toBeOneOf` and `toBeNaN`, differ from those of Vitest.
  - Do not use the test context of Vitest, such as its `signal`: `bun:test` passes a `done` callback to a test function that declares a parameter.
  - Check an error with `toEqual(new X(message))`, which compares its class and fields in both runners: `rejects.toEqual` for a promise, and `getThrownError` of `@kern-orm/test-harness/errors` for a callback that throws.
    `toThrow(new X(message))` of Bun compares only the message.
  - In Bun 1.4.5, `await expect(promise).rejects` ignores the timeout of the test, so a regression that leaves the promise pending hangs `bun test`; the `test:node` script fails such a test at its timeout instead.
- Test how the test helpers work with a test runner, such as with its timeouts, hooks, and abort signal, by running the runner in a subprocess with a timeout and checking the outcome of each test and the recorded statements: `bun:test` in `packages/db/tests/test-runner.test.ts`, and `node:test` and Vitest in `packages/db/tests/node-test-runners.test.ts`.
- Test what a process does as a whole, such as whether a subscription keeps it running, in a subprocess of the runtime that runs the tests, with `runtimeCommand` of `packages/db/testing/runtimes.ts`, so that each of the two scripts covers its runtime.

## Database

- Test SQL generation and transaction routing without a database through the recording driver of `testing/recording-driver.ts`.
- Declare tests that use an existing PostgreSQL server in `kern-orm` with `describePostgres` of `packages/orm/testing/postgres.ts`, which skips them without `DATABASE_URL` and gives them a database created with `test: true`, and in `kern-db` with that of `testing/postgres.ts`, which gives them a `Database`.
  In `examples/forms`, declare them with `describePostgres` of `examples/forms/testing/postgres.ts`, which also creates the SaaS and the sample tenants in their PostgreSQL schemas.
  Declare tests that need statements outside a transaction to run on the pool, such as tests of transactions, with `describePooledPostgres` of `testing/postgres.ts` or `examples/forms/testing/postgres.ts`, which gives them a database without `test: true`.
- Leave the test database unchanged: create tables and data in `testTransaction` or in the seed of a test fixture of a database created with `test: true`, or, in a database without it, in a transaction that rolls them back or drops them, such as with `ON COMMIT DROP`, and close every fixture the test opens.
  In tests declared with `wrapTestWithCommits`, create tables and data in `prepare` or in the test itself.
  Do not start a separate PostgreSQL server, except in the tests of `startTemporaryPostgres`, which use the tools of `testing/temporary-postgres.ts`.
- Create an extension that a test needs, such as `vector` of pgvector, in its test transaction or the seed of its fixture, which roll it back, or in `prepare` of `wrapTestWithCommits`; the server of the tests has pgvector, as the image of the CI service does.
- Test the contract of a driver with `describeDriverContract` of `kern-db/testing`, which the test of each driver of `kern-db`, such as `packages/db/tests/postgres-js.test.ts`, calls, skipping it when `DATABASE_URL` is not set; keep in that file only the tests of what its client alone does.
  Write the tests of the contract with `node:assert/strict` and only the functions of `DriverContractRunner`: users run them with any supported test runner.
- Check a query plan by what its execution processes, such as sequential scans, rows read, runs of subqueries, and buffer blocks, rather than by a snapshot of the plan.
  Keep each table of its data within 30000 rows and the statistics target at its default, so that ANALYZE reads every row.
- Test concurrent transactions through connection-level state, such as `pg_backend_pid()` and transaction-local settings from `set_config(..., true)`, when they need no committed data.
  When they do, such as to wait for the lock of a row, declare the tests with `wrapTestWithCommits` of `describePostgres`, with `connectToDatabase` of `testing/postgres.ts` as its `connect`, so that each test commits in a database of its own.
