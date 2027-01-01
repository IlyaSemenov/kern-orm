# Partial unique keys

A key backed by a partial unique index, which holds among the records that meet a condition, such as the only active publication of a form, `CREATE UNIQUE INDEX ON publication (form_id) WHERE status = 'active'`, or the only one that is not revoked, `... WHERE revoked_at IS NULL AND deleted_at IS NULL`, which a relation `one` of the form reads.

A key can already declare the conditions `IS NOT NULL` of its columns and `IS NULL` of the column of [soft delete](../docs/orm/soft-delete.md#reusing-the-keys-of-deleted-records) ([decision](../contributing/decisions/schemas/predicates-of-unique-keys.md)).
With another condition, `findSchemaMismatches` rejects the index as that of a key, `onConflict` cannot name it, and a relation `one` cannot rely on it.

## Preliminary decisions

- A table declares such a key as `unique: [{ columns: ["formId"], where: { revokedAt: null, deletedAt: null } }]`; `where` also takes constants, and `notNull` of a column outside the key, such as `{ columns: ["email"], where: { verifiedAt: notNull } }`.
- The condition is an object of columns with constants or `null`, as `where` of a [relation](../docs/orm/schemas.md#relations-with-a-condition) takes, or with `notNull`, so that a query tells whether it has the condition by comparing columns and values rather than SQL.
- Such a key is not among `keys.unique` of the table, whose keys identify a record in an ordinary query of the table, but in a member of its own.
- A query that relies on such a key must keep its condition, as one that relies on a key of the records that are not deleted [keeps the default scope](../contributing/architecture/queries/filters.md#scoped-keys).
- A relation `one` may target such a key when its `where` and the default condition of soft delete together include the condition of the key, but not with `required: true`, since a foreign key cannot reference a partial index.
- `DO UPDATE` needs the condition twice: the target chooses the index, for which PostgreSQL also takes a unique index of the columns without a predicate, and `WHERE` of the action keeps the records that do not meet the condition unchanged.
- The constants of the predicate of the target are SQL literals: with a parameter, PostgreSQL cannot tell in a generic plan that the condition implies the predicate, and rejects the insert with SQLSTATE `42P10` unless another index, such as a full one of the same columns, qualifies.
- Such keys can come in a minor version of 1.x.
  In a prototype, the option `unique` took objects of `columns` and `where` beside lists of columns, `TableKeys` got a last type parameter for them whose default `unknown` means none, and `one`, `findBy`, and `onConflict` accepted them in types; code that reads `keys.unique` did not see them.
  - `findBy` and `onConflict` check their columns by one type, `KeyCheck`, but only `findBy` may take a partial key by its columns alone.
  - `onConflict` took the key as an object, `onConflict({ columns: ["email"], where: { deletedAt: null } })`, by an overload before that of the columns.

## Open questions

- How `findSchemaMismatches` compares the declared condition with the predicate of the index, whose text PostgreSQL rewrites, such as `state = 'active'` of a `varchar` column into `state::text = 'active'::text`.
  `EXPLAIN` of an insert with the condition lets PostgreSQL compare them, also in a read-only transaction, but an error aborts the transaction unless a savepoint isolates it ([decision](../contributing/decisions/schemas/backing-of-keys.md)).
- Whether a key also declares `NULLS NOT DISTINCT` of its index.
  `ON CONFLICT` has no syntax for it, but `upsert` could then take `NULL` of the key, and `findSchemaMismatches` could check it.
