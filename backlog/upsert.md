# Upsert

What [`upsert`](../contributing/architecture/mutations.md#upserts) and [`onConflict`](../contributing/architecture/mutations.md#conflicts) of an insert do not cover:

- Telling an inserted row from an updated one, which `old` of [values before an update](values-before-an-update.md) gives on PostgreSQL 18.
- Inserting a record or returning the existing one unchanged, with values that only a new record takes, such as the raw data of an event that arrives twice, or the name of a user who signs in for the first time.
  `doNothing` returns nothing for an existing record, and `upsert` sets its values on both.
  - An action of `onConflict` beside `doNothing`, `merge`, and `update` could give it by `ON CONFLICT DO SELECT`, as [`upsert` without values](../contributing/decisions/mutations/upsert-without-values.md) does, which requires PostgreSQL 19.
  - Do not replace it by an update that changes nothing, which fires triggers and writes a row version.
- A [partial unique key](partial-unique-keys.md) as the conflict target, such as of the records that are not soft-deleted, whose predicate `ON CONFLICT` requires, as the SQL target of `onConflict` of Orchid ORM does ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/create.md#onconflict)).
- A condition of the update, `DO UPDATE ... WHERE`, such as to save a field by its ID only when the existing field belongs to the same form.
  - An existing record that does not meet it stays unchanged, as a deleted record of a table with [soft delete](../contributing/architecture/mutations.md#soft-delete) does: `insert` and `upsert` reject with `NotFoundError`, and `insertMany` skips the record.
  - To allow it instead, add `optional` of a mutation, called after the action of `onConflict` or after `upsert`, for both the condition and soft delete.
  - Decide how to write the condition, such as by `where` before `upsert`, which `upsert` rejects.
