# Migration tests of changes outside a transaction

`verifyMigrations` with [`outsideTransaction`](../contributing/architecture/migrations/verification.md#changes-outside-a-transaction) runs the changes outside a transaction on tables without the rows of migration tests, which run `up` and `down`, so nothing checks how such a change treats existing rows, such as a backfill in batches or a unique index built concurrently on duplicates.

- A migration test that commits cannot roll back to the schema before its migration.
  Decide how each test gets that schema, such as by applying the migrations before it to a temporary schema of its own.
- Decide whether every migration test of a migration with such changes runs both forms, or a test chooses one.
- With `assertUpError`, the test could apply the migration again after its assertion removes the cause, which would check that the change is safe to run again after it fails.
- `outsideTransaction: true` runs migration tests in a transaction, so committing them, which runs the code of the tests and the migrations again, is a separate choice.
