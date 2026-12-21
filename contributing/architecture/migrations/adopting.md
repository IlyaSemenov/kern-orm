# Adopting a schema of another migrator

- `adoptOrCreate` (`src/helpers/adopt-or-create.ts`) combines the steps that build a schema into one step with `adopt`.
  `when` chooses between adopting the schema and running the step, the optional `require` rejects a schema that is not ready to adopt, the optional `up` changes an adopted schema, and `checkStructure` and `acceptDifference` control the check of its structure.
  `migrate` and the `up` of `redo` read `adopt`; `rollback` runs its `down` also on an adopted target, and `verifyMigrations` checks it as any other step, without adopting.
- A step with `adopt` must be the only step of its migration, since its check covers the whole schema, and has no `outsideTransaction`, whose changes would run without the check.
- `runMigrations` of `migrate.ts` calls `adoptSchema` (`src/adoption.ts`) before it runs `up` of such a step, under the lock and in the transaction of the migrations, and records the key without running the step on the target when `adoptSchema` returns `true`.
  - The step runs on a target that had the table of versions of the history before the call, without asking `when`: a rollback may have dropped the objects of the step and kept those that `when` looks for.
  - It also runs on a target for which `when` gives `false`, such as a new one.
    The search path of `when` leaves out the later schemas of the history: otherwise, a table of a previous migrator in `public` could make `when` give `true` for the empty schema of a new tenant.
    A result of `when` other than one boolean rejects, since a mistake in it would choose silently.
  - `require` is evaluated as `when` is, with the same search path and the same demand for one boolean, and `false` rejects with a `MigrationError`.
    It runs before `up`, which may drop the tables that it reads, and also with `checkStructure: false`.
  - `up` of `adopt` runs before the comparison, so that the comparison checks its result.
  - With `checkStructure: false`, the adoption ends there, so `acceptDifference` with it rejects.
    Otherwise, a target with differences that `acceptDifference` does not accept rejects with a `MigrationError` that lists them, and the transaction rolls back.
  - The comparison leaves out the table of versions of the history, but not those of other histories of the target or of the previous migrator, which `up` drops or `acceptDifference` accepts.
- The structure to compare with comes from the step, which runs in a temporary schema of the target database, as `verifyMigrations` runs migrations, and rolls back ([decision](../../decisions/migrations/adopting-in-the-first-migration.md)).
  - One server describes both schemas, so the comparison does not depend on the version of PostgreSQL.
  - Both descriptions are those of [`describeStructure`](verification.md), whose search path leaves out both schemas, so that every definition names its schema.
    The name of the temporary schema is random, so replacing it as text with the name of the target schema changes nothing else.
  - The schema itself is left out, since a migration sets neither its owner nor its privileges.
  - The objects belong to the role that migrates: a target whose objects belong to another role differs, since later migrations could not change them.
  - An object for each extension that the step creates makes a target without it differ, since descriptions leave out the objects of extensions.
  - Default privileges of the target schema, set by `ALTER DEFAULT PRIVILEGES IN SCHEMA`, do not apply in the temporary schema, so the privileges that they gave differ unless the step grants them.
  - An error of a function of `adopt` or of the check is a `MigrationError` too.
- The search path of the step in the temporary schema lists the target schema after the temporary one only when the target schema has an extension, which the step may use, such as `citext`.
  Then a name that the temporary schema lacks, including the name of an object that the step creates later, reaches the target, as a name qualified with the target schema always does.
  - The target is described before the step runs, so a change that the step makes there does not hide a difference.
  - The rollback undoes such a change, except `setval` and `nextval` of a sequence, and releases its locks.
