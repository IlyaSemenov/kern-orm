# Helpers

- Helpers (`src/helpers/`) build steps of typical changes, such as `createTable` and `changeColumn`, as plain steps of SQL text, so that they combine in the array of a migration with steps of its own.
  A step with changes outside a transaction, such as of `createIndex` with `concurrently`, has functions there.
- A project writes its own helpers with the public primitives that the built-in helpers use:
  - the `sqlText` tag of `kern-db`, with `identifier` for names and `literal` for values, to build SQL text for a step ([decision](../../decisions/migrations/sql-scripts.md)), which the root of `kern-migrations` re-exports with `sql`, `joinSql`, and `unsafeSql`;
  - `invertStep`, which swaps `up` and `down`, also of the changes outside a transaction, and rejects a step with `adopt` and a step whose `down` is missing or `null`.
    So a drop helper built from a helper that has nothing to undo, such as `createExtension`, fails instead of applying nothing;
  - `combineSteps`, which makes one step that runs the `up` of the steps in order and their `down` in reverse order; it has no `down` when one of them has none, and `null` in a direction when all of them have `null` there.
    Changes of a direction that are all SQL text join into one script with each semicolon on a line of its own, so that a script that ends with a line comment does not comment it out; other changes run in order from a function.
    The changes outside a transaction run in order from a function also when all of them are SQL text, since PostgreSQL runs a script of several statements in one transaction.
    It takes the steps that can share a migration by their [changes outside a transaction](../migrations.md#changes-outside-a-transaction).
    It rejects a step with [`adopt`](adopting.md), which must be the only step of its migration.
  - `invertStep` and `combineSteps` reject a value that is not a step, as loading a migration does, since the step they return would hide a problem such as a misspelled `down`.
- The SQL that a helper builds never changes, except to fix SQL that fails or does other than its arguments describe: applied migrations call the same helper on new targets, and a change of its SQL would change what they do there.
  A new behavior requires a new helper or option; the helpers of a project must follow the same rule.
- Helpers that build the SQL of steps quote the names they take as arguments or keys and never qualify them with a schema, which the search path of the migration gives.
  [`buildTriggerModesSql` and `readTriggerModes`](helpers/triggers.md), which serve code outside a migration, take the schema of the table as their `schema` option.
  They quote enum labels with `literal`.
  They insert SQL text, such as definitions, conditions, defaults, and the elements of an index, as it is.
  They take such SQL as a string or a fragment of `kern-db`, which they render with `sqlText` when they are called, so that a fragment with a parameter fails before the migration runs, and compare and parse SQL, such as the defaults of `changeColumn` and the elements of `createIndex`, by its rendered text ([decision](../../decisions/migrations/fragments-as-sql-of-helpers.md)).
  They recognize a fragment by the class of their own copy of `kern-db`, as [package compatibility](../compatibility.md) describes, and reject another value in place of SQL.
  The root of `kern-migrations` re-exports the functions of `kern-db` that build SQL without parameters, `sqlText`, `sql`, `joinSql`, `identifier`, `literal`, and `unsafeSql`, of that copy, so that a migration builds the fragments of helpers with imports of `kern-migrations` alone ([decision](../../decisions/migrations/sql-functions-of-the-migrator.md)); a query of the database of a migration takes the fragments of the copy of its target, as its types.
  `defineView`, `defineFunction`, and `defineTrigger` keep the SQL of fragments as strings, so that a later migration that imports the definition reads SQL.
  They end SQL text that contains `--` with a line break when they write SQL after it on its line, such as a comma, `USING`, `DEFAULT`, or `)`, so that a line comment at its end does not comment that out; they leave other SQL on its line, which keeps the usual statements as they read.
- They add no `IF EXISTS`, `IF NOT EXISTS`, or `CASCADE`, except `createExtension`, so that a `down` that does not match its `up` fails instead of passing or dropping dependent objects.
  The changes outside a transaction of [`concurrently`](helpers/indexes.md) check the catalog instead, since they must be safe to run again, so the `up` and `down` that a transaction runs catch such a mismatch.
- A helper checks its arguments when it is called, such as when the module of its migration loads, so that a mistake it finds fails the migration before anything runs; PostgreSQL checks the SQL text that it takes when the step runs.
  `identifier` rejects an empty name, so that a name left blank fails before the migration runs.
  By the [conventions of argument checks](../../conventions/argument-checks.md), helpers reject unknown options, including unknown properties of column definitions, of states of columns and sequences, and of parameters of functions.
- A helper that drops an object is `invertStep` of the helper that creates it, with the same arguments, which give the definition that its `down` creates again.
  Dropping a table or a column also drops its indexes and constraints, and the definition restores only what it describes, so a migration must drop standalone indexes and constraints with their own steps before, or a constraint in `dropConstraints` of the same `alterTable`, and describe each constraint once.

## Helpers by database object

- [Tables, columns, and constraints](helpers/tables.md): `alterTable` and the helpers of columns and constraints, such as the order of its actions, `initialDefault`, and `changeColumn`.
- [Indexes](helpers/indexes.md): the names that `createIndex` gives and requires, `createSingletonIndex`, and the changes outside a transaction of `concurrently`.
- [Sequences](helpers/sequences.md): the numbers of the options of sequences and the states that `changeSequence` compares.
- [Views](helpers/views.md): view definitions, `replaceView` and its rollback, and the options of a view.
- [Functions](helpers/functions.md): function definitions and their parameters, `replaceFunction`, and the pair of `recreateFunction` that keeps the owner and the privileges.
- [Triggers](helpers/triggers.md): trigger definitions and the modes of triggers that `changeTriggerModes`, `buildTriggerModesSql`, and `readTriggerModes` change and read.
- [Extensions](helpers/extensions.md): how `createExtension` creates an extension and its schema once for the whole database.
