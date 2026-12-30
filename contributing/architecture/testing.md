# Testing

- **Test helpers** (`testing/test-helpers.ts`, exported from `kern-db/testing`): test transactions and test fixtures of a database created with `test: true`, created once per project with the `before` and `after` hooks of a test runner.
  `openTestFixture` opens a test fixture without the hooks, such as in a server that runs browser tests.
  They run through the transaction coordinator of the database, which they find by the object of the database, so they require the database that `createDatabase` created rather than a copy of it ([transactions](transactions.md)).
  The coordinator keeps its [test fixtures](#test-fixtures) in a fixture stack (`transaction/test-levels/fixture-stack.ts`), and opens its [open test transactions](#open-test-transactions) in `transaction/test-levels/open-test-transaction.ts`.
  The modules of the levels of the test helpers, which only a database created for tests uses, such as their abort signals and their turns, are in `transaction/test-levels/`.
- **Tests that commit** (`testing/database-copies.ts`, through `createTestHelpers`): `wrapTestWithCommits` runs each test in a [copy of the database](#copies-of-the-database), which `testing/temporary-database.ts` creates and drops.
- **Temporary PostgreSQL** (`testing/temporary-postgres.ts`, exported from `kern-db/testing`): `startTemporaryPostgres` starts an [empty server](#temporary-postgresql) for a test run without a configured test database.
- **Lock waits** (`testing/lock-wait.ts`, exported from `kern-db/testing`): `waitForLock` and `waitForLockedStatement` poll an observer, any target with `execute`, until a backend waits for a lock, and reject after a timeout.
  They read the locks with `pg_blocking_pids`, which reads the current lock state even inside a transaction, and `waitForLockedStatement` clears the snapshot of `pg_stat_activity` before each check, which a transaction keeps from its first read.
- **Plans of statements** (`testing/explain.ts`, exported from `kern-db/testing`): `explainStatement` prepares a statement under the `plan_cache_mode` of the generic or the custom plan and executes it once with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ([decision](../decisions/testing/plans-of-prepared-statements.md)).
  - It writes the parameters as literals of `literal` in the arguments of `EXECUTE`, which takes no parameter references, and declares each as `pg_catalog.unknown` in `PREPARE`, which a type of a temporary table cannot take the place of, so that their types come from the text and a parameter that the text does not use is rejected, as from a driver.
  - It runs in a transaction of its `Database`, a nested one inside a transaction, and always rolls it back to undo the row changes of the statement and the setting ([decision](../decisions/testing/explaining-in-a-transaction-of-a-database.md)).
  - The execution runs in a nested transaction, so that the transaction stays usable when it fails, and the prepared statement, which a rollback keeps, is deallocated on its connection.
  - The name of the prepared statement has a random suffix, so that it collides with no prepared statement of a driver or of another call.
    A level that ends before the deallocation, such as a test transaction aborted by its signal, leaves the prepared statement on its connection until the connection closes.
  - A rollback that fails rejects with its error rather than with the error that requested it.
  - It rejects a statement that PostgreSQL runs as several plans or none, such as with a rule of a table, whose other plans a check of one plan would miss.
  - It derives the times and the buffer blocks from the one execution, since a second execution of a statement that changes data, such as a claim, sees the changes of the first in the same transaction.
- **Subscription recorder** (`testing/subscription-recorder.ts`, exported from `kern-db/testing`): `createSubscriptionRecorder` gives handlers of `listen` that record their calls and `until`, which checks a condition after each call and rejects after a timeout with the recorded calls; the tests of the contract of `listen` and of the drivers use it too.
- **Test runners**: the test helpers support `bun:test` on Bun, and `node:test` and Vitest on Node.js.
  Scenarios of each runner (`packages/db/tests/runner/`), run in a subprocess, check its timeouts and hooks with the recording driver, and those of `node:test` and Vitest also check the abort signal of a test in PostgreSQL.
  All run on the sources: Bun and Vitest resolve the packages by `paths`, and Node.js loads `packages/db/testing/node-sources.ts`, whose module hooks resolve and compile them.
- **Test harness** (`testing/` of the repository): the private workspace `@kern-orm/test-harness`, which holds the helpers of PostgreSQL, the recording driver, and `getThrownError` that the tests of the packages share: `describePostgres` and `describePooledPostgres` give a block of tests a `Database` in PostgreSQL at `DATABASE_URL`.
  It is not published; the tests import it by name, so that no workspace imports a module of another by a relative path.

## Package tests

Each published package has a package test, `packages/*/tests/package/consumer.package-test.ts`, which checks the package as its users install it.
With [npm-consumer](https://github.com/IlyaSemenov/npm-consumer), it packs the built package and installs the tarball in a temporary consumer project outside the workspace, without the `paths` of the repository.
The consumer links the other packages that it needs from the installation of the workspace, including the builds of the packages of the repository.
So the test needs no network, and no package published first.
npm-consumer rejects a linked package whose version does not satisfy the range that the packed package declares.

The test of each package checks what its build, manifest, and entry points can break:

- **Declarations**: the consumer emits the declarations of the fixtures, whose exports have inferred types, and checks the emitted declarations, so that a type that no entry point exports fails.
  The consumers of `@kern-orm/orchid-interop` emit only the declarations of the codecs, and type-check the other fixtures, since Orchid ORM declares types that the declaration of a table cannot name.
  Library checking stays enabled; a test names the dependencies whose own declarations have errors, such as Orchid ORM, Knex, and `postgres`.
- **Packages of tables and helpers**: a fixture of `kern-orm` is built into `node_modules` of the consumer as a package that exports tables, a schema, and helpers, so an application sees only its emitted declarations.
  The application includes the schema in two schemas with relations of their own over one database, and applies the helpers in queries, in relations, and around an update.
  The package is built with each version of TypeScript, and the application emits its declarations against it with both.
  - A separate test builds the package with the published `kern-orm` 1.0.0 and TypeScript 7, while the application uses the version under test, since [declarations emitted by an earlier 1.x](compatibility.md#rules-of-1x) must keep working.
    If the application fails to type-check only in this test, check for a breaking change before updating the fixture.
    The modules of the package, in `forms-with-kern-orm-1.0/`, use only the API of 1.0.0; test the declarations of a later API in the other fixtures.
  - The development dependency `kern-orm-1.0` of `kern-orm` names the published archive by its URL, since Bun links `npm:kern-orm@1.0.0` to the package of the workspace while its version fits.
- **Entry points**: modules that import only some entry points of `kern-orm` or `kern-db`, such as only `kern-orm/types`, are each checked in a separate program, since a module of another entry point in the program would name the types that the entry point fails to export or to load from the [internal entry point](compatibility.md#public-and-internal-types).
- **Hidden dependencies**: the consumer of `kern-orm` cannot import `kern-db`, as in a strict layout such as of pnpm, so its declarations name the types of `kern-db` only through the entry points of `kern-orm`.
  Another consumer requires `kern-db` too, and checks that both packages share its types.
  A third one, where `kern-db` resolves as with npm, emits the declarations of the entry points with both versions of TypeScript and checks that they do not name `kern-db`.
- **Optional peer dependencies**: the consumer of `kern-db` installs neither `pg` nor the types of Node.js and Bun.
- **Minimum TypeScript**: the main fixtures of each package are also checked with the minimum version, which emits declarations only for `kern-orm`, `kern-db`, `@kern-orm/pagination`, and `@kern-orm/reorder`.
  The checks of separate entry points without a resolvable `kern-db`, of the Bun SQL driver, of the ES2022 library, and of `strictNullChecks` alone or disabled use only the pinned version.
- **Runtimes**: the fixtures run on Node.js; one fixture of each of `kern-orm`, `kern-db`, and `kern-migrations` also runs on Bun, and that of the driver for Bun SQL runs only there.
  The fixtures of the adapters and of migrations share real transactions in PostgreSQL at `DATABASE_URL`.
- **Bundling**: Rolldown drops unused types, query functions, and execution code from a consumer of `kern-orm` that only compiles queries, and cursor pagination from a consumer of numbered pages.

## Test transactions

- Test transactions reuse the ambient transaction coordinator and always roll back.
  A test transaction runs a callback in a context created on each call, so every run and retry of a test gets its own level.
  A test wraps its body, or a Vitest `aroundEach` hook wraps the test with its other hooks, since test runners do not carry the async context of an ordinary hook into the test, also `bun:test`, whose `beforeEach` loses even a context entered with `enterWith`.
- `wrapTest` wraps the `test` of a runner in a proxy that runs every function argument in a test transaction, also of the modifiers that its properties and calls return, such as `test.skip` and `test.each(table)`.
  It calls a modifier with the object it was read from, since the modifiers of `bun:test` reject another `this`.
  The wrapper declares only a rest parameter, so its length is zero and `bun:test` passes it no `done` callback.
  Runners take the location of a test from the caller of `test`, so they report the location of a test declared through the proxy inside kern-db, while the stack of its error points to the test.
  Vitest reads the fixtures of `test.extend` from the source of the test function, which the wrapper hides, so Vitest runs test transactions through `aroundEach` instead.
- A test transaction and a test fixture take an [isolation level](transactions.md#isolation), which the transactions of code under test nested in them must match.
- The levels of the test helpers that code runs in, a test transaction outside a transaction of code under test, the seed of a test fixture, and an [open test transaction](#open-test-transactions), emulate the pool for that code: its statements and nested levels take turns on their connection, as [levels](transactions.md#levels) describe ([decision](../decisions/transactions/test-levels-that-take-turns.md)).
  - A statement or a script outside a transaction runs as a nested level of its own, whose savepoint is released when it succeeds and rolled back when it fails, so that a failed statement undoes only itself, as outside a transaction in production; PostgreSQL rejects in it a statement that changes the transaction itself, such as `SET TRANSACTION ISOLATION LEVEL`.
  - It is sent right behind its `SAVEPOINT` when its turn is free, so that a statement that the code has called runs before a rollback of the level, as on a connection of its own.
  - A nested level, such as of `transaction` or of a nested test transaction, holds the turn from before its `SAVEPOINT` until its cleanup completes; a nested test transaction aborted while it waits for its turn rejects at once and sends nothing.
  - The [callbacks after the commit](transactions.md#callbacks-after-the-commit) of a transaction of code under test run after its turn, so the level does not wait for those of a transaction that its callback did not await, as for other later code.
  - When its callback resolves, the level ends after the statements and nested levels that the callback started; an abort of its signal while it waits ends it at once.
    When its callback rejects, the level ends at once, since the code that awaits it may be what those nested levels wait for.
  - A client may refuse a `SAVEPOINT` without sending it and still send the statement behind it, which then runs in the level itself, so a failed `SAVEPOINT` of a statement leaves the level able only to roll back.
- A database created for tests rejects every statement and transaction outside a test transaction or the seed of a test fixture instead of running them on the pool.
  It rejects a [session](transactions.md#sessions) there too, since none of its statements can run outside a transaction.
  Only in a test that commits do they run, in a [copy of the database](#copies-of-the-database).
- Late code of a timed-out test never runs in the transaction of another test, but it keeps running in its own level until that level ends, is aborted, or, in a fixture, is preempted.
- The level of a test, and the copy of a [test that commits](#copies-of-the-database), must be found by the async context alone, so that `AsyncLocalStorage.snapshot()` restores the context of a test in a request handler: the guides run the handlers of a server in the process of the tests this way ([decision](../decisions/testing/in-process-server.md)).
  `packages/db/tests/runner/server-tests.ts` checks that recipe with `bun:test` and `node:test`; change the recipe and its tests together.
- A test transaction takes the abort signal of its test, such as `t.signal` of `node:test` or the signal of the test context of Vitest.
  `bun:test` has no signal for each test: `wrapTest` aborts its own signal in `onTestFinished` of the hooks, which `bun:test` runs after each attempt of a test, also once it times out, and resolves the test instead of rejecting once the runner has finished it, since `bun:test` reports a later rejection as an error between tests.
  Without that hook, `wrapTest` passes the signal of the test context, the first argument of a test function with an `AbortSignal` as its `signal`, except for a test reached through `each`, whose arguments are a row of its table; without either, a test relies on preemption.
  - Aborted while it waits for its turn in the fixture stack or for a connection, it rejects at once and never calls its callback: its change of the stack starts nothing, so it never preempts the active level, and a connection acquired after the abort returns to the pool.
  - Aborted while it preempts the active level of its fixture, it rejects once the preemption ends, without starting its level.
  - Aborted while its `BEGIN` or `SAVEPOINT` runs, its level ends once the statement completes, without calling its callback.
  - Aborted while its callback runs, its level stops accepting statements at once and ends without waiting for the callback, as closing a fixture does with its seed; the late rejection of the callback stays handled.
  - It rejects with the reason of the signal, once its level ends if it started one; a failure to start or end its level after the abort suppresses the reason in a `SuppressedError`.
  - An abort after the callback settles does nothing, unless the level still waits for the statements and nested levels that the callback started: the level stops listening to the signal once it has nothing left to wait for, since `node:test` aborts the signal after every test.
- A statement already sent by a level that ends, whether by an abort, a preemption, or the closing of a fixture, completes before the rollback and delays the next level until then; `statement_timeout` of the connection bounds it.
  kern-db does not cancel it: a [cancel request](https://www.postgresql.org/docs/current/protocol-flow.html#PROTOCOL-FLOW-CANCELING-REQUESTS) interrupts whatever the backend runs when it arrives, such as the rollback or a statement of the next test, and gives no reply on whether it did.

## Copies of the database

- A test of `wrapTestWithCommits` runs in a PostgreSQL database of its own, a copy of a template that `prepare` of the application fills ([decision](../decisions/testing/temporary-databases.md)).
- A `Database` created with `test: true` passes its operations to the coordinator of the copy of the current async context, so that code under test which imports the database, or a `Db` bound to it, runs in the copy without being told; a `Database` created without `test: true` has no copies and skips the lookup on every statement.
  The coordinator of a copy is one without `test`, over the driver that `connect` of the application creates, with the handlers of statements, of failed releases, and of errors of callbacks after the commit of the database.
  `prepare` runs the same way in the template, so that it applies migrations through the same `Db`.
- `testTransaction`, `openTestTransaction`, `run` of an open test transaction, and the fixtures reject in a copy, since their levels are of the database itself and would not hold the statements of the test.
  So does `externalTransaction`, whose connection is not of the copy.
  The other way around, a copy inside a test transaction works, such as under `aroundEach` of Vitest: the test transaction stays empty.
- The driver of the database creates and drops the databases on its pool, so it needs a free connection besides that of an open fixture.
- `getCommitTestDriver` finds the driver by the coordinator of the current copy, so it works in the tests of every wrapper of the database, and throws in `prepare`, whose database the tests do not see.
- Each call of `wrapTestWithCommits` has a template of its own, which its first test creates, so that test files without such tests do not pay for it, and a failure of `prepare` rejects each test without another attempt.
  The `after` hook, registered by the call, or closing the database, whichever comes first, ends the preparation and the tests that still run, since they may never settle, and drops the copies and the template.
  A later test prepares the template again: a module imported by the test files of `bun:test` rather than preloaded registers its `after` hook for the first of them only.
- Before `prepare` and each test, the driver returned by `connect` must report the name of the database created for it.
  Client settings can override that name and redirect commits to another database: node-postgres reads the database from `connectionString`, and Bun SQL reads `PGDATABASE`, which can change between tests.
- The template is created from `template0`, since `template1`, the default of PostgreSQL, may hold objects of the server.
- A test that passes closes its copy as a database closes, after the statements and transactions that it started, and then drops it.
  When it fails or its signal aborts, also while its copy closes, the copy is dropped at once by `DROP DATABASE ... WITH (FORCE)`, since its transactions may wait for each other or for the ended test forever; the closing of its driver is not awaited then.
  A test aborted during `prepare` rejects at once and leaves the preparation to the other tests.
  A failure to drop the copy suppresses the error of the test in a `SuppressedError`.
  Closing retries failed drops, and rejects when one fails again, since a test that has ended after a timeout reports nothing.
  The signal is that of the [test transactions](#test-transactions) of `wrapTest`.

## Temporary PostgreSQL

- A detached shell process owns the server from the creation of its directory to the deletion of its files: it runs `initdb`, starts the server, waits for the end of its standard input, and stops the server ([decision](../decisions/testing/stopping-a-temporary-postgres.md)).
  The test process holds the other end of the pipe, which the operating system closes however the process ends, so the steps also end in order when the process is killed during the start.
  `stop` closes the pipe too, so there is one path of cleanup.
- The shell process ignores the signals that end a test run, and runs in a session of its own.
  It must hold no output of the test process, which would keep a reader of that output waiting.
- The shell process and its pipes do not keep the test process running, and a set of the module holds the child, whose garbage collection would close the pipe.
- After an attempt to start the server, its files are deleted only once `pg_ctl status` reports that no server runs, since `pg_ctl start` may fail and leave one, and a failed check tells nothing.
  When repeated stops do not reach that, the files stay and `stop` rejects with their directory.
- The server accepts connections only through a Unix socket in its data directory, which other users cannot open, so servers started at once share no port, and connections need no password.
- The server programs get no `PG*` variables, and the URL names the port and the SSL mode besides the usual parts, since clients read what it omits from the variables, such as `PGPORT` and `PGSSLMODE`.
  Bun SQL still takes `PGDATABASE` over the database of any URL.
  The URL does not repeat the database as a parameter, since postgres.js would take it over the `database` option that `connect` of `wrapTestWithCommits` passes.

## Test fixtures

- Test fixtures of a database created for tests form a stack of outer levels for serial tests, such as migrations for a whole test run and data of one test file: the first fixture is a transaction on a reserved connection, and each next one is a savepoint in the innermost one.
  A fixture has no context of its own.
- While a fixture is open, a test transaction started outside any transaction runs as a savepoint in the innermost fixture, so tests need no access to fixtures.
  Creating a fixture runs its seed callback in a savepoint that is released, so its changes stay in the fixture; a fixture whose seed fails rolls back and closes.
  Creating and closing a fixture are allowed only outside any transaction context, so late code of a finished level cannot reach a fixture, and a seed cannot wait for a change of the stack queued behind it.
- A fixture runs one nested level at a time, a test transaction or the next fixture; a new one preempts the active one.
  The preempted level closes at once, so its later statements fail, its statements already sent complete, and its savepoint rolls back and is released before the new level starts.
  All changes of the fixture stack, such as choosing the parent of a new level, creating, and closing a fixture, run one after another in one queue of the database.
  A failed rollback poisons the fixture, which then rejects new levels; closing it still rolls back.
  Preemption cannot tell a timed-out test from a concurrent one, so a concurrent test of the same fixture fails instead of sharing it.
- Closing a test fixture rolls back all levels nested in it, innermost first, and then the fixture itself, as one change of the fixture stack; the closed fixtures leave the stack even if their cleanup fails.
  The closing call reports every cleanup failure of the cascade, and the first fixture releases its connection once.
  A failed release of that connection rejects neither the closing nor an opening, and goes to the handler of [failed releases](transactions.md#levels), as for a transaction.
- Closing an already closed fixture, including one closed with an enclosing fixture, does nothing; `close` and async disposal behave the same.
- `useTestFixture` opens its fixture in a `before` hook and closes it in an `after` hook, since the body of a `describe` block runs synchronously while the runner collects tests.
- Closing a fixture that is still opening does not wait for its seed, which may never settle: the opening rejects, the fixture and the level of its seed roll back as when a fixture closes, and a later scope opens its own fixture once the rollback completes.
  The closing reports every failure of an opening that ends after it is requested, such as a failed `BEGIN`, a rejected seed, or a failed rollback; the `before` hook of `useTestFixture` ignores the rejection of an opening that its `after` hook has already closed.
- Closing an open fixture first closes the fixtures opening in it, since `node:test` runs the `after` hook of a preload module before the one of a test file, and a seed that never settles would hold the queue of the fixture stack.
  A fixture started after a closing of an open fixture is requested opens outside of the closed fixture, so a repeated closing of the closed fixture or a closing of a fixture nested in it leaves the new fixture open.
- The `data` of a fixture throws while the fixture is not open, including after an enclosing fixture closes it.

## Open test transactions

- `openTestTransaction` opens a test level without a callback, which the callbacks of `run`, such as the requests of one browser test to a server, share until it closes.
  In the innermost fixture, it is a nested level that preempts the active level of the fixture and that a later level preempts, as a test transaction; without a fixture, it is a transaction on a connection of its own, which closing the database rolls back ([lifecycle](transactions.md#lifecycle)).
  Like a test transaction, it does not count for `isInTransaction`, and the statements and nested levels of its callbacks take turns on its connection as those of a [test transaction](#test-transactions) do.
- `run` calls its callback in the context of the level, and rejects without calling it once the level is closed, and in the context of another level, where a transaction of the test transaction would wait for the turn that it holds itself; in the context of the level, it calls the callback as it is.
- `isOpen` is false from the moment the level starts to end, whoever ends it, such as a later level that preempts it, so that a server tells a request of an ended test apart from a failure of `run`.
- Closing it, preempting it, or closing its fixture ends it as any level ends: it stops accepting statements at once, its active nested level ends first, and a statement already sent completes before the rollback.
  The waiters of the turns take them at once and reject without sending anything, and late statements of its callbacks fail and never run in another level or on the pool.
  A repeated `close` returns the first closing.
