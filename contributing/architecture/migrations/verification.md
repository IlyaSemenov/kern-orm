# Verification

- `verifyMigrations(target, history, options)` (`src/verification/`) checks a history in a temporary schema of the database of its target, whose schema it ignores, in a transaction that rolls back, nested in the enclosing transaction of a `Database` or a `Db`, such as a test transaction; on a `Driver`, it runs in a transaction of its own.
  - The temporary schema is `kern_verify_` with 12 random hexadecimal digits, so that verifications in parallel test processes do not wait for each other on the unique index of `pg_namespace`.
  - Its search path is the temporary schema, the schemas of the history, and `pg_temp`, as [`migrate`](applying.md) gives a target.
  - In the transaction, the steps run their `up` and `down`; [`outsideTransaction` of the options](#changes-outside-a-transaction) also checks the changes outside a transaction.
  - It runs at the isolation level of the enclosing transaction, or at the default of the database in a transaction of its own, since no other process changes its temporary schema.
    At `REPEATABLE READ` or `SERIALIZABLE`, [`createExtension`](helpers/extensions.md) of a migration fails when another transaction creates the extension and commits while the verification waits for the lock of extensions.
- Before any statement, it checks the history and loads what it runs:
  - It rejects a history without migrations and without a baseline, which more likely comes from a pattern that matches no file than from a project without migrations.
  - It loads the migration tests, rejecting a file of tests that matches no migration.
  - It loads every migration that it verifies, rejecting a migration test with `assertDown` of an [irreversible](#irreversible-migrations) one.
- It verifies a [baseline](../migrations.md#histories) as any migration, on an empty schema; then it verifies the migrations after the last replaced key.
  - It skips the replaced migrations that the history keeps without loading them, and does not run their migration tests, whose files it loads and checks as those of the other migrations: they were verified before the baseline replaced them and do not change, and a history cannot tell whether the first of them starts from an empty schema.
  - A baseline has no migration tests, whose files are named by the key of their migration.
- It verifies the migrations in the order of the history, each on the schema that the migrations before it leave, and rolls back those that [can be undone](#irreversible-migrations):
  1. It applies the migration and describes the structure of the schema.
  2. In a nested level that rolls back, it rolls the migration back and requires the structure that the migration found; runs each migration test of the migration in a nested level of its own that rolls back; and applies the migration again.
  - The structure after the second `up` goes unchecked: from the structure that the first `up` found, `up` builds the same one unless it depends on something else, such as data, so the verification describes the schema twice for each migration rather than three times.
  - Applying, rolling back, and applying again misses a `down` that leaves a change that `up` makes again without an error, such as `SET NOT NULL`, `SET DEFAULT`, or `CREATE INDEX IF NOT EXISTS`; comparing the structure catches it.
- It rejects at the first failure.
  `up` and `down` of a migration reject with their `MigrationError`; a structure that differs lists the definitions of the objects before the migration that the rollback lost, with `-`, and of those that it left, with `+`; a second `up` that fails names the migration and keeps its error in `cause`.
- The structure (`src/verification/structure.ts`) is the objects of the schema that `pg_catalog` gives, each with its kind, name, table, and definition as text: tables, columns, constraints, indexes, views, sequences, types, functions, triggers, rules, policies, statistics, and collations, with the owners other than the role that runs the verification, which owns the objects of the migrations, and the privileges that differ from the defaults.
  - Privileges write that role as `OWNER`, so that the privileges of objects of different owners compare.
  - The definition of an index that is not valid ends with `INVALID`.
  - The definition of a collation tells its recorded version, which `ALTER COLLATION ... REFRESH VERSION` changes and a rollback must restore.
  - The verification reads the role before the migrations run, since a migration may set another role, which would hide a change of owner to it.
  - The structure does not tell the order of columns, since PostgreSQL adds a column only at the end, so that a column that a rollback adds back matches.
  - It leaves out the objects of extensions, which `createExtension` keeps on rollback, including a composite type, whose type rather than relation belongs to the extension, and the objects that another object creates with itself, such as the array type of a type and the constructors of a range type.
  - It sorts the items of ACLs and the options of tables, whose order follows the order of their changes, so that a rollback that restores them matches.
  - It compares an ACL with the default ACL of its object, since a grant and its revoke leave an explicit ACL of the default items, and keeps an ACL that grants nothing apart from the default one.
  - Definitions name the schemas that the search path lacks, so two descriptions compare only under one search path.
  - The verification describes the schema with fixed values of the settings that change how definitions print, as `describeStructure` does, so that a migration that sets one, such as `TimeZone`, makes no difference.
- `describeStructure(target, options)` gives the structure of the target schema for comparing databases, such as production with a database that the migrations built, with `checkStructure` of `src/verification/structure-check.ts`.
  - It adds what the verification leaves out: the schema itself, with its owner and privileges, and the names of the columns of each table, view, and composite type in their order.
  - It leaves out the versions of collations, which follow the library of the server, such as ICU.
  - For the owner of the schema itself and the roles of its ACL, it counts `pg_database_owner` as the owner when the specified role owns the database, since PostgreSQL 15 and later create schema `public` owned by `pg_database_owner`.
    An object of `pg_database_owner`, such as a `SECURITY DEFINER` function, keeps its owner, since that role has other privileges than the owner of the database.
    The rollback check keeps changes of ownership to `pg_database_owner`, since it compares two states of the same database.
  - It describes the schema under the search path `pg_catalog, pg_temp`, so that definitions name the described schema too, and two databases compare whatever the search paths of their connections and whether their roles may use the schema, which PostgreSQL leaves out of the search path otherwise.
  - It gives the settings that change how definitions print, such as `TimeZone`, `DateStyle`, and `quote_all_identifiers`, fixed values for the description, and restores the previous values before its savepoint is released, which would keep them until the transaction ends.
  - The structure carries the name of the schema and the major version of the server: `checkStructure` rejects structures of different schemas, since definitions name the schemas of indexes, triggers, rules, functions, and statistics whatever the search path, and of different major versions, which format definitions differently.
  - `checkStructure` throws `StructureMismatchError` with the differences that `acceptDifference` does not accept, and rejects a result of `acceptDifference` that is not a boolean, such as a promise, which would accept every difference ([decision](../../decisions/migrations/accepting-differences-by-a-function.md)).
- `diffStructures` of `src/verification/structure-check.ts` compares two structures for `checkStructure`, for the rollback check, and for [adopting a schema](adopting.md).
  - It pairs the objects of one kind, table, and name, and gives a pair whose definitions differ as one `changed` difference.
    Functions and aggregates pair also by the types of their arguments, and collations by their encoding.
  - A table, a view, or a type that only one structure has is one difference, without the objects that belong to it, so that accepting it takes one condition.
  - It compares the order of only the columns that both structures have, so that a column of one of them is no difference of the order too.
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

## Irreversible migrations

- The verification applies a migration or a baseline that has an irreversible step once, without rolling it back ([decision](../../decisions/migrations/irreversible-steps.md)).
  - It runs the migration tests before that, each in a nested level that rolls back.
    A test ends after `assertUp` or `assertUpError`, and one with `assertDown`, which would never run, rejects before any statement.
  - With `outsideTransaction`, the session runs the changes of `up` outside a transaction, all of them twice in a row, and requires the structure of `up`, without the rollback and the second application.
- PostgreSQL 17 and later let a transaction use a value that it has added to an enum type only when it also created the type, and did both at its top level rather than in a savepoint.
  - A verification in a transaction of its own runs the first `up` of each migration at the top level, so later migrations can use a value added to a type of the history.
  - In a test transaction, which nests the verification, they cannot, as in `migrate` of the whole history in an enclosing transaction.
  - A value added to a type that existed before, such as of another schema, stays unusable in both.
  - `assertUp` of the migration that adds the value cannot use it, since the test adds it in a nested level.

## Changes outside a transaction

- With `outsideTransaction: true`, `verifyMigrations` also verifies the [changes outside a transaction](../migrations.md#changes-outside-a-transaction) ([decision](../../decisions/migrations/verifying-changes-outside-a-transaction.md)).
  It first verifies the whole history as without the option, so that the option only adds checks, and then applies the history again in a [session](../transactions.md#sessions) on a new schema, which it drops at the end, also after a failure.
  - It rejects in a transaction block before any statement, and a database created with `test: true` rejects it outside the [tests that commit](../testing.md#copies-of-the-database).
  - What the migrations change outside the schema stays, so the documentation tells to call it in a test that commits, whose database is dropped with changes such as extensions, and to verify migrations that create roles, which belong to the whole server, on a temporary server.
  - Both schemas have one name, since definitions that name the schema compare only then.
- In the session, each sequence of migrations without changes outside a transaction applies in one transaction at `READ COMMITTED`, as in [`migrate`](applying.md).
  It stops after the last migration with such changes, and starts no session for a history without them, or with them only for `down` of irreversible migrations.
- It runs `up`, `down`, and `up` again of a migration with such changes, or only `up` of an [irreversible](#irreversible-migrations) one, leaving the schema to the next migration.
  - It runs the changes outside a transaction of all the steps for a direction, and then all of them again, since they must be safe to run again after they succeed but the record of their migration fails, and requires after each of the two runs the structure that `up`, or the rollback by `down`, gave in the transaction.
  - It requires the same after a direction without a change outside a transaction, since a `down` that undoes `up` in one transaction may not undo `outsideTransaction.up`.
    That direction runs in a transaction of its own, also `up`, which `migrate` runs with the migrations beside it, so the session rejects a migration that needs the state of the transaction of another one, such as its temporary table, which `migrate` of one migration at a time rejects too.
  - Both runs are in one session, and it does not check that a change is safe to run again after it fails halfway, such as after a failed `CREATE INDEX CONCURRENTLY`.
- It drops the schema through the pool after the session ends, since the connection of the session may be lost, as the role that created it, since a migration may leave another role on the connection.
  A session that cannot start leaves nothing to drop, and a failure to drop suppresses the error of the verification in a `SuppressedError`.
- Migration tests run only in the first verification, by the changes in a transaction, since each needs a nested level that rolls back ([backlog](../../../backlog/migration-tests-of-changes-outside-a-transaction.md)).
