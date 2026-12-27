# Steps outside a transaction without records of progress

A migration can have several steps with changes outside a transaction, such as `createIndex` with `concurrently` for several indexes, but no step that expects a transaction beside them, and the migrator records the migration in a statement of its own after the changes, with no record of progress in between.
After a failure, the next `migrate`, or `rollback` for the changes of `down`, runs the changes of all the steps again in the order of the direction, those of `down` from the last step, so each must be safe to run again, such as by checking the catalog for what an earlier attempt left.

The rule applies to each direction that the migration runs: a step whose `down` is `null` may stand beside a rollback outside a transaction.
A change that is safe to run again on its own may still not be after a later one, such as a drop of an index whose name the next step gives to another index; [verifying the changes](verifying-changes-outside-a-transaction.md) runs all of them twice, which finds a change that fails or gives another structure.

## One step outside a transaction

A migration could take only one step with changes outside a transaction, and several indexes would take a step whose function builds all of them, or one that `combineSteps` makes of theirs.
The requirement to run again would be in one place, but the array of the same steps reads the same and could mean nothing else, and an error could not tell which of the steps failed.

## Steps in a transaction among them

A migration could also hold steps that expect a transaction, as a migration of Django with `atomic = False`, one of node-pg-migrate with `noTransaction()`, and one of Rails with `disable_ddl_transaction!` run all their operations outside a transaction and run them all again after a failure.
A migration could then group all related changes, such as a column and its index.
Such a step, such as a change of data between two others, would run again after a later step fails, so it would have to be safe to run again too, which its author does not expect.

## A record of the steps done

The migrator could record each step that it finishes, in a column of the table of versions or in a table of its own, so that the next call resumes after the last one.
A migration applied in part would become a state of the target that `getMigrationStatus` reports, `rollback` would undo only its finished steps, and the step that failed would still have to be safe to run again, since its record follows its change.
None of the compared migrators records the progress of a migration.

## A record of a call in progress

The migrator could record a call of `rollback` or `redo` before it starts, so that running it again continues it rather than choosing the migrations from those applied then.
It would need a table of calls, the same record for `migrate`, and a rule for a call of another version of the application that finds the record; the records that `getMigrationStatus` reads tell whether `rollback` or `migrate` completes it.
