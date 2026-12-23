# An option that verifies changes outside a transaction

`verifyMigrations` runs in a transaction that rolls back, where a step runs `up` and `down`, while production runs its changes outside a transaction.
With the option `outsideTransaction`, a second pass after that transaction runs those changes, in a schema that it commits to and then drops:

```ts
testWithCommits("migrations outside a transaction", () =>
  verifyMigrations(db, migrations, { outsideTransaction: true }),
)
```

One call checks the parts of the contract of such a change that need no failure halfway: it builds and undoes the same structure as `up` and `down`, and can run again after it succeeds.
The call must run outside a transaction, on a database that the project discards, such as in a test that commits, whose database takes longer to create than a test transaction to start; it checks all that a call without the option does, so it can take the place of the test in a test transaction.

## Choosing by the context of the call

`verifyMigrations` could run the changes outside a transaction whenever it is called outside a transaction block, as `migrate` does, with no option.
But such a call on a `Driver`, or on a `Database` created without `test: true`, rolls back everything, and would start to leave what the migrations change outside the schema, such as an extension or a role, on a database that the caller may keep.

## Tests of the project

A project could migrate a database of its own, roll it back, and migrate it again in a test that commits, without an API of the migrator.
`prepare` of `wrapTestWithCommits` usually migrates already, so that `up` outside a transaction runs in every such project.
Such a test does not run a change again after it succeeds, since the migrator has recorded it, and compares no structures: `checkStructure` rejects structures of different schemas, so the project would have to build both forms in one schema.

## One pass that commits

One pass could verify each migration in the session, committing it before the next one, without applying the history twice.
But a call of `migrate` runs the migrations between changes outside a transaction in one transaction, where PostgreSQL rejects what it accepts after a commit, such as `ALTER TABLE` of a table with pending events of a deferred constraint, so committing each migration would hide such an error.
