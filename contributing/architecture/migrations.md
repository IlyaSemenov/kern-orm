# Migrations

- **Migrator** (`packages/migrations/`): `kern-migrations` applies and rolls back histories of migrations.
  It is an official but replaceable migrator: `kern-db` and `kern-orm` know nothing of migrations, and another package must be able to implement migrations, their verification, and a command line with the public API of `kern-db` alone.
  It leaves to the application generating migrations from tables or by reading a database, and tables from the database, column types of migrations, commands that create, drop, or reset a database or rename migrations, callbacks around migrating, and a command that verifies a history ([decision](../decisions/migrations/migrator-scope.md)).
  Changes of functions, triggers, and views must be migrations of the history, rather than files applied again after migrating, so that applying the history applies each definition in its order ([decision](../decisions/migrations/migrator-scope.md)).
- A need of the migrator that the public API of `kern-db` and `kern-orm` does not cover becomes a general capability of their package, never access to its internals, such as `$database` and `$schemaName` of a `Db` ([schemas](schemas.md)) and the search path of a transaction level ([transactions](transactions.md#settings)).
- The migrator requires `kern-db` by a peer dependency.
  It imports nothing of `kern-orm`, also in types, and takes a `Db` by its members `$database` and `$schemaName`; `packages/db/tests/boundaries.test.ts` checks the imports of its sources.
- The migrator runs its transactions, sessions, scripts, and statements through the target database.
  It renders its own SQL text with `sqlText` and builds the statements that record and remove keys in the table of versions with `queryOn` from its own copy of `kern-db`, since the target may belong to a copy that rejects those fragments.
  It also uses `execute` to create the schema and table of versions and to read catalog rows and applied keys as text, which it can decode even when the target database rejects types from its copy of `kern-db/types`.
- The main entry point has no `node:*` imports, so that it bundles into an application: the migration format, histories, running, helpers, and the [comparison of the structures of databases](migrations/verification.md), which runs against production.
  The entry point `kern-migrations/cli` holds the [command line](migrations/command-line.md), and `kern-migrations/testing` the [verification of a history](migrations/verification.md), which import `node:*` modules.

## Compatibility

The migrator follows the [contract of package compatibility](compatibility.md), and relies on `execute`, `query`, `script`, `transaction`, `session`, `isInTransaction`, `isInTransactionBlock`, `lock`, `pollLock`, and `close` of the `Database` of `kern-db`, `$database` and `$schemaName` of a `Db` of `kern-orm`, `createDatabase`, `isDatabase`, `isDriver`, `queryOn`, `identifier`, `joinSql`, `literal`, `sql`, `sqlText`, and `unsafeSql` of `kern-db`, `isSqlFragment` and `maxIdentifierBytes` of `kern-db/builder`, and the types of their options and results that it uses, such as the `searchPath` option of transactions and sessions and the text values of `execute`.

## Migrations

- Migrations are fixed artifacts: they never import the tables, the custom types, or the database of the application, so that a migration does the same on every target and in every later version of the application.
- A migration is a step or a non-empty array of steps, plain values without runtime identity, which `defineMigration` only types.
  It is the default export of a module, or a value that a [history](#histories) takes directly.
  A module that does not export a migration rejects when it loads, rather than being recorded as applied.
- A step has `up` and `down`, each a SQL script, a function of the database of the migration, or `null`, and `irreversible: true` takes the place of `down` in a step that cannot be undone.
  It may also have either [changes outside a transaction](#changes-outside-a-transaction) or `adopt`, which [adopts an existing schema](migrations/adopting.md).
  An unknown property rejects before the migration runs, so the error of a misspelled one names it.
  Blank SQL text rejects too, so that a migration left blank is never recorded as applied.
  - Applying runs `up` of the steps in their order, unless it adopts the schema instead, and rolling back runs `down` in reverse order, so that a step that depends on an earlier one, such as a table using a type, is undone before it.
  - A step with `down: null` has nothing to undo, such as a change of data in a column that another step adds, and rolling back skips it.
  - Applying skips a step with `up: null`, such as one that on rollback deletes the rows that the schema before the migration rejects.
  - A step with `irreversible: true` makes its migration irreversible: `migrate` applies it, `rollback` and `redo` reject it by `requireReversible` before they change anything, and [`verifyMigrations`](migrations/verification.md#irreversible-migrations) applies it without rolling it back ([decision](../decisions/migrations/irreversible-steps.md)).
    A step with neither `down` nor `irreversible`, or with both, rejects when its migration loads, so that a forgotten `down` never leaves a rollback unchecked.
    The history of a library may come from an earlier version of the package, which accepts a step without `down` and without the mark.
    `migrate` applies such a step.
    `rollback` and `redo` reject it, since `requireReversible` tells an irreversible step by its missing `down`.
    `verifyMigrations` rejects it too, since it checks the loaded steps again.
- The database of a migration is `Pick<Database, "query" | "script" | "execute">` of the target: its statements run in the transaction of the migration, or, for a change outside a transaction, each in a transaction of its own on the connection of the session, and its unqualified names resolve in the target schema through the search path.
  It lacks the other members of `Database`, such as `close`, which a migration must not use.
  Its `query` and `script` are of the [database layer](../architecture.md#layers): their templates take the SQL fragments of `kern-db`, and `query` decodes rows by types, such as of `kern-db/types`.

### Changes outside a transaction

- `outsideTransaction` of a step has `up`, `down`, or both: the changes that a call outside a transaction block runs instead of `up` and `down` of the step, for statements that PostgreSQL rejects in a transaction block, such as `CREATE INDEX CONCURRENTLY`.
  A direction without a change there runs in a transaction, as the changes of other steps do.
  - Such a change sends each statement that PostgreSQL rejects in a transaction block in a call of its own, since PostgreSQL runs a script of several statements in one transaction.
- In a transaction block, the step runs `up` and `down`, so that every migration applies inside an enclosing transaction, such as one that creates a tenant, in a test transaction, and in the [verification](migrations/verification.md), whose option also checks the changes outside a transaction ([decision](../decisions/migrations/transactional-form.md)).
  So `outsideTransaction.up` requires a change in `up`, and `outsideTransaction.down` one in `down`, which the step runs in a transaction block.
  `up` and `down` must build the same objects, with the same names, as the changes outside a transaction, since later migrations rely on them whichever form ran.
- The migrator records no progress of the steps of a migration, so after a step fails outside a transaction, the changes of all the steps run again in the order of the direction, those of `down` from the last step ([decision](../decisions/migrations/outside-transaction-steps.md)).
  So in each direction that a migration runs, either all the steps that change something have a change outside a transaction, or none does; an irreversible migration runs only `up`.
- The migrator records the migration in a statement of its own after the change, so a change outside a transaction must be safe to run again: after it or a later step fails, and after all of them succeed but the record of their migration fails to change.

## Histories

- `defineMigrations` takes the migrations by key, or by path as `import.meta.glob` returns them, and options of the history: the name of its table of versions and the schemas that its search path lists after the target schema, such as the schema of extensions.
  - A function is the loader of a migration module, and another value is the migration itself, which lets a package define its migrations without a module for each and a chunk for each in a bundle.
  - `defineMigrations` checks the steps of a migration given as a value when it is called, as a helper checks its arguments, and the default export of a module when its loader runs; PostgreSQL checks SQL text only when the step runs.
    It rejects a value that is neither a loader nor a migration, such as an empty array.
- A key is the file name without directories and extension, of the form `<number>_<name>` without dots, and the number orders the history as an integer.
  A name that contains `/` is a path; another name is the key itself.
  `defineMigrations` rejects a key of another form and two keys of one number, such as `0002_create_user` and `2_create_tag`, or migrations of two branches that took one number.
- `defineMigrations` rejects a path of a file of [migration tests](migrations/verification.md) with a hint to exclude migration tests from the patterns of `import.meta.glob`, rather than skipping it: a bundler builds a chunk of every module that the patterns match, with its imports, such as the test runner.
- `baseline` of the options gives a baseline: a migration without a key that takes an empty target to the state of a key in one go, which the migrations up to that key otherwise build one by one, so that it replaces them, and `replaces`, the keys of those migrations, so that a call reads the keys without loading a module ([decision](../decisions/migrations/baseline-without-a-key.md)).
  It shortens a long history for a new schema and for the [verification](migrations/verification.md), and lets a project remove the modules of the replaced migrations.
  - `migration` of a baseline is the loader of its module or the baseline itself, as of a migration of the history.
  - `replaces` lists the last replaced keys in order without a gap, down to the last one, whose state the baseline builds: all of them at first, and fewer once the project removes keys from its start.
  - The history may keep the modules of the last replaced migrations, of all of them or of none, without a gap, such as `0098` and `0099` of 99, since calls apply and roll back migrations in order; every other key of the history must follow the last replaced key.
  - A project must remove a key from the start of `replaces`, and the module of a replaced migration, only once every target has applied it and no version of the application that lists it runs.
  - Squashing again replaces the module of the baseline and adds the keys up to the new state to `replaces`; the previous baseline has no key to keep.
  - `keys` of a history are the keys of the migrations that it loads, and `listHistoryKeys` (`src/history.ts`) gives them with the keys of `replaces` without modules, the keys of the history that calls compare with those of a target.
  - `defineMigrations` rejects `replaces` that is empty, has a key of another form, or is out of order, a key of the history up to the last replaced key that `replaces` lacks, a history that keeps replaced migrations other than the last ones, and a baseline that is neither a loader nor a migration.
  - The module of a baseline must not be named as a key, so that `new` does not take it for a migration, and the patterns of `import.meta.glob` must exclude it, unless it is outside the directory of the migrations.
  - A baseline must not have [changes outside a transaction](#changes-outside-a-transaction), and one that has them rejects when it loads, or when `defineMigrations` takes it as a value: it records the replaced keys in its transaction, so that a target never has a part of them.
- A call loads only the modules of the migrations it applies or rolls back, and that of the baseline only when it runs it, so that migrating a target that is up to date loads none.
  It loads them all before running any, so that a module that fails to load changes nothing.
- The cache of loaded modules is that of the runtime, so histories with the same keys never share migrations.
- Migrations of a history rely on the search path and do not name the target schema, so that one history applies to any schema, such as the schema of each tenant.

## Targets

- A target is a database and a PostgreSQL schema: a `Db` of `kern-orm`, which gives both, or a `Database` of `kern-db`, so that a project without the ORM, such as one that queries the database with `kern-db` alone, runs its migrations.
  A target is typed by the members `$database` and `$schemaName` of a `Db`, so that checking a `Db` against it compares no queries.
- A target may be a `Driver` of `kern-db` instead, such as of a package that takes the driver of the application, which has no `Database` of its own to pass.
  A call creates a database over the driver and never closes it, since closing a database closes its driver, which belongs to the application; its statements run outside the transactions of any database of the application.
  The database belongs to the copy of `kern-db` of the migrator, so a migration of such a target that uses types or SQL fragments in its queries requires the application to share that copy: a database rejects those of another copy.
- `getTargetDatabase`, public for packages that run statements of their own on a target, returns the database of a `Db`, a `Database` itself, or a new database over a `Driver` on each call, which its caller must not close.
- `migrate`, `rollback`, `redo`, `getMigrationStatus`, `verifyMigrations`, and `describeStructure` check their target before their other arguments, and reject a value that is not a target, such as a client of PostgreSQL, with `TypeError`.
  The command line parses its arguments first and checks the target only for the commands that use the database.
- After the target, these functions check their other arguments before they send any statement, by the [conventions of argument checks](../conventions/argument-checks.md).
  The following checks throw `TypeError`:
  - `checkOptions` (`src/options.ts`) rejects an unknown option, such as a misspelled `schemaName`, which would otherwise run the call on another schema.
    `defineMigrations`, `baseline` of its options, `checkStructure`, `runMigrationCli`, and its `listModule` reject one too.
  - `schemaName` must be a non-empty string, so that a package that passes an option of its own as `schemaName` needs no check of it, and `count` a positive integer, or `"all"` for `rollback`.
  - `checkMigrationHistory` (`src/history.ts`) rejects a value that is not a history, such as an object of migrations that was not passed to `defineMigrations`; the command `new`, which has no target to check, rejects it too, before it writes a file.
    The check is structural because a library may supply a history from another copy or an earlier version of the package.
- `isMigrationTarget` recognizes a target using `isDatabase` and `isDriver` of `kern-db`, and a `Db` by a `$database` that `isDatabase` accepts and the presence of `$schemaName`, which it does not read.
  A call takes a target that `isDatabase` or `isDriver` accepts for a database or a driver before it looks for a `Db`, since the contracts of a database and a driver do not reserve the members of a `Db`.
- The `schemaName` option of a call overrides the PostgreSQL schema of the target, such as the schema of a tenant that is being created, which no context names yet.
- A call resolves the PostgreSQL schema once, at its start, calling the function of `schemaName` of a `Db` at most once; without one, the target is `current_schema()`, and a call rejects when it is `NULL`.

## Migrator components

- [Applying and rolling back](migrations/applying.md): how `migrate`, `rollback`, `redo`, and `getMigrationStatus` read and record the table of versions, lock a target, run in a transaction block or a session, and apply or undo a baseline.
- [Adopting a schema of another migrator](migrations/adopting.md): how `migrate` checks a schema that another migrator built against the steps of `adoptOrCreate`.
- [Helpers](migrations/helpers.md): the rules that the built-in helpers and the helpers of a project follow, and the helpers of each kind of database object.
- [Command line](migrations/command-line.md): the commands of `runMigrationCli` and the modules that `new` writes.
- [Verification](migrations/verification.md): how `verifyMigrations` checks a history in a temporary schema, the structure that it compares, `describeStructure` and `checkStructure`, which compare databases, and migration tests.
