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

It is one statement that, in `READ COMMITTED`, gives the record also when a concurrent transaction inserts it, and does not write the existing row or fire its `UPDATE` triggers; in stricter isolation levels, such a conflict rejects with a serialization failure, as with `DO UPDATE`.
It gives up PostgreSQL 18, which lacks `DO SELECT`; an `upsert` with values does not need it.

- An update of the key to itself also runs on PostgreSQL 18 and gives the record as reliably, but writes a new version of the existing row and fires `UPDATE` triggers, such as of `updated_at`, for a request that changes nothing.
- A select after `DO NOTHING` also runs on PostgreSQL 18 and leaves the existing row untouched, but reads the snapshot of the statement, so in `READ COMMITTED` it misses a record that a concurrent transaction inserts after the statement starts, and the `upsert` would reject with `NotFoundError`.
- Rejecting an `upsert` without values leaves a check such as `if (Object.keys(values).length > 0)` to the code that passes the values of a request, and `onConflict` with `doNothing` instead of it does not give the existing record.
