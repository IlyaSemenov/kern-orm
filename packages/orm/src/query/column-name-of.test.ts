import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { TRUE } from "../expression/constants"
import type { AnyExpression } from "../expression/expression"
import { and } from "../expression/predicates"
import { sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { toSnakeCase } from "../table/snake-case"
import { createTableFactory } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnNameOf } from "./column-name-of"
import { rowsOf } from "./rows-of"

const { declareTable, declareRows } = createTableFactory({ columnName: toSnakeCase })

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

/** Rows of a job that a statement returns with the claim that it was locked under. */
const claimedJob = declareRows({
  ...job.columns,
  claimId: t.bigint,
})

const schema = defineSchema({ job })

describe("column name", () => {
  const { driver } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })

  it("names a column of a table of aliasOf by its physical name without the alias in the column list of an insert, a conflict, and its update", () => {
    const j = aliasOf(db.job, "j")

    expect(
      db.$query`INSERT INTO ${j} (${columnNameOf(j.id)}, ${columnNameOf(j.runAt)}) VALUES (1, now()) ON CONFLICT (${columnNameOf(j.id)}) DO UPDATE SET ${columnNameOf(j.runAt)} = excluded.${columnNameOf(j.runAt)} WHERE ${j.lockedBy.isNull()}`.toSQL()
        .text,
    ).toBe(
      'INSERT INTO "app"."job" AS "j" ("id", "run_at") VALUES (1, now()) ON CONFLICT ("id") DO UPDATE SET "run_at" = excluded."run_at" WHERE ("j"."locked_by" IS NULL)',
    )
  })

  it("names a column of rows of rowsOf by its physical name in the list of RETURNING that gives the rows the column", () => {
    const c = rowsOf(claimedJob, "c")

    expect(
      db.$query`WITH ${c} AS (UPDATE ${db.job} SET locked_by = 'worker' RETURNING *, 7::bigint AS ${columnNameOf(c.claimId)}) SELECT ${c.claimId} FROM ${c}`.toSQL()
        .text,
    ).toBe(
      'WITH "c" AS (UPDATE "app"."job" SET locked_by = \'worker\' RETURNING *, 7::bigint AS "claim_id") SELECT "c"."claim_id" FROM "c"',
    )
  })

  it("quotes a physical name that SQL text writes only in quotes", () => {
    const quoted = declareRows({
      label: t.text.columnName('Label "main"'),
    })

    expect(db.$query`SELECT 'x' AS ${columnNameOf(rowsOf(quoted, "q").label)}`.toSQL().text).toBe(
      'SELECT \'x\' AS "Label ""main"""',
    )
  })

  it("names the column of an expression that simplifies to the reference to the column", () => {
    const flags = declareRows({
      active: t.boolean,
    })
    const s = rowsOf(flags, "s")

    expect(db.$query`SELECT true AS ${columnNameOf(and(TRUE, s.active))}`.toSQL().text).toBe(
      'SELECT true AS "active"',
    )
  })

  it("rejects a column of the callback of a query, an expression computed from a column, and a value that is not an expression", () => {
    const notAColumn = new TypeError(
      "columnNameOf takes a column of a table of aliasOf or of rows of rowsOf, such as j.runAt",
    )
    const j = aliasOf(db.job, "j")
    let queryColumn: AnyExpression | undefined
    db.job.where(row => {
      queryColumn = row.runAt
      return row.lockedBy.isNull()
    })

    expect(getThrownError(() => columnNameOf(queryColumn!))).toEqual(notAColumn)
    expect(getThrownError(() => columnNameOf(j.id.add(1)))).toEqual(notAColumn)
    expect(getThrownError(() => columnNameOf(sql`run_at`))).toEqual(notAColumn)
    expect(getThrownError(() => columnNameOf(j as never))).toEqual(notAColumn)
    expect(getThrownError(() => columnNameOf("runAt" as never))).toEqual(notAColumn)
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE TABLE job (
        id integer PRIMARY KEY,
        run_at timestamptz NOT NULL,
        locked_by text
      );
      INSERT INTO job VALUES (1, '2026-01-15T07:00:00Z', NULL);
    `),
  )

  const db = bindSchema(schema, database)

  it("names the columns of an insert that updates a conflicting row and of a common table expression", () =>
    testTransaction(async () => {
      const j = aliasOf(db.job, "j")
      const c = rowsOf(claimedJob, "c")

      const rows = await db.$query`
        WITH ${c} AS (
          INSERT INTO ${j} (${columnNameOf(j.id)}, ${columnNameOf(j.runAt)})
          VALUES (1, '2026-01-16T07:00:00Z'), (2, '2026-01-16T07:00:00Z')
          ON CONFLICT (${columnNameOf(j.id)}) DO UPDATE SET ${columnNameOf(j.runAt)} = excluded.${columnNameOf(j.runAt)}
          RETURNING *, 7::bigint AS ${columnNameOf(c.claimId)}
        )
        SELECT ${c.id} AS id, ${c.runAt} AS "runAt", ${c.claimId} AS "claimId" FROM ${c} ORDER BY ${c.id}
      `.select({
        id: t.integer,
        runAt: t.timestamptz,
        claimId: t.bigint,
      })

      expect(rows).toEqual([
        { id: 1, runAt: "2026-01-16T07:00:00.000000Z", claimId: 7n },
        { id: 2, runAt: "2026-01-16T07:00:00.000000Z", claimId: 7n },
      ])
    }))
})
