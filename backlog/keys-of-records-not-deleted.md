# Keys unique among the records that are not deleted

A table with [soft delete](../docs/orm/soft-delete.md) needs a key backed by a partial index, such as `CREATE UNIQUE INDEX ON "user" (email) WHERE deleted_at IS NULL`, so that a deleted record does not reserve its value.
Until then, `findSchemaMismatches` rejects such an index as the index of a key, and `onConflict` cannot name it.

- Decide how a table declares such a key.
- A query that relies on such a key must keep its predicate, whatever it does with the rows: reject `includeDeleted` and `onlyDeleted` both before and after `findBy` by the key, on a relation `one` whose target key it is, and before an insert with `onConflict` on it.
  The number of the rows is checked after the statement, so `use(onlyDeleted).findBy({ email }).delete({ hard: true })` would delete several records before it rejects.
  A search by the column alone is `where({ email })`.
  - `derive` drops `foundKey`, such as in `findBy({ email }).optional()`, so the node must record the reliance apart from it.
- A relation `one` may target such a key, but not with `required: true`, since a foreign key cannot reference a partial index.
- `ON CONFLICT (email) WHERE deleted_at IS NULL DO UPDATE SET ... WHERE target.deleted_at IS NULL` needs both predicates: the first chooses the index, for which PostgreSQL also takes a unique index of `(email)` without a predicate, and the second keeps the deleted records unchanged.
  Test a table that has both indexes.
