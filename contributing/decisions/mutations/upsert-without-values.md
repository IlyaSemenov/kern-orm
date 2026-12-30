# Upsert without values by `DO SELECT`

An `upsert` without values, such as of an empty PATCH, leaves the existing record unchanged, or inserts a missing one with its defaults, by `ON CONFLICT ... DO SELECT` of PostgreSQL 19.

```ts
await db.formSettings.findBy({ formId }).upsert({}).select("theme")
```

```sql
-- Chosen
INSERT INTO "form_settings" AS "form_settings" ("form_id") VALUES ($1)
ON CONFLICT ("form_id") DO SELECT
RETURNING "form_settings"."theme" AS "theme"

-- An update of the key to itself
INSERT INTO "form_settings" AS "form_settings" ("form_id") VALUES ($1)
ON CONFLICT ("form_id") DO UPDATE SET "form_id" = "excluded"."form_id"
RETURNING "form_settings"."theme" AS "theme"

-- A select after DO NOTHING
WITH "inserted" AS (
  INSERT INTO "form_settings" ("form_id") VALUES ($1)
  ON CONFLICT ("form_id") DO NOTHING
  RETURNING "theme"
)
SELECT "theme" FROM "inserted"
UNION ALL
SELECT "theme" FROM "form_settings" WHERE "form_id" = $1 AND NOT EXISTS (SELECT FROM "inserted")
```

`doSelect` of `onConflict` is the same insert with values that only a new record takes.

It is one statement that, in `READ COMMITTED`, gives the record also when a concurrent transaction inserts it, and does not write the existing row or fire its `UPDATE` triggers; in stricter isolation levels, such a conflict rejects with a serialization failure, as with `DO UPDATE`.

- An update of the key to itself also runs on PostgreSQL 18 and gives the record as reliably, but writes a new version of the existing row and fires `UPDATE` triggers, such as of `updated_at`, for a request that changes nothing.
- A select after `DO NOTHING` in one statement also runs on PostgreSQL 18 and leaves the existing row untouched, but reads the snapshot of the statement, so in `READ COMMITTED` it misses a record that a concurrent transaction inserts after the statement starts, and the `upsert` would reject with `NotFoundError`.
- Rejecting an `upsert` without values leaves a check such as `if (Object.keys(values).length > 0)` to the code that passes the values of a request, and `onConflict` with `doNothing` instead of it does not give the existing record.

## Before PostgreSQL 19

PostgreSQL 18 lacks `DO SELECT`, so on a database that states an older version by `postgresVersion` of `createDatabase`, `DO NOTHING` and the select run as two statements of one transaction:

```sql
INSERT INTO "form_settings" AS "form_settings" ("form_id") VALUES ($1)
ON CONFLICT ("form_id") DO NOTHING
RETURNING "form_settings"."theme" AS "theme"

-- Without a row
SELECT "form_settings"."theme" AS "theme" FROM "form_settings" AS "form_settings"
WHERE "form_settings"."form_id" = $1
```

In `READ COMMITTED`, the select has a snapshot of its own, so it reads the record of a concurrent transaction that the insert waited for; in stricter isolation levels, the insert rejects with a serialization failure, as `DO SELECT` does.
Both were checked on PostgreSQL 17.12, 18.7, and 19.0.
It costs a second roundtrip for an existing record, and `BEGIN` and `COMMIT` outside a transaction, and takes only values for the key, which the select repeats, and one record.
A select by the set of the keys of several records returns each existing record once, so `insertMany` would also require preserving repeated keys and combining the existing records with the inserted ones, to give what `DO SELECT` does.

- An error that names the required version costs nothing to maintain, but leaves each call site of an application on PostgreSQL 17 to write the two queries.
- The one statement of `DO NOTHING` and the select, run again when it gives no row, saves a roundtrip for most existing records, but cannot tell a missed record from a deleted one of a table with soft delete, so it repeats the insert with its triggers for such a record.
- An option of `toSQL` and of the compiler, by which each chooses the statement, has no single statement to choose for this insert.

The application states the version, and the default is PostgreSQL 19, so an application on an older server that omits it fails at its first such insert, with a hint to state it when the error of the client gives the position of the syntax error.

- A default of PostgreSQL 17 costs the applications on PostgreSQL 19 that omit the version the second statement and the transaction, without a sign of it, and rejects their inserts whose key is a query or an expression.
- Reading the version from the server before the first such insert leaves nothing to omit, but adds a statement to an `upsert` that promises one, with errors that `recover` must keep from its handler, and a cached version is wrong for a pool over servers of different versions or after a failover to another one.
  Concurrent inserts also cannot share one pending read: a transaction would wait for a read that waits for the connection of that transaction.
  It is worth this when more kinds of queries depend on the version.
