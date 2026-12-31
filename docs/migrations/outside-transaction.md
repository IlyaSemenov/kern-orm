# Migrations Outside a Transaction

To index a big table that your application keeps writing to, pass `concurrently` to `createIndex`: it builds the index with `CREATE INDEX CONCURRENTLY`, which does not block writes, outside a transaction, where PostgreSQL requires it.

```ts [src/migrations/0007_index_job_run_at.ts]
import { createIndex, defineMigration } from "kern-migrations"

export default defineMigration(createIndex("job", ["run_at"], { concurrently: true }))
```

Rolling back drops the index with `DROP INDEX CONCURRENTLY`; `dropIndex` takes `concurrently` too.

`migrate` commits the migrations before such a migration, builds the index outside a transaction, and then applies the migrations after it in a transaction of their own.
Put other changes, such as creating the indexed table, in migrations of their own.

To build several indexes in one migration, list their steps:

```ts [src/migrations/0008_index_job_queue.ts]
import { createIndex, defineMigration } from "kern-migrations"

export default defineMigration([
  createIndex("job", ["queue_id"], { concurrently: true }),
  createIndex("job", ["finished_at"], { concurrently: true }),
])
```

To replace an index with another one of the same name, drop it and build the new one in two migrations: in one migration, running it again after a failure would drop the new index too.

When the build fails, such as of a unique index on duplicate values, fix the cause and call `migrate` again: it drops the index that is not valid, which the failed build leaves, and builds it again, keeping the valid indexes that the migration has already built.

Inside a transaction, such as the one that [creates a tenant](./applying#tenants) or a [test transaction](../database/testing), `migrate` builds the index as without `concurrently`, which is quick on the empty tables of a new schema.
Migrate existing schemas outside a transaction, such as tenants at their first request when your requests run in transactions: inside one, `migrate` builds the index while it blocks writes to the table.

`concurrently` cannot index a partitioned table, which PostgreSQL indexes concurrently only partition by partition: index it with a [step of your own](#your-own-changes-outside-a-transaction).

## Your own changes outside a transaction

For another change that PostgreSQL rejects in a transaction, give a step `outsideTransaction` with the changes to run there instead of `up` and `down`.
Rolling back runs `outsideTransaction.down` the same way; a step without it rolls back with `down` in a transaction.

Keep `up` and `down` of the step, and make them build the same objects, with the same names, as the changes outside a transaction: `migrate` runs them inside a transaction.
When the change cannot be undone, such as a value added to an enum type, give the step [`irreversible: true`](./writing#sql-steps) instead of `down`, and no `outsideTransaction.down`.

Send each statement that PostgreSQL rejects in a transaction in a call of its own: PostgreSQL runs a script of several statements in one transaction.

Write the changes so that they can run again: when a change fails, or when the connection breaks after it succeeds and before the migration is recorded, the next `migrate`, or `rollback` for `outsideTransaction.down`, runs it again.
Check what an earlier attempt left: a failed `CREATE INDEX CONCURRENTLY` leaves an index that is not valid, which `IF NOT EXISTS` would keep.

A migration can have several such steps.
Give either all of its steps a change of `up` outside a transaction, or none, and the same for `down`; a step with `null` in a direction needs none there.
In a migration with an `irreversible` step, only `up` matters.
After a failure, all the changes of `up`, or of `down` in reverse order, run again, so each must be able to run again also after the ones that follow it.

To check that both forms build the same objects and that each change can run again after it succeeds, [verify them](./testing#verify-changes-outside-a-transaction) in a test.

::: details Example: an index of a partitioned table

PostgreSQL builds an index of a partitioned table concurrently only partition by partition: create the index of the table with `ON ONLY`, build the index of each partition concurrently, and attach it to the index of the table.
One function does it for both forms, with `CONCURRENTLY` outside a transaction and without it in one, so that both build the same indexes, and checks the catalog for what an earlier attempt left of each partition.
The step has no `outsideTransaction.down`, since PostgreSQL cannot drop the index of a partitioned table concurrently.

```ts
import type { MigrationDatabase } from "kern-migrations"
import { defineMigration } from "kern-migrations"
import { identifier, sql } from "kern-orm/db" // "kern-db" without the ORM
import * as t from "kern-orm/db/types" // "kern-db/types" without the ORM

const indexJob = (concurrently: boolean) => async (database: MigrationDatabase) => {
  const mode = concurrently ? sql`CONCURRENTLY ` : sql``
  await database.script("CREATE INDEX IF NOT EXISTS job_run_at_idx ON ONLY job (run_at)")
  // The partitions with what an earlier attempt left of their indexes.
  const partitions = await database.query`
    SELECT
      namespace.nspname::text AS schema,
      partition.relname::text AS table,
      naming.index::text AS index,
      index.indisvalid AS valid,
      attached.inhrelid IS NOT NULL AS attached
    FROM pg_inherits AS inheritance
    JOIN pg_class AS partition ON partition.oid = inheritance.inhrelid
    JOIN pg_namespace AS namespace ON namespace.oid = partition.relnamespace
    -- The cast to name truncates the name to 63 bytes, as PostgreSQL does.
    CROSS JOIN LATERAL (SELECT (partition.relname || '_run_at_idx')::name AS index) AS naming
    LEFT JOIN pg_class AS index_class
      ON index_class.relnamespace = partition.relnamespace AND index_class.relname = naming.index
    LEFT JOIN pg_index AS index
      ON index.indexrelid = index_class.oid AND index.indrelid = partition.oid
    LEFT JOIN pg_inherits AS attached ON attached.inhrelid = index.indexrelid
    WHERE inheritance.inhparent = 'job'::regclass
  `.select({
    schema: t.text,
    table: t.text,
    index: t.text,
    valid: t.boolean.nullable(),
    attached: t.boolean,
  })
  for (const partition of partitions) {
    // A partition may be in another schema, where PostgreSQL creates its index.
    const index = identifier(partition.schema, partition.index)
    const table = identifier(partition.schema, partition.table)
    if (partition.valid === false) {
      await database.script`DROP INDEX ${mode}${index}`
    }
    if (partition.valid !== true) {
      await database.script`CREATE INDEX ${mode}${identifier(partition.index)} ON ${table} (run_at)`
    }
    if (!partition.attached) {
      await database.script`ALTER INDEX job_run_at_idx ATTACH PARTITION ${index}`
    }
  }
}

export default defineMigration({
  up: indexJob(false),
  down: "DROP INDEX job_run_at_idx",
  outsideTransaction: { up: indexJob(true) },
})
```

:::
