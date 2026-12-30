# `deferrable` ignored by nested transactions

`deferrable: true` makes a `SERIALIZABLE READ ONLY` transaction wait, when it takes its first snapshot, for one with which it can neither fail with a serialization failure nor cause one.
PostgreSQL sets it only for a whole transaction and rejects `SET TRANSACTION DEFERRABLE` in a savepoint.

A nested transaction therefore ignores the option, as PostgreSQL ignores it for a transaction that is not `SERIALIZABLE READ ONLY`.
Such a nested transaction can fail with a serialization failure, which fails the whole transaction, so the caller of the outermost one runs it again, as without the option.

## Rejecting it unless the transaction is deferrable

A nested transaction could reject when its transaction is not deferrable, as one with another `isolation` does.
The caller would learn that the transaction can still fail with a serialization failure.
In a test transaction, every transaction of the tested code is nested, and the test helpers do not make a test transaction deferrable, so with the default settings of PostgreSQL a report with `deferrable` could be tested only by tests that commit.

## The same check, except for the outermost transaction of the tested code

The outermost transaction of the tested code could ignore the option in a test transaction, and every other nested transaction reject when its transaction is not deferrable.
The tested code could then run in a test transaction.
Each level would have to keep whether its transaction requested `deferrable`: PostgreSQL reports the mode of the test transaction, which can differ from the one that the tested code requested, so a transaction nested in the tested one could otherwise reject in a test and not in production.
