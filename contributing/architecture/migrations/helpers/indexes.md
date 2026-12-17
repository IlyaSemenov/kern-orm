# Indexes

- `createIndex` without `name` names the index as PostgreSQL names an index without a name, `<table>_<columns>_idx` of its key and `include` columns, so that `dropIndex` also finds an index that SQL created without a name.
  - It requires `name` when PostgreSQL would name the index otherwise: for an element that is not a lowercase column with an optional ordering, such as an expression, which PostgreSQL names `expr`; for a repeated column, which PostgreSQL numbers; and for a name longer than 63 bytes, which PostgreSQL truncates.
  - It reads an element as PostgreSQL does: words separated by the whitespace of SQL only, since PostgreSQL reads another space, such as U+00A0, as a character of a name, and the keywords of an ordering in ASCII letters of any case.
  - It never appends the number that PostgreSQL appends to a name that exists, so that a collision fails.
  - Elements of `include` must be columns, since PostgreSQL accepts neither expressions nor orderings there.
- `createSingletonIndex` builds the unique index of `(true)` that the ORM requires of a singleton table, since `upsert` finds the row by it.
  Without `name`, it names the index `<table>_singleton_idx`, and requires `name` when that name would be longer than 63 bytes.
  It has no `concurrently`, since the table has at most one row.
  `createTable` with `singleton` combines its step with that of `createSingletonIndex` of the table, so that `dropTable` of the same arguments creates the index again on rollback.
- `createIndex` and `dropIndex` with `concurrently` keep `up` and `down`, and add [changes outside a transaction](../../migrations.md#changes-outside-a-transaction) of `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY`, each a statement of its own.
  - They find the index and the table by their names with `to_regclass`, through the search path as `DROP INDEX` and `CREATE INDEX` find them, and check in `pg_index` that the index belongs to the table, so that dropping drops the index that the check found.
    `to_regclass` truncates a name to 63 bytes, as PostgreSQL truncates the name of an index.
  - They check the catalog rather than add `IF [NOT] EXISTS`, which sends a notice of what exists, and keeps an index that a failed build has left not valid.
  - They reject a name that finds another relation, such as an index of another table, also in an earlier schema of the search path, where it hides the index of the table, before they change anything: building would create an index that dropping cannot find, and dropping would leave the index while its migration is recorded as rolled back.
  - Building does nothing when the table has a valid index of the name, which an attempt whose record of the migration failed has built ([decision](../../../decisions/migrations/valid-index-counts-as-built.md)), and drops an index of the name that is not valid before building it.
  - Dropping does nothing when the name finds nothing.
  - They check the catalog with one statement of `execute`, which returns the state of the index as text, so that they decode it without the types of `kern-db/types`.
  - A partitioned table requires a step of its own: PostgreSQL rejects `CREATE INDEX CONCURRENTLY` of a partitioned table and `DROP INDEX CONCURRENTLY` of its index before they change anything ([decision](../../../decisions/migrations/concurrent-index-of-partitioned-table.md)).
