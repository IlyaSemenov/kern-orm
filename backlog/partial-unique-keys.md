# Partial unique keys

A key backed by a partial unique index, which holds among the records that meet a condition:

- among the records that are not deleted, such as `CREATE UNIQUE INDEX ON "user" (email) WHERE deleted_at IS NULL` of a table with [soft delete](../docs/orm/soft-delete.md), so that a deleted record does not reserve its value;
- among the records in a state, such as the only publication of a form that is not revoked, `CREATE UNIQUE INDEX ON publication (form_id) WHERE revoked_at IS NULL AND deleted_at IS NULL`, which a relation `one` of the form reads.

Until then, `findSchemaMismatches` rejects such an index as the index of a key, `onConflict` cannot name it, and a relation `one` cannot rely on it.

## Preliminary decisions

- The condition is an object of columns with constants or `null`, as `where` of a [relation](../docs/orm/schemas.md#relations-with-a-condition) takes, so that a query tells whether it has the condition by comparing columns and values rather than SQL.
- Such a key is not among `keys.unique` of the table, which code reads as keys that hold for every record, but in a member of its own.
- A query that relies on such a key must keep its condition, whatever it does with the rows: reject `includeDeleted` and `onlyDeleted` both before and after `findBy` by the key, on a relation `one` whose target key it is, and before an insert with `onConflict` on it.
  The number of the rows is checked after the statement, so `use(onlyDeleted).findBy({ email }).delete({ hard: true })` would delete several records before it rejects.
  A search by the column alone is `where({ email })`.
  - `derive` drops `foundKey`, such as in `findBy({ email }).optional()`, so the node must record the reliance apart from it.
- A relation `one` may target such a key when its `where` and the default condition of soft delete together include the condition of the key, but not with `required: true`, since a foreign key cannot reference a partial index.
- `ON CONFLICT (email) WHERE deleted_at IS NULL DO UPDATE SET ... WHERE target.deleted_at IS NULL` needs both predicates: the first chooses the index, for which PostgreSQL also takes a unique index of `(email)` without a predicate, and the second keeps the records that do not meet the condition unchanged.
  Test a table that has both indexes.

- Such keys can come in a minor version of 1.x.
  In a prototype, the option `unique` took objects of `columns` and `where` beside lists of columns, `TableKeys` got a last type parameter for them whose default `unknown` means none, and `one`, `findBy`, and `onConflict` accepted them in types; code that reads `keys.unique` did not see them.
  - `findBy` and `onConflict` check their columns by one type, `KeyCheck`, but only `findBy` may take a partial key by its columns alone.
  - `onConflict` took the key as an object, `onConflict({ columns: ["email"], where: { deletedAt: null } })`, by an overload before that of the columns.

## Open questions

- How a table declares such a key, such as `unique: [{ columns: ["formId"], where: { revokedAt: null } }]`, and whether the condition of soft delete is implied or written.
- How `findSchemaMismatches` compares the declared condition with the predicate of the index, whose text PostgreSQL rewrites.
