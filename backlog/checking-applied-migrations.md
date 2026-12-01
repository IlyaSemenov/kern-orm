# Checking applied migrations

## Changed migrations

Detecting an applied migration that has changed since it was applied, as `migrate dev` of Prisma ORM rejects one and `migrate deploy` warns about it ([docs](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/migration-histories)).

What to compare is open: comparing the text of the module catches a change of that module, and comparing the SQL text of its steps catches a change of that SQL; a change inside an imported function, such as of the function outside a transaction of a helper, goes unnoticed when the module and the SQL text of its steps both stay the same.

## Drift of the database

Checking that a database has the structure that its applied migrations build, as `migrate diff` of Prisma ORM compares a database with a directory of migrations, which must then hold only the applied ones, and reports a difference by its exit code with `--exit-code` ([docs](https://www.prisma.io/docs/cli/v7/migrate/diff)).

`findTableMismatches` of kern-orm checks only the tables of a `Db`, and `verifyMigrations` already compares the structures of a schema before and after a rollback.
