# Migrations

- **Migrator** (`packages/migrations/`): `kern-migrations` applies and rolls back histories of migrations.
  It is an official but replaceable migrator: `kern-db` and `kern-orm` know nothing of migrations, and another package must be able to implement migrations, their verification, and a command line with the public API of `kern-db` alone.
  It leaves to the application generating migrations from tables and tables from the database, column types of migrations, commands that create, drop, or reset a database or rename migrations, callbacks around migrating, and a command that verifies a history ([decision](../decisions/migrations/migrator-scope.md)).
  Changes of functions, triggers, and views must be migrations of the history, rather than files applied again after migrating, so that applying the history applies each definition in its order ([decision](../decisions/migrations/migrator-scope.md)).
- A need of the migrator that the public API of `kern-db` and `kern-orm` does not cover becomes a general capability of their package, never access to its internals, such as `$database` and `$schemaName` of a `Db` ([schemas](schemas.md)) and the search path of a transaction level ([transactions](transactions.md#settings)).
- The migrator requires `kern-db` by a peer dependency.
  It imports nothing of `kern-orm`, also in types, and takes a `Db` by its members `$database` and `$schemaName`; `packages/db/tests/boundaries.test.ts` checks the imports of its sources.
- The migrator runs its transactions, sessions, scripts, and statements through the target database.
  It renders its own SQL text with `sqlText` and builds the statements that record and remove keys in the table of versions with `queryOn` from its own copy of `kern-db`, since the target may belong to a copy that rejects those fragments.
  It also uses `execute` to create the schema and table of versions and to read catalog rows and applied keys as text, which it can decode even when the target database rejects types from its copy of `kern-db/types`.
- The main entry point has no `node:*` imports, so that it bundles into an application: the migration format, histories, running, and helpers.
  The entry point `kern-migrations/cli` holds the [command line](#command-line), and `kern-migrations/testing` the [verification](#verification), which import `node:*` modules.

## Compatibility

The migrator follows the [contract of package compatibility](compatibility.md), and relies on `execute`, `query`, `script`, `transaction`, `session`, `isInTransactionBlock`, `lock`, `pollLock`, and `close` of the `Database` of `kern-db`, `$database` and `$schemaName` of a `Db` of `kern-orm`, `createDatabase`, `isDatabase`, `isDriver`, `queryOn`, `identifier`, `joinSql`, `literal`, `sql`, `sqlText`, and `unsafeSql` of `kern-db`, the class `SqlFragment` of `kern-db/builder`, and the types of their options and results that it uses, such as the `searchPath` option of transactions and sessions and the text values of `execute`.

## Migrations

- Migrations are fixed artifacts: they never import the tables, the custom types, or the database of the application, so that a migration does the same on every target and in every later version of the application.
- A migration is a step or a non-empty array of steps, plain values without runtime identity, which `defineMigration` only types.
  It is the default export of a module, or a value that a [history](#histories) takes directly.
  A module that does not export a migration rejects when it loads, rather than being recorded as applied.
- A step has `up`, an optional `down`, and optional [changes outside a transaction](#changes-outside-a-transaction), each change a SQL script or a function of the database of the migration, and no other properties, so that a misspelled `down` rejects before the migration runs instead of doing nothing on rollback.
  Blank SQL text rejects too, so that a migration left blank is never recorded as applied.
  - Applying runs `up` of the steps in their order, and rolling back runs `down` in reverse order, so that a step that depends on an earlier one, such as a table using a type, is undone before it.
  - A step without `down` does nothing on rollback, such as a change of data that cannot be undone.
- The database of a migration is `Pick<Database, "query" | "script" | "execute">` of the target: its statements run in the transaction of the migration, or, for a change outside a transaction, each in a transaction of its own on the connection of the session, and its unqualified names resolve in the target schema through the search path.
  It lacks the other members of `Database`, such as `close`, which a migration must not use.
  Its `query` and `script` are of the [database layer](../architecture.md#layers): their templates take the SQL fragments of `kern-db`, and `query` decodes rows by types, such as of `kern-db/types`.

### Changes outside a transaction

- `outsideTransaction` of a step has `up`, `down`, or both: the changes that a call outside a transaction block runs instead of `up` and `down` of the step, for statements that PostgreSQL rejects in a transaction block, such as `CREATE INDEX CONCURRENTLY`.
  A direction without a change there runs in a transaction, as the changes of other steps do.
  - Such a change sends each statement that PostgreSQL rejects in a transaction block in a call of its own, since PostgreSQL runs a script of several statements in one transaction.
- In a transaction block, the step runs `up` and `down`, so that every migration applies inside an enclosing transaction, such as one that creates a tenant, in a test transaction, and in the [verification](#verification) ([decision](../decisions/migrations/transactional-form.md)).
  So the step requires `up` as every step does, and `outsideTransaction.down` requires `down`, which undoes the step in a transaction block.
  `up` and `down` must build the same objects, with the same names, as the changes outside a transaction, since later migrations rely on them whichever form ran.
- A step with `outsideTransaction` must be the only step of its migration, and the migrator records no progress of the steps of a migration ([decision](../decisions/migrations/outside-transaction-step.md)).
- The migrator records the migration in a statement of its own after the change, so a change outside a transaction must be safe to run again: after it fails, and after it succeeds but the record of its migration fails to change.

## Histories

- `defineMigrations` takes the migrations by key, or by path as `import.meta.glob` returns them, and options of the history: the name of its table of versions and the schemas that its search path lists after the target schema, such as the schema of extensions.
  - A function is the loader of a migration module, and another value is the migration itself, which lets a package define its migrations without a module for each and a chunk for each in a bundle.
  - `defineMigrations` checks the steps of a migration given as a value when it is called, as a helper checks its arguments, and the default export of a module when its loader runs; PostgreSQL checks SQL text only when the step runs.
    It rejects a value that is neither a loader nor a migration, such as an empty array.
- A key is the file name without directories and extension, of the form `<number>_<name>` without dots, and the number orders the history as an integer.
  A name that contains `/` is a path; another name is the key itself.
  `defineMigrations` rejects a key of another form and two keys of one number, such as `0002_create_user` and `2_create_tag`, or migrations of two branches that took one number.
- `defineMigrations` rejects a path of a file of [migration tests](#verification) with a hint to exclude migration tests from the patterns of `import.meta.glob`, rather than skipping it: a bundler builds a chunk of every module that the patterns match, with its imports, such as the test runner.
- `baseline` of the options gives a baseline: a migration without a key that takes an empty target to the state of a key in one go, which the migrations up to that key otherwise build one by one, so that it replaces them, and `replaces`, the keys of those migrations, so that a call reads the keys without loading a module ([decision](../decisions/migrations/baseline-without-a-key.md)).
  It shortens a long history for a new schema and for the [verification](#verification), and lets a project remove the modules of the replaced migrations.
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
- `migrate`, `rollback`, `redo`, `getMigrationStatus`, and `verifyMigrations` check their target before their other arguments, and reject a value that is not a target, such as a client of PostgreSQL, with `TypeError`.
  The command line parses its arguments first and checks the target only for the commands that use the database.
- After the target, before any statement, `migrate`, `rollback`, `redo`, and `getMigrationStatus` reject with `TypeError` a `schemaName` that is not a non-empty string, so that a package that passes an option of its own as `schemaName` needs no check of it.
  `migrate`, `rollback`, and `redo` reject the same way a `count` that is not a positive integer, except `"all"` for `rollback`.
- `isMigrationTarget` recognizes a target using `isDatabase` and `isDriver` of `kern-db`, and a `Db` by a `$database` that `isDatabase` accepts and the presence of `$schemaName`, which it does not read.
  A call takes a target that `isDatabase` or `isDriver` accepts for a database or a driver before it looks for a `Db`, since the contracts of a database and a driver do not reserve the members of a `Db`.
- The `schemaName` option of a call overrides the PostgreSQL schema of the target, such as the schema of a tenant that is being created, which no context names yet.
- A call resolves the PostgreSQL schema once, at its start, calling the function of `schemaName` of a `Db` at most once; without one, the target is `current_schema()`, and a call rejects when it is `NULL`.

## Applying and rolling back

- Each target keeps its state in its table of versions in the target schema, `kern_migration` by default, with columns `key` and `applied_at`: the keys whose changes its schema has, each with the time when it was recorded, rather than a log of the migrations that ran on it.
  - It keeps every key of the state rather than the last one: the keys tell a state of this history from a state of another one with the same last number, such as after a migration merged with a number before an applied one, or on the database of a developer who applied the migrations of another branch ([decision](../decisions/migrations/every-key-of-the-state.md)).
  - A [baseline](#histories) has no row of its own: a target is in the state of the last replaced key, whichever built it.
- Histories with different tables of versions apply to one target independently, such as the history of a package beside that of the application: a call reads and records only the table of its history, so the keys of another history, including those of the same numbers, are neither applied nor unknown to it.
  `verifyMigrations` checks a history in a schema of its own, without the objects of another history.
- Every call first resolves the target schema and checks that it and its table of versions exist, then reads the table only when it exists, since a statement on a missing table would fail and abort an enclosing transaction.
  It checks them with a query of `pg_catalog` rather than with `to_regclass` and `to_regnamespace`, whose lookups in the catalog cache of the connection miss a schema that another transaction committed while this one waited for the lock of the target.
  It rejects a target schema or a table of versions whose name is longer than `max_identifier_length` bytes before changing anything, since PostgreSQL truncates such a name, and the check would miss what the migrator created under it.
- `migrate` applies the pending migrations of a target, or the first `count` of them, records their keys, and resolves to the keys that it recorded.
- `migrate` returns after the first read when nothing is pending, so that migrating a tenant that is up to date at the first access of each process costs two statements outside a transaction.
  Otherwise, it locks the target with the [advisory lock](transactions.md#locks) of the quoted, qualified name of its table of versions, such as `"tenant"."kern_migration"`, which `sqlText` of `identifier` renders; the key must keep its bytes across releases, so that migrators of different releases contend on one lock of a target.
  It then reads the versions again, and applies those still pending, so that processes that migrate a target at once apply each migration once.
- The lock belongs to the table of versions, so that different targets, such as tenants, and histories of one target migrate at once.
- In a transaction block, where `isInTransactionBlock` of the `Database` is `true`, such as inside a transaction that creates a tenant with its schema, a test transaction, the seed of a test fixture, or an [external transaction](transactions.md#external-transactions) of another library, a call runs as a nested level that takes the lock with `lock`, and every migration runs `up` and `down` of its steps, so that its changes commit or roll back with the enclosing transaction.
- Outside one, a call runs in a [session](transactions.md#sessions), also without a migration that has changes outside a transaction, since it learns of them only from the migrations that it loads under the lock:
  - The session takes the lock with `pollLock`, since a transaction that waits for the lock with `lock` keeps a snapshot, which `CREATE INDEX CONCURRENTLY` of the session that holds the lock waits for ([decision](../decisions/migrations/polling-for-the-lock.md)).
  - Under the lock, it reads the versions again, chooses the migrations, loads them, and only then tells which run outside a transaction, since another process may change the applied migrations before the lock.
  - A migration with a change of its direction outside a transaction runs it alone, and the migrator records the migration after it in a statement of its own.
    The other migrations between such migrations run in one transaction of the session with their records, so that a call without such migrations runs in one transaction.
- A call inside a session outside its transactions rejects, since `session` rejects there; the migrator does not join that session, whose lock would last until the session ends, such as for the whole life of a worker.
- Outside a transaction block, the first read runs on the pool, and the read under the lock in the session outside its transactions, each statement in a transaction of its own with a new snapshot, so that both see what other processes have committed, whatever the default isolation level of the database.
- The transactions of a call in a session run at `READ COMMITTED`, whatever the default isolation level of the database, since creating the target schema and `createExtension` check again under a lock what another transaction has committed meanwhile, which the snapshot of a transaction at `REPEATABLE READ` or `SERIALIZABLE` misses.
- In a transaction block, the first read and the read under the lock come from the snapshots of the transaction, whose isolation level the call keeps:
  - At `REPEATABLE READ` or `SERIALIZABLE`, a call that has migrations to run rejects before it locks the target, since the read under the lock would come from the snapshot of the transaction, which misses the migrations that another process has applied or rolled back since ([decision](../decisions/migrations/strict-isolation-in-a-transaction.md)).
    It covers a test transaction and the seed of a test fixture, which run at the isolation level of their options, so on a database whose transactions default to a stricter level, a test that migrates requires `isolation: "read committed"` of its test transaction or fixture.
  - A call that finds nothing to run resolves to none at any isolation level, as the transaction sees the target.
  - The statement of the first read gives the isolation level of the transaction, so that the check costs no statement of its own.
- Under the lock, `migrate` creates the schema and the table of versions that the read found missing, with `IF NOT EXISTS`, so that no statement fails when something other than the migrator has created them meanwhile, which would abort an enclosing transaction.
  In a session, it creates them in the transaction of the first migrations, so that a call that fails there changes nothing, or before a first migration outside a transaction, in a transaction of their own.
  Creating only what is missing keeps PostgreSQL from sending a notice of an existing schema, which postgres.js logs by default.
- It creates the schema in a statement that takes a transaction-level advisory lock of the schema and checks the schema again under it, since histories of one target do not share the lock of the target, and `IF NOT EXISTS` misses a schema that another transaction has not committed yet and fails on the unique index of `pg_namespace` once that transaction commits.
  - The lock lasts until the transaction that creates the schema ends, so another history that creates the schema meanwhile waits for it, and its check under the lock sees the committed schema under `READ COMMITTED`, since each statement of the block takes a new snapshot.
  - The key of the lock includes the schema, so that calls that create different schemas, such as of new tenants, do not wait for each other.
- The search path of the level of the migrations, a nested level or a session, is the target schema, the schemas of the history, and `pg_temp`, the schema of the temporary objects of the session, and the level restores the previous search path when it ends ([decision](../decisions/migrations/temporary-schema-last.md)).
  - PostgreSQL searches `pg_temp` first unless the search path lists it, so a temporary table of the session, such as of the enclosing transaction of the application, would take the place of a table of the target schema: a view created over it would be a temporary view, while its migration is recorded as applied.
  - An unqualified name finds a temporary relation or type only when no earlier schema of the search path has one of that name, so a migration must name a temporary object of its own with its schema, such as `pg_temp.form`, or by a name that no relation or type of these schemas has.
  - A history that lists `pg_temp` in its `searchPath` gives it that place, since PostgreSQL takes the first place of a schema that the search path lists twice.
  - PostgreSQL creates an object without a schema in its name in the first schema of the search path that the current role can use, which is `pg_temp` when it can use no earlier one, so a plain `CREATE TABLE` of a step that sets such a role can create a temporary table rather than fail.
- After a call in a session fails, what committed before the failure stays, and the lock ends with the session.
  A change outside a transaction that failed may have run in part, and the record of its migration keeps the state before the change, unless the connection broke after the record committed:
  - a migration recorded as pending after its `up` failed needs `migrate`, which runs its `up` again;
  - a migration recorded as applied after its `down` failed needs `rollback`, which runs its `down` again, whereas `migrate` skips it.
- The migrator keeps no record of a call in progress, so running the same `rollback` or `redo` again does not continue it: their `count` chooses from the migrations applied then.
  `getMigrationStatus` reads the records of the migrations, not what a failed change has left in the schema, so the records tell which of the two calls a target needs.
- A call in a transaction block that waits for the lock of a target and a call in a session that runs `CREATE INDEX CONCURRENTLY` on that target can deadlock, since the index build waits for the end of every transaction with a snapshot older than its scan, such as the waiting one.
  PostgreSQL fails one of them with `40P01`: the call in the session recovers when called again, and the transaction when it runs again from its start, since the index build waits for it until it ends.
- A transaction that creates a target schema with one history and then migrates another history of that target can deadlock with a call of the other history in a session that waits for the lock of the schema, as with any two locks taken in different orders.
  PostgreSQL fails one of them with `40P01`: the call in the session recovers when called again, and the transaction when it runs again from its start, since it keeps the lock of the schema until it ends.
- A target is up to date when its applied keys are the keys of the history, followed by keys after the last key of the history, if any, which a newer version of the application has applied, such as during a rolling deploy.
  `migrate` rejects an applied key that the history lacks before its last key or that is not of the form of a key, and a pending migration before an applied one.
- `rollback` undoes the last applied migrations of a target, one by default, a given number of them, or all, and `redo` undoes and applies them again, each locking the target and running the migrations as `migrate` does; `count` counts migrations with and without changes outside a transaction alike.
  They resolve to the keys in the order they undo and apply them, and to none without a transaction when the target has no table of versions.
  They reject when the target has applied keys that the history lacks, since they cannot run the `down` of a migration they do not have.
- `getMigrationStatus` gives the PostgreSQL schema that it resolved and the state of the target against the history: `applied`, the keys of the history that the target has, `pending`, the keys of the history that it lacks, and `unknown`, its keys that the history lacks.
- An error of a migration is a `MigrationError` that names its key, and its step and direction for an error of a step, and keeps the original error in `cause`.
  Its message includes the message of the original error, since not every log shows `cause`.

### Baseline

A call on a history with a [baseline](#histories) checks that the history has what takes the target from its state to the one that the call asks for, and rejects before changing anything otherwise: from the versions of the first read, before it locks the target, and again under the lock from the versions read there.

- A target without keys runs the baseline, and records the keys of `replaces` in the transaction that runs it, in one statement; then it applies the migrations after them.
  The baseline counts as one migration of `count`, and the call resolves to the keys that it recorded.
- A target that has the last replaced key needs nothing of the baseline: a release that squashes a history changes nothing on it, and a call that has nothing else to apply returns after the first read and loads no module, including that of the baseline.
- A target that has keys but lacks replaced ones applies their migrations when the history keeps the modules of all that it lacks.
  Otherwise `migrate` rejects with an error that names the replaced keys without modules that the target lacks and tells to migrate it with a version of the history that has them.
- Applied keys before the first key of `replaces` are not checked, since a target that the baseline built lacks them; from that key on, the rules of an applied key that the history lacks and of a pending key before an applied one hold, with the keys of `replaces` as keys of the history.
- A version of the application from before the squash finds its history applied on a target that the baseline built while `replaces` lists every key of that version, so it keeps migrating during a rolling deploy, also a target that the new version created.
- A schema that already has the tables of the baseline and no keys, such as one that another migrator built, runs the baseline as it would run the first migration of any history: the first `CREATE TABLE` fails and the transaction rolls back, unless the baseline has `IF NOT EXISTS`.
- `rollback` and `redo` undo a replaced migration whose module the history keeps by its own `down`, as any migration, except the first key of `replaces` ([decision](../decisions/migrations/rollback-of-a-baseline.md)).
  - No call undoes the first key of `replaces` by its own `down`, also when the history keeps its module: a target that the baseline built has no key before it, so undoing it would leave a target without keys, which a call takes as empty, on a schema that is empty only when no migration preceded the key, which a history cannot tell.
    So a call that undoes replaced migrations by their own `down` always leaves the first key of `replaces`, and the state of the target is known whatever the list.
  - A call that undoes every migration of the target, by `"all"` or by a `count` of at least the number of its applied keys from the first key of `replaces` on, undoes the migrations after the replaced ones, and then the replaced ones together by the `down` of the baseline rather than by their own, whatever modules the history keeps; `redo` then applies the baseline and the migrations after it again.
    - It requires every key of `replaces` on the target, the state that the `down` of the baseline starts from; a target that lacks some, such as after a call undid the last of them, rejects until `migrate` applies them again.
    - With the keys of `replaces`, it removes the keys before them, which a target that the replaced migrations built has, since the `down` of the baseline undoes what their migrations built too; so `rollback` with `"all"` leaves a target without keys whatever modules the history keeps, and resolves to the keys that it removed.
    - When the history keeps no module of a replaced migration, the replaced migrations count as one migration of `count`, the baseline.
  - Another call that reaches a replaced key without a module rejects before changing anything, with an error that names the key, rather than after undoing the migrations before it.
    So, while the history keeps modules of replaced migrations and `replaces` has more than one key, calls that undo one migration each end in a rejection at the last replaced key without a module, or, when the history keeps them all, at the first key of `replaces`, since a call that reaches it undoes every migration, which requires the replaced keys that the calls before it undid.
    When the history keeps no module, or `replaces` has one key, the call that reaches the replaced keys undoes them all by the `down` of the baseline.
  - An applied replaced key without a module is not an applied key that the history lacks, which `rollback` and `redo` reject whatever their `count`.
- `applied` of `getMigrationStatus` has the applied keys of `replaces`, also those without modules, and the keys of the target before the first of them, which no call checks; neither are `unknown`.
  `pending` has, on a target without keys, the keys of `replaces` and those after them.
- An error of a baseline is a `MigrationError` whose `key` is `undefined`, since a baseline has no key, and whose message names the baseline ([decision](../decisions/migrations/error-of-a-baseline.md)).

## Helpers

- Helpers (`src/helpers/`) build steps of typical changes, such as `createTable` and `changeColumn`, as plain steps of SQL text, so that they combine in the array of a migration with steps of its own.
  A step with changes outside a transaction, such as of `createIndex` with `concurrently`, has functions there and must be the only step of its migration.
- A project writes its own helpers with the public primitives that the built-in helpers use:
  - the `sqlText` tag of `kern-db`, with `identifier` for names and `literal` for values, to build SQL text for a step ([decision](../decisions/migrations/sql-scripts.md)), which the root of `kern-migrations` re-exports with `sql`, `joinSql`, and `unsafeSql`;
  - `invertStep`, which swaps `up` and `down`, also of the changes outside a transaction, and rejects a step without `down`;
  - `combineSteps`, which makes one step that runs the `up` of the steps in order and the `down` of those that have one in reverse order.
    Changes of a direction that are all SQL text join into one script with each semicolon on a line of its own, so that a script that ends with a line comment does not comment it out; other changes run in order from a function.
    It rejects a step with changes outside a transaction, which must be the only step of its migration.
  - `invertStep` and `combineSteps` reject a value that is not a step, as loading a migration does, since the step they return would hide a problem such as a misspelled `down`.
- The SQL that a helper builds never changes, except to fix SQL that fails or does other than its arguments describe: applied migrations call the same helper on new targets, and a change of its SQL would change what they do there.
  A new behavior requires a new helper or option; the helpers of a project must follow the same rule.
- Helpers that build the SQL of steps quote the names they take as arguments or keys and never qualify them with a schema, which the search path of the migration gives.
  `buildTriggerModesSql` and `readTriggerModes`, which serve code outside a migration, take the schema of the table as their `schema` option.
  They quote enum labels with `literal`.
  They insert SQL text, such as definitions, conditions, defaults, and the elements of an index, as it is.
  They take such SQL as a string or a fragment of `kern-db`, which they render with `sqlText` when they are called, so that a fragment with a parameter fails before the migration runs, and compare and parse SQL, such as the defaults of `changeColumn` and the elements of `createIndex`, by its rendered text ([decision](../decisions/migrations/fragments-as-sql-of-helpers.md)).
  They recognize a fragment by the class of their own copy of `kern-db`, as [package compatibility](compatibility.md) describes, and reject another value in place of SQL.
  The root of `kern-migrations` re-exports the functions of `kern-db` that build SQL without parameters, `sqlText`, `sql`, `joinSql`, `identifier`, `literal`, and `unsafeSql`, of that copy, so that a migration builds the fragments of helpers with imports of `kern-migrations` alone ([decision](../decisions/migrations/sql-functions-of-the-migrator.md)); a query of the database of a migration takes the fragments of the copy of its target, as its types.
  `defineView`, `defineFunction`, and `defineTrigger` keep the SQL of fragments as strings, so that a later migration that imports the definition reads SQL.
  They end SQL text that contains `--` with a line break when they write SQL after it on its line, such as a comma, `USING`, `DEFAULT`, or `)`, so that a line comment at its end does not comment that out; they leave other SQL on its line, which keeps the usual statements as they read.
- They add no `IF EXISTS`, `IF NOT EXISTS`, or `CASCADE`, except `createExtension`, so that a `down` that does not match its `up` fails instead of passing or dropping dependent objects.
  The changes outside a transaction of `concurrently` check the catalog instead, since they must be safe to run again, so the `up` and `down` that a transaction runs catch such a mismatch.
- A helper checks its arguments when it is called, such as when the module of its migration loads, so that a mistake it finds fails the migration before anything runs; PostgreSQL checks the SQL text that it takes when the step runs.
  `identifier` rejects an empty name, so that a name left blank fails before the migration runs.
- A helper that drops an object is `invertStep` of the helper that creates it, with the same arguments, which give the definition that its `down` creates again.
  Dropping a table or a column also drops its indexes and constraints, and the definition restores only what it describes, so a migration must drop standalone indexes and constraints with their own steps before, or a constraint in `dropConstraints` of the same `alterTable`, and describe each constraint once.
- `alterTable` drops, changes, and adds the columns and constraints of records in one `ALTER TABLE`, so that PostgreSQL can validate several `CHECK` constraints in a single scan of the table.
  A column with `initialDefault` adds a second `ALTER TABLE`, which changes only the catalog.
  - It writes the dropped constraints, the dropped columns, the changed columns, the added columns, and the added constraints in this order: a dropped constraint goes before a dropped column, since dropping a column drops its constraints, and dropping before adding replaces a constraint dropped and added under the same name.
  - PostgreSQL changes the types of columns after all drops and before it checks the added constraints, so an added constraint checks the new type, and `using` reads the values before its direction, also of a column that the direction drops but not of one that it adds.
  - Its rollback drops what it adds, changes back what it changes, and adds what it drops.
  - Both directions drop the entries of a record in reverse order and add them in order, since PostgreSQL drops them one by one and rejects dropping an entry that another depends on; an entry must follow the entries of its record it depends on.
    When a step adds or drops both a foreign key and the unique constraint that it references, both must be in `addConstraints` or `dropConstraints`, the unique constraint first, rather than the foreign key as `REFERENCES` in the definition of a column, since both directions drop constraints before columns.
  - It rejects an unknown change, empty changes, and a changed column that the step also drops or adds, which PostgreSQL rejects only when the step runs.
  - `addColumns`, `addConstraints`, and `changeColumns` call it with the changes of one kind, and `addColumn`, `addConstraint`, and `changeColumn` call them with a record of one entry.
  - It takes no renames, since PostgreSQL does not combine `RENAME` with other actions in one `ALTER TABLE`.
- A column that `addColumns`, `dropColumns`, and `alterTable` add, also on rollback, is its SQL definition or an object of the definition and `initialDefault`, whose value fills existing rows, and which the column does not keep as its default ([decision](../decisions/migrations/initial-default-of-added-columns.md)).
  - The action that adds the column gives `initialDefault` as its `DEFAULT`, and a second `ALTER TABLE` of the step drops the defaults of such columns, since PostgreSQL runs `DROP DEFAULT` before `ADD COLUMN`, when the new column does not yet exist.
  - Dropping the default reaches the inheriting tables, as any `ALTER TABLE` of a column does, also a column of the same name that an inheriting table had before the step, whose own default it drops.
  - PostgreSQL fills existing rows from the default of `ADD COLUMN` as it does for any added column, so `initialDefault` cannot read other columns, and the definition must give no default.
  - It rejects an unknown property of a column.
- `changeColumn` takes the states of a column before and after the change, which list the same of `type`, `notNull`, and `default`, so that a missing property never means a value; `using` of a state converts the values to its type.
  It builds one `ALTER TABLE` of the actions of the properties that differ.
  When the type changes, it drops a default that the states list before the type and sets it after, since PostgreSQL otherwise casts the old default to the new type and fails, such as `''` of `text` to `integer`.
  In one `ALTER TABLE`, PostgreSQL drops a default before it changes the type and sets one after, whatever the order of the actions.
  - `changeColumns` takes such a change of each column as a tuple of its states by its name, and writes the actions of the columns in turn into one `ALTER TABLE`, in the same order in both directions: PostgreSQL runs the actions of all columns by kind, rewrites the table at most once for all changes of type, and evaluates `using` on the values before the change, so it may read the other columns.
- `createIndex` without `name` names the index as PostgreSQL names an index without a name, `<table>_<columns>_idx` of its key and `include` columns, so that `dropIndex` also finds an index that SQL created without a name.
  - It requires `name` when PostgreSQL would name the index otherwise: for an element that is not a lowercase column with an optional ordering, such as an expression, which PostgreSQL names `expr`; for a repeated column, which PostgreSQL numbers; and for a name longer than 63 bytes, which PostgreSQL truncates.
  - It reads an element as PostgreSQL does: words separated by the whitespace of SQL only, since PostgreSQL reads another space, such as U+00A0, as a character of a name, and the keywords of an ordering in ASCII letters of any case.
  - It never appends the number that PostgreSQL appends to a name that exists, so that a collision fails.
  - Elements of `include` must be columns, since PostgreSQL accepts neither expressions nor orderings there.
- `createSingletonIndex` builds the unique index of `(true)` that the ORM requires of a singleton table, since `upsert` finds the row by it.
  Without `name`, it names the index `<table>_singleton_idx`, and requires `name` when that name would be longer than 63 bytes.
  It has no `concurrently`, since the table has at most one row.
  `createTable` with `singleton` combines its step with that of `createSingletonIndex` of the table, so that `dropTable` of the same arguments creates the index again on rollback.
- `createIndex` and `dropIndex` with `concurrently` keep `up` and `down`, and add [changes outside a transaction](#changes-outside-a-transaction) of `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY`, each a statement of its own.
  - They find the index and the table by their names with `to_regclass`, through the search path as `DROP INDEX` and `CREATE INDEX` find them, and check in `pg_index` that the index belongs to the table, so that dropping drops the index that the check found.
    `to_regclass` truncates a name to 63 bytes, as PostgreSQL truncates the name of an index.
  - They check the catalog rather than add `IF [NOT] EXISTS`, which sends a notice of what exists, and keeps an index that a failed build has left not valid.
  - They reject a name that finds another relation, such as an index of another table, also in an earlier schema of the search path, where it hides the index of the table, before they change anything: building would create an index that dropping cannot find, and dropping would leave the index while its migration is recorded as rolled back.
  - Building does nothing when the table has a valid index of the name, which an attempt whose record of the migration failed has built ([decision](../decisions/migrations/valid-index-counts-as-built.md)), and drops an index of the name that is not valid before building it.
  - Dropping does nothing when the name finds nothing.
  - They check the catalog with one statement of `execute`, which returns the state of the index as text, so that they decode it without the types of `kern-db/types`.
  - A partitioned table requires a step of its own: PostgreSQL rejects `CREATE INDEX CONCURRENTLY` of a partitioned table and `DROP INDEX CONCURRENTLY` of its index before they change anything ([decision](../decisions/migrations/concurrent-index-of-partitioned-table.md)).
- `createSequence` and `changeSequence` take each number of their options as a safe integer of `number` or as any integer of `bigint`, and reject another `number`, which may differ from the integer that the code wrote.
- `changeSequence` takes the states of a sequence before and after the change, which list the same options, as `changeColumn` does, with `null` of `minValue` and `maxValue` for the defaults of the type.
  It builds one `ALTER SEQUENCE` of the options that differ, comparing numbers by value, so that `10` and `10n` are the same.
  A change of `type` or of the sign of `increment` requires `minValue` and `maxValue` in both states and sets them also when they do not differ, since PostgreSQL derives the defaults from the type and the direction, and replaces a bound equal to a limit of the old type with that of the new type, which rollback would not restore.
  A change of `type` requires the bounds as numbers: when `AS` changes the type, `NO MINVALUE` and `NO MAXVALUE` can give the limits of the new type whatever the direction.
  It does not restart the sequence: `start` changes only the value that a restart begins from, since the value before a restart is not part of a state that rollback could restore.
- The view helpers take a view as a definition, a plain value of its name, its query, and its options, which `defineView` checks, so that a migration exports the definition and a later migration that replaces or drops the view imports it rather than copying it, as the function helpers do ([decision](../decisions/migrations/definitions-as-values.md)).
  - A migration must export the definition of each view that it creates or replaces, and a migration that replaces or drops a view must import the definition from the migration that defined it last.
- `replaceView` replaces a view of one definition with another by `CREATE OR REPLACE VIEW`, which keeps its grants, comment, and triggers, and PostgreSQL accepts only a query that keeps its columns and may append others.
  - It requires the definitions to give the same name.
  - Before each `CREATE OR REPLACE VIEW`, it casts the name qualified with the current schema to `regclass`, which fails for a view missing from the target schema, since `CREATE OR REPLACE VIEW` would create it, such as of a name with a typo, rather than fail as the statements of other helpers do.
  - Its rollback replaces the view with `from`, or, with `rollback: "recreate"`, drops the view and creates it again from `from`, for a change that PostgreSQL cannot replace back, such as of appended columns; the helper does not detect such a change ([decision](../decisions/migrations/view-rollback-option.md)).
  - `CREATE OR REPLACE VIEW` replaces the options of the view with those of the statement, so each direction sets the options of its definition, and `from` must give every option that the view has.
- The view helpers check the name and the values of the options of a view when they are called, as `defineView` does, since a value that the types reject would otherwise fail only when the step runs, such as on rollback of `dropView`.
- The view helpers write the options of a view in `WITH` before the query, including `check_option`, rather than as `WITH CHECK OPTION` after it, which a query that ends with a line comment would comment out.
- The function helpers take a function as a definition, a plain value of its name, its parameters, and its SQL after the parameters, which `defineFunction` types and checks, so that a migration exports the definition and a later migration that replaces or drops the function imports it rather than copying it ([decision](../decisions/migrations/definitions-as-values.md)).
  - A migration must export the definition of each function that it creates or replaces, and a migration that replaces or drops a function must import the definition from the migration that defined it last.
  - `defineFunction` keeps the type of the parameters, so that a later definition derives its parameters from them by name.
- A definition gives the parameters of a function by name, each its SQL type or an object of its type, mode, and SQL default, and the rollback of `createFunction` drops the function by the parameters with their modes and without their defaults, which `DROP FUNCTION` rejects; PostgreSQL finds the overload by the types of the parameters other than `OUT` ([decision](../decisions/migrations/function-parameters-by-name.md)).
  The helpers read no SQL of a parameter, so the default and the mode are properties of their own.
- `replaceFunction` replaces a function of one definition with another by `CREATE OR REPLACE FUNCTION`, which keeps its owner, grants, and dependent objects, and restores the previous definition on rollback the same way ([decision](../decisions/migrations/replace-function-helper.md)).
  - Each direction writes the parameters of its definition, so the definitions may differ in the defaults of the parameters.
  - It requires the definitions to give the same name and the same parameters, comparing their names, modes, and types as text, and a default of a parameter in both or in neither, since PostgreSQL never removes a default, which would fail only one direction.
    It rejects types that differ only in their names, such as `int` and `integer`, since the helpers read no SQL of a parameter, and definitions of other types could name another overload, which one direction would replace instead.
  - Before each `CREATE OR REPLACE FUNCTION`, it casts the name qualified with the current schema and the types of the parameters other than `OUT` to `regprocedure`, which fails for a function missing from the target schema rather than creating it, as `replaceView` checks a view.
- `recreateFunction` gives a pair of steps, one that drops a function of one definition and one that creates it of another, which keep its owner and the privileges on it across a change that `CREATE OR REPLACE FUNCTION` cannot make, such as of its parameters ([decision](../decisions/migrations/recreate-function-pair.md)).
  - A migration must put the steps that the function must not exist for, such as an `alterTable` of a table that its body depends on, between the steps of the pair, and order the pairs of functions that depend on each other itself: the step that drops a function before those that drop the functions that it calls, and the steps that create the functions that it calls before the step that creates it.
  - The step that drops saves the owner and the privileges of the function in the setting `kern_migrations.recreated_functions`, local to the transaction, as a JSON object by a key of the functions of both definitions, and the step that creates reads and removes them; the steps are SQL scripts that share no state of the process, which calls that migrate at once, such as of tenants, would share too.
    Both steps must be in one migration, whose steps run in one transaction, and the step that creates fails when the setting has no such key.
  - Rollback is the same pair in reverse: the step that creates saves the owner and the privileges of the function of `to` and drops it, and the step that drops creates the function of `from` and restores them.
  - It saves the privileges as the grantees of the ACL, each with whether it can grant, and an ACL of `NULL` as the default one of PostgreSQL, so that privileges compare whether an ACL is explicit or not.
    It saves the owner and the grantees by OID rather than by name, as the text of an ACL gives them, since a step between the steps of the pair may rename a role and give its name to another one; restoring fails for a grantee that no longer exists.
  - The step that saves finds the function in the target schema by a cast to `regprocedure`, as `replaceFunction` checks it, so it fails for a function that only a later schema of the search path has, which `DROP FUNCTION` would drop.
  - Restoring changes the owner first, since PostgreSQL rewrites the ACL of a function for its new owner, and fails when the role of the migration cannot give the function to that owner; it changes no privileges of a function whose privileges after the change of the owner equal the saved ones, so that the ACL of a function of default privileges stays `NULL` when PostgreSQL creates it so.
    Otherwise it revokes what the new function has, such as the default privileges of the role that created it, which may differ from those that the dropped function was created with, and grants what each saved grantee had, with its grant option, as the role of the migration, which must inherit the privileges of the owner.
    It then fails when the function has other privileges than the saved ones, since `GRANT` and `REVOKE` by a role that has a privilege without its grant option may only warn and change nothing.
  - It grants as the owner, so a privilege that another role granted with its grant option becomes one that the owner granted.
    It keeps nothing else that the definitions do not describe, such as the comment, and the drop fails when other objects depend on the function.
  - Restoring runs in a `DO` block, which requires PL/pgSQL, as `createExtension` does.
- The function helpers check the parameters when they are called, as `defineFunction` does, including that an `OUT` parameter has no default, which PostgreSQL rejects only when the step runs, such as on rollback of `dropFunction`.
- The trigger helpers take a trigger as a definition, a plain value of its table, its name, and its options, which `defineTrigger` checks, so that a migration exports the definition and a later migration that drops the trigger imports it, as the view and function helpers do ([decision](../decisions/migrations/definitions-as-values.md)).
  - A migration must export the definition of each trigger that it creates, and a migration that drops a trigger must import the definition from the migration that created it.
  - A definition names its trigger function without a schema, as the other names of helpers, and the rollback of `createTrigger` drops the trigger alone, keeping the function and the other triggers of the table.
  - It requires `forEach`, since a missing one would create a trigger for each statement, the default of PostgreSQL.
  - It gives the arguments of the function as strings, which the helpers write with `literal`.
- The trigger helpers reject an unknown property of a definition, since a misspelled `when` would create a trigger that fires for every row, and check the options when they are called, including the combinations that PostgreSQL rejects only when the step runs, such as on rollback of `dropTrigger`: a repeated event, also `update` with and without columns, a repeated column of `update`, `truncate` for each row, and `instead of` for each statement, with `when`, or with columns of `update`.
- A trigger definition has no mode: `createTrigger` creates the trigger enabled, and `changeTriggerModes` changes the modes of named triggers of one table in one `ALTER TABLE`, from the modes before the change, which its rollback restores ([decision](../decisions/migrations/trigger-modes.md)).
  - It changes no other trigger of the table, and sets the modes that it names without checking the modes before the change, as `ALTER TABLE` does, so a migration must give the modes that the triggers have.
  - It changes a table without `ONLY`, so on a partitioned table it also changes the clones of the triggers on the partitions, and its rollback gives them the modes before the change of their triggers; `ONLY` would leave a disabled trigger firing on the partitions.
  - `buildTriggerModesSql` builds the SQL text of such an `ALTER TABLE` for code that runs outside a migration, such as a package that enables its triggers by a setting of the application, and `changeTriggerModes` builds both of its directions with it.
    It returns SQL text rather than a fragment, which a database of another copy of `kern-db` rejects, so that the code runs it with `script` of its own database, in its transaction.
  - The helpers reject empty modes and an unknown mode, and `changeTriggerModes` a change to the same mode.
  - `readTriggerModes` reads the modes of the triggers of a table by their names, in the shape that `buildTriggerModesSql` takes, so that code that changes modes by a setting skips the `ALTER TABLE` when nothing changes and keeps a trigger that is `"always"`.
    - It runs one statement on `pg_catalog` alone with `execute` of the database, which gives text values on a database of any copy of `kern-db`, in its current transaction; reading the catalog takes no lock of the table and requires no privilege on it, so that a role that only writes rows reads the modes while an `ALTER TABLE` waits for the lock of the table.
    - It resolves a table without `schema` by `current_schemas(true)` in its order, and `pg_temp` of `schema` by `pg_my_temp_schema()`, as `ALTER TABLE` resolves them, rather than by a cast to `regclass`, which fails for a missing table, or `to_regclass`, which fails for a schema without `USAGE`: a failed statement would abort an enclosing transaction.
      It names its functions and the types of its casts with `pg_catalog`, since a search path may list a schema of the application before `pg_catalog`, whose functions and types of the same names, such as the type of a table `name`, would replace them.
      It takes the first relation with that name, regardless of its kind, as `ALTER TABLE` does, and throws after the statement for a missing table and for a relation that cannot have triggers, such as an index, which would otherwise read as a table without triggers.
    - It leaves out internal triggers, such as those of foreign keys, which code must not change by name, and reads the triggers of the table itself, not their clones on partitions.
    - It returns a record without a prototype, which keeps a trigger named `__proto__` and gives `undefined` for a name that it lacks, such as `toString`.
- `createExtension` has no `down`, since an extension belongs to the whole database, such as to every tenant.
  - It checks `pg_extension` in a `DO` block rather than running `CREATE EXTENSION IF NOT EXISTS`, which sends a notice of an existing extension that postgres.js logs, at every new tenant of a history that creates one.
  - When the extension is missing, it takes a transaction-level advisory lock and checks again, so that migrations of different targets that create one extension at once wait for each other instead of failing on the unique index of `pg_extension`.
    The second check sees an extension that another transaction committed meanwhile under `READ COMMITTED`, since each statement of the block takes a new snapshot.
  - With `schema`, it creates that schema under the lock when it is missing, before the extension, and keeps it on rollback, since it belongs to the whole database as the extension does.
    It checks `pg_namespace` before `CREATE SCHEMA IF NOT EXISTS`, which would send a notice of an existing schema, and keeps `IF NOT EXISTS` for a schema that something other than a migration has created meanwhile.
  - One key locks all extensions, so that histories that create several extensions in different orders do not deadlock.
    A transaction that migrates several targets holds the lock until it ends, so it can deadlock with a process that migrates one of them and creates another missing extension; PostgreSQL detects the deadlock and fails one transaction, as for two transactions that migrate the same targets in different orders.
  - The body of the block is quoted with a dollar tag that the names do not contain.
  - Without `schema`, the extension goes to the target schema, and the migrations of another schema miss it once it exists; a history that applies to several schemas, such as of tenants, or to the schema of the verification, must pass a schema of its own and list it in its `searchPath`.

## Command line

- `runMigrationCli(target, history, options)` runs the command of the arguments of the process, or of `args`, on a target: `migrate [count]`, `rollback [count | all]`, `redo [count]`, `status`, and `new <name>`, named as the functions they call.
- It is a function that a script of the project calls, so that the project runs it with its own runtime and module resolution, such as path aliases, rather than a binary that loads the configuration of the project.
  A project adds commands of its own by handling its arguments before the call and passing the rest in `args`.
- It does not close the database or the driver of the target: the script that created them owns them.
  It never rejects: it prints an error to stderr and sets `process.exitCode` to 1, so that the script closes them after it.
  - A usage error prints its message with a hint to `--help`; arguments without a command print the usage to stderr.
  - An error of a command prints whole with `console.error`, with its stack, `cause`, and the fields of a PostgreSQL error, such as `detail`.
- `migrate`, `rollback`, and `redo` print a line for each key that the call resolves to, also for each key of a baseline, and `status` a line for each key of the status: the keys of `applied` and `pending` of `getMigrationStatus` in the order of their numbers, and then those of `unknown` ([decision](../decisions/migrations/replaced-keys-on-the-command-line.md)).
  `status` lists the applied keys of the target rather than the keys that the history loads, so that it shows the replaced keys without modules.
- `--schema` sets the PostgreSQL schema of the target.
  Otherwise, the command line reads `$schemaName` of a `Db` once, before the command, and passes the call the `Database` of the target with that `schemaName`, so that the call does not read it again.
  When the function of the schema throws, such as of the current tenant, which a command line has no context for, the error names `--schema`.
- `new <name>` creates the module of the next migration in `directory`, and never overwrites a file.
  - `<name>` has only letters, digits, `_`, and `-`, so that it makes a key, a file name on every file system, and an import specifier.
  - Its number follows the greatest number of the keys of the history, including the keys that a baseline replaces, and of the migration modules of the directory, with as many digits as the key of that number.
  - The migration modules of a directory are its files of `.ts`, `.mts`, `.js`, or `.mjs` whose name without the extension is a key, so that `index.ts` and migration tests `<key>.migration-test.ts` are not; two modules of one number are an error.
  - The default template is `createTable` for the first migration of the history and the directory, and `addColumn` for a later one, the most common changes; their names are blank, which fail to load until they are filled in, so that a migration left as created never applies.
- With `listModule`, `new` also writes a module whose default export is the loaders of the migration modules of the directory by key, for `defineMigrations` on runtimes without `import.meta.glob`, such as Node.js and Bun.
  - Its import specifiers are relative to the list module, which may be inside the directory or outside it.
    They keep the extensions of the module files, which Node.js requires, unless `extensions` is `false`, for projects that import without extensions through a bundler.
  - A specifier with `#`, `?`, or `%` is an error rather than escaped: Node.js reads a specifier as a URL, and Bun and bundlers read it as a path.
  - `new` writes only a list module that starts with its header line, whatever its line endings, so that it never overwrites a module written by hand; a project creates the list with that line before its first migration, since its script imports the list, and adds the line to a list written by hand to let `new` write it.
  - The list module must not be named as a migration, whose module it would replace.
  - The list module and the migration modules must be on the same Windows drive, since a module on another drive has no relative specifier.
  - `new` checks the list module and builds its text before it creates the migration, so that these errors write nothing.
    It writes the list from the modules of the directory listed again after it creates the migration, so that the list keeps a migration that another `new` has created meanwhile, and two migrations of one number fail.

## Verification

- `verifyMigrations(target, history, options)` (`src/verification/`) checks a history in a temporary schema of the database of its target, whose schema it ignores, in a transaction that always rolls back, nested in the enclosing transaction of a `Database` or a `Db`, such as a test transaction; on a `Driver`, it runs in a transaction of its own.
  - The temporary schema is `kern_verify_` with 12 random hexadecimal digits, so that verifications in parallel test processes do not wait for each other on the unique index of `pg_namespace`.
  - Its search path is the temporary schema, the schemas of the history, and `pg_temp`, as `migrate` gives a target.
  - In the transaction, every step runs its `up` and `down`, so the [changes outside a transaction](#changes-outside-a-transaction) go unchecked.
  - It runs at the isolation level of the enclosing transaction, or at the default of the database in a transaction of its own, since no other process changes its temporary schema.
    At `REPEATABLE READ` or `SERIALIZABLE`, `createExtension` of a migration fails when another transaction creates the extension and commits while the verification waits for the lock of extensions.
- Before any statement, it rejects a history without migrations and without a baseline, which more likely comes from a pattern that matches no file than from a project without migrations, loads the migration tests, rejecting a file of tests that matches no migration, and loads every migration that it verifies.
- It verifies a [baseline](#histories) as any migration, on the empty schema: it applies it, rolls it back to the empty structure, and applies it again; then it verifies the migrations after the last replaced key.
  - It skips the replaced migrations that the history keeps without loading them, and does not run their migration tests, whose files it loads and checks as those of the other migrations: they were verified before the baseline replaced them and do not change, and a history cannot tell whether the first of them starts from an empty schema.
  - A baseline has no migration tests, whose files are named by the key of their migration.
- It verifies the migrations in the order of the history, each on the schema that the migrations before it leave:
  1. It applies the migration and describes the structure of the schema.
  2. In a nested level that rolls back, it rolls the migration back and requires the structure that the migration found; runs each migration test of the migration in a nested level of its own that rolls back; and applies the migration again.
  - The structure after the second `up` goes unchecked: from the structure that the first `up` found, `up` builds the same one unless it depends on something else, such as data, so the verification describes the schema twice for each migration rather than three times.
  - Applying, rolling back, and applying again misses a `down` that leaves a change that `up` makes again without an error, such as `SET NOT NULL`, `SET DEFAULT`, or `CREATE INDEX IF NOT EXISTS`; comparing the structure catches it.
- It rejects at the first failure.
  `up` and `down` of a migration reject with their `MigrationError`; a structure that differs lists the lines before the migration that the rollback lost, with `-`, and those that it left, with `+`; a second `up` that fails names the migration and keeps its error in `cause`.
- The structure (`src/verification/structure.ts`) is lines of text of the objects of the schema that `pg_catalog` gives: tables, columns, constraints, indexes, views, sequences, types, functions, triggers, rules, policies, statistics, and collations, with the owners other than the role that runs the verification, which owns the objects of the migrations, and the privileges that differ from the defaults.
  - The verification reads the role before the migrations run, since a migration may set another role, which would hide a change of owner to it.
  - The lines of columns do not tell their order, since PostgreSQL adds a column only at the end, so that a column that a rollback adds back matches.
  - It leaves out the objects of extensions, which `createExtension` keeps on rollback, including a composite type, whose type rather than relation belongs to the extension, and the objects that another object creates with itself, such as the array type of a type and the constructors of a range type.
  - It sorts the items of ACLs and the options of tables, whose order follows the order of their changes, so that a rollback that restores them matches.
  - It compares an ACL with the default ACL of its object, since a grant and its revoke leave an explicit ACL of the default items, and keeps an ACL that grants nothing apart from the default one.
  - Definitions name the schemas that the search path lacks, so two descriptions compare only under one search path.
- A migration test checks how a migration changes existing data: `defineMigrationTest(name, { setup, assertUp, assertDown })` runs `setup` on the schema before the migration, then `up`, `assertUp`, `down`, `assertDown`, and `up` again.
  A test with `assertUpError`, instead of `assertUp` and `assertDown`, requires `up` to fail, and its callback receives the `MigrationError` of `up`.
  - `up` of such a test runs in a nested level, so that `assertUpError` queries the data after the failure.
  - A test is a plain value, like a migration, and its file is a fixed artifact that must not import the tables of the application.
  - Its callbacks take the database of the migration, so that their SQL names tables without a schema.
  - `defineMigrationTest`, and loading a file of tests, reject an unknown property, such as a misspelled `assertDown`, which would never run, `assertUpError` together with `assertUp` or `assertDown`, and a test without callbacks.
  - An error of a test names the test, its file, and the stage that failed, such as `assertUp`, and keeps the original error in `cause`.
- The migration tests of a migration are the default exports, a test or a non-empty array of tests, of the files `<key>.migration-test.<extension>` and `<key>.<name>.migration-test.<extension>` beside it, with the extensions of migration modules.
  - `tests` of `verifyMigrations` is their directory, whose other files it skips, or their modules or loaders by path, as `import.meta.glob` returns them, whose paths must name files of migration tests.
  - The tests of a migration run in the order of the names of their files, and of the tests in a file.
  - It imports the files of a directory by their `file:` URLs with the loader of the runtime, such as of Node.js or Bun; under Vitest, the loaders of `import.meta.glob` let Vite transform the files as it transforms test files, such as with the aliases of its configuration.
  - The suffix `.migration-test` keeps the default patterns of `bun test` and Vitest from running such a file as a test file; `node --test` without patterns runs it as a file without tests.
