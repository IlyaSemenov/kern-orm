# Extensions

- `createExtension` has `down: null`, since an extension belongs to the whole database, such as to every tenant.
  - It checks `pg_extension` in a `DO` block rather than running `CREATE EXTENSION IF NOT EXISTS`, which sends a notice of an existing extension that postgres.js logs, at every new tenant of a history that creates one.
  - When the extension is missing, it takes a transaction-level advisory lock and checks again, so that migrations of different targets that create one extension at once wait for each other instead of failing on the unique index of `pg_extension`.
    The second check sees an extension that another transaction committed meanwhile under `READ COMMITTED`, since each statement of the block takes a new snapshot.
  - With `schema`, it creates that schema under the lock when it is missing, before the extension, and keeps it on rollback, since it belongs to the whole database as the extension does.
    It checks `pg_namespace` before `CREATE SCHEMA IF NOT EXISTS`, which would send a notice of an existing schema, and keeps `IF NOT EXISTS` for a schema that something other than a migration has created meanwhile.
  - One key locks all extensions, so that histories that create several extensions in different orders do not deadlock.
    A transaction that migrates several targets holds the lock until it ends, so it can deadlock with a process that migrates one of them and creates another missing extension; PostgreSQL detects the deadlock and fails one transaction, as for two transactions that migrate the same targets in different orders.
  - The body of the block is quoted with a dollar tag that the names do not contain.
  - Without `schema`, the extension goes to the target schema, and the migrations of another schema miss it once it exists; a history that applies to several schemas, such as of tenants, or to the schema of the verification, must pass a schema of its own and list it in its `searchPath`.
