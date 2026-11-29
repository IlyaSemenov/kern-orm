import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { toSnakeCase } from "../table/snake-case"
import { createTableFactory } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import type { NamedRows } from "./rows-of"
import { rowsOf } from "./rows-of"

const { declareTable, declareRows } = createTableFactory({ columnName: toSnakeCase })

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  queueName: t.text,
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

/** Rows of a job that a statement returns with the claim that it failed under. */
const failedJob = declareRows({
  ...job.columns,
  failedClaimId: t.bigint,
})

/** Rows of the key of a job. */
const jobId = declareRows({
  id: t.integer,
})

/** Rows whose columns take the keys by which declared rows and an alias are told, which named rows must not read as their own. */
const declarationLike = declareRows({
  kind: t.text,
  columns: t.text,
})

const schema = defineSchema({ job })

/** Returns the insert of a job that retries each job of `failed` under the key of its claim. */
function insertRetriesSql(failed: NamedRows<typeof failedJob>) {
  return sql`INSERT INTO ${schema.job} (id, queue_name, run_at) SELECT ${failed.failedClaimId}::integer, ${failed.queueName}, ${failed.runAt} FROM ${failed} RETURNING id`
}

describe("named rows", () => {
  const { driver } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })

  it("render their name without a PostgreSQL schema and their columns by physical names qualified by the name", () => {
    const s = rowsOf(failedJob, "s")

    expect(
      db.$query`WITH ${s} AS (UPDATE ${db.job} SET locked_by = NULL RETURNING *, 7::bigint AS failed_claim_id) SELECT ${s.id}, ${s.queueName}, ${s.failedClaimId} FROM ${s} WHERE ${s.lockedBy.isNull()}`.toSQL()
        .text,
    ).toBe(
      'WITH "s" AS (UPDATE "app"."job" SET locked_by = NULL RETURNING *, 7::bigint AS failed_claim_id) SELECT "s"."id", "s"."queue_name", "s"."failed_claim_id" FROM "s" WHERE ("s"."locked_by" IS NULL)',
    )
  })

  it("take separate names for a common table expression and its alias in FROM", () => {
    const returned = rowsOf(failedJob, "returned")
    const r = rowsOf(failedJob, "r")

    expect(
      db.$query`WITH ${returned} AS (SELECT *, 7::bigint AS failed_claim_id FROM ${db.job}) SELECT ${r.id} FROM ${returned} AS ${r} WHERE ${r.failedClaimId} > 0`.toSQL()
        .text,
    ).toBe(
      'WITH "returned" AS (SELECT *, 7::bigint AS failed_claim_id FROM "app"."job") SELECT "r"."id" FROM "returned" AS "r" WHERE "r"."failed_claim_id" > 0',
    )
  })

  it("give a function that takes them by type their name and their columns", () => {
    const s = rowsOf(failedJob, "s")
    const i = rowsOf(jobId, "i")

    expect(
      db.$query`WITH ${s} AS (SELECT *, 7::bigint AS failed_claim_id FROM ${db.job}), ${i} AS (${insertRetriesSql(s)}) SELECT ${i.id} FROM ${i}`.toSQL()
        .text,
    ).toBe(
      'WITH "s" AS (SELECT *, 7::bigint AS failed_claim_id FROM "app"."job"), "i" AS (INSERT INTO "app"."job" (id, queue_name, run_at) SELECT "s"."failed_claim_id"::integer, "s"."queue_name", "s"."run_at" FROM "s" RETURNING id) SELECT "i"."id" FROM "i"',
    )
  })

  it("do not shadow a source of a query whose fragment of sql names them without a reference to their columns", () => {
    const query = db.job
      .where(row => sql`EXISTS (SELECT FROM ${rowsOf(jobId, "job")} WHERE id <> ${row.id})`)
      .select("id")

    expect(query.toSQL().text).toBe(
      'SELECT "job_2"."id" AS "id" FROM "app"."job" AS "job_2" WHERE EXISTS (SELECT FROM "job" WHERE id <> "job_2"."id")',
    )
  })

  it("reject the name of the row proposed for insertion in an insert that updates a conflicting row", () => {
    const rows = rowsOf(jobId, "excluded")
    const upsert = db.job
      .insert({ id: 1, queueName: "mail", runAt: "2026-01-15T07:00:00Z" })
      .onConflict("id")
      .update((_existing, excluded) => ({
        lockedBy: sql(
          t.text,
        )`(WITH ${rows} AS (SELECT ${excluded.id} AS id) SELECT 'worker' FROM ${rows})`,
      }))

    expect(getThrownError(() => upsert.toSQL())).toEqual(
      new Error(
        'An alias "excluded" of SQL text is reserved for the row proposed for insertion in ON CONFLICT DO UPDATE; give its source another alias',
      ),
    )
  })

  it("have the references to their columns as their only enumerable properties, also of columns under the keys by which declared rows are told", () => {
    const s = rowsOf(failedJob, "s")

    expect(Object.keys(s)).toEqual(["id", "queueName", "runAt", "lockedBy", "failedClaimId"])
    expect(Object.isFrozen(s)).toBe(true)

    const d = rowsOf(declarationLike, "d")

    expect(Object.keys(d)).toEqual(["kind", "columns"])
    expect(db.$query`SELECT ${d.kind}, ${d.columns} FROM ${d}`.toSQL().text).toBe(
      'SELECT "d"."kind", "d"."columns" FROM "d"',
    )
  })

  it("reject a table, a table of aliasOf, named rows, and a name that is not a non-empty string", () => {
    const notRows = new TypeError("rowsOf takes rows of declareRows")

    expect(getThrownError(() => rowsOf(job as never, "j"))).toEqual(notRows)
    expect(getThrownError(() => rowsOf(db.job as never, "j"))).toEqual(notRows)
    expect(getThrownError(() => rowsOf(aliasOf(job, "j") as never, "j"))).toEqual(notRows)
    expect(getThrownError(() => rowsOf(rowsOf(failedJob, "s") as never, "r"))).toEqual(
      new TypeError(
        "rowsOf takes rows of declareRows, not rows of rowsOf; pass their declaration again for another name",
      ),
    )
    expect(getThrownError(() => rowsOf(failedJob, ""))).toEqual(
      new TypeError("rowsOf takes a name as a non-empty string"),
    )
    expect(getThrownError(() => rowsOf(failedJob, undefined as never))).toEqual(
      new TypeError("rowsOf takes a name as a non-empty string"),
    )
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE TABLE job (
        id integer PRIMARY KEY,
        queue_name text NOT NULL,
        run_at timestamptz NOT NULL,
        locked_by text
      );
      INSERT INTO job VALUES (1, 'mail', '2026-01-15T07:00:00Z', NULL), (2, 'idle', '2026-01-15T07:00:00Z', NULL);
    `),
  )

  const db = bindSchema(schema, database)

  it("pass a column that RETURNING adds to an insert of the next common table expression", () =>
    testTransaction(async () => {
      const s = rowsOf(failedJob, "s")
      const i = rowsOf(jobId, "i")

      const rows = await db.$query`
        WITH ${s} AS (
          UPDATE ${db.job} SET locked_by = 'failed' WHERE id = 1
          RETURNING *, 41::bigint AS failed_claim_id
        ), ${i} AS (${insertRetriesSql(s)})
        SELECT ${s.id} AS id, ${s.lockedBy} AS "lockedBy", ${s.failedClaimId} AS "failedClaimId", ${i.id} AS "retryId"
        FROM ${s} CROSS JOIN ${i}
      `.select({
        id: t.integer,
        lockedBy: t.text.nullable(),
        failedClaimId: t.bigint,
        retryId: t.integer,
      })

      expect(rows).toEqual([{ id: 1, lockedBy: "failed", failedClaimId: 41n, retryId: 41 }])
      expect(await db.job.find(41).select("queueName").get("queueName")).toBe("mail")
    }))

  it("read a common table expression under its alias in FROM", () =>
    testTransaction(async () => {
      const returned = rowsOf(failedJob, "returned")
      const r = rowsOf(failedJob, "r")

      const ids = await db.$query`
        WITH ${returned} AS (SELECT *, 7::bigint AS failed_claim_id FROM ${db.job})
        SELECT ${r.id} FROM ${returned} AS ${r} WHERE ${r.failedClaimId} > 0 ORDER BY ${r.id}
      `.pluck(t.integer)

      expect(ids).toEqual([1, 2])
    }))
})
