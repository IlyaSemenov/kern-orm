import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, param as paramFragment, sql as sqlFragment } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { and } from "../expression/predicates"
import type { SqlPart } from "../expression/sql"
import { joinSql, param, sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { toSnakeCase } from "../table/snake-case"
import { createTableFactory, declareRows } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnsOf } from "./columns-of"
import { rowsOf } from "./rows-of"

const { declareTable } = createTableFactory({ columnName: toSnakeCase })

const queue = declareTable("queue", {
  name: t.text.primaryKey(),
  paused: t.boolean,
})

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  queueName: t.text,
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

/** Table whose columns take the keys by which a table declaration is told, which an alias must not read as its own. */
const definitionLike = declareTable("definition_like", {
  kind: t.text.primaryKey(),
  name: t.text,
})

const schema = defineSchema({ queue, job, definitionLike })

describe("alias", () => {
  const { driver, statements } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })

  it("names the table with its alias in the PostgreSQL schema of the statement, and its columns by their physical names qualified by the alias", () => {
    const j = aliasOf(db.job, "j")

    expect(
      db.$query`SELECT ${j.id} FROM ${j} WHERE ${j.queueName} = 'mail' AND ${j.runAt} <= now()`.toSQL()
        .text,
    ).toBe(
      'SELECT "j"."id" FROM "app"."job" AS "j" WHERE "j"."queue_name" = \'mail\' AND "j"."run_at" <= now()',
    )
    expect(db.$query`SELECT 1 FROM ${aliasOf(job, "j")}`.toSQL().text).toBe(
      'SELECT 1 FROM "app"."job" AS "j"',
    )
  })

  it("has references with the operators of the types of their columns, which encode compared values", () => {
    const j = aliasOf(job, "j")

    expect(
      db.$query`SELECT 1 FROM ${j} WHERE ${j.lockedBy.isNull()} AND ${j.runAt.lte(new Date("2026-01-15T07:00:00Z"))}`.toSQL(),
    ).toMatchObject({
      text: 'SELECT 1 FROM "app"."job" AS "j" WHERE ("j"."locked_by" IS NULL) AND ("j"."run_at" <= $1)',
      parameters: ["2026-01-15T07:00:00.000Z"],
    })
  })

  it("has references that a query of the statement compares with its own columns", () => {
    const q = aliasOf(db.queue, "q")
    const busy = db.job.where(row => row.queueName.eq(q.name)).exists()

    expect(db.$query`SELECT ${q.name} FROM ${q} WHERE ${busy}`.toSQL().text).toBe(
      'SELECT "q"."name" FROM "app"."queue" AS "q" WHERE EXISTS (SELECT FROM "app"."job" AS "job" WHERE "job"."queue_name" = "q"."name")',
    )
  })

  it("is not shadowed by a source of a query of the statement that refers to its columns", () => {
    const outer = aliasOf(db.job, "job")
    const sameQueue = db.job.where(row =>
      and(row.queueName.eq(outer.queueName), row.id.ne(outer.id)),
    )

    expect(
      db.$query`SELECT ${outer.id} FROM ${outer} WHERE ${sameQueue.exists()}`.toSQL().text,
    ).toBe(
      'SELECT "job"."id" FROM "app"."job" AS "job" WHERE EXISTS (SELECT FROM "app"."job" AS "job_2" WHERE "job_2"."queue_name" = "job"."queue_name" AND "job_2"."id" <> "job"."id")',
    )
  })

  it("encodes each parameter once in a statement that shares an alias with a source of the compiler", () => {
    let calls = 0
    const counted = t.text.transform({
      decode: text => text,
      encode: (value: string) => {
        calls++
        return value
      },
    })
    const other = aliasOf(job, "job")

    db.$query`SELECT FROM ${other} WHERE ${db.job.where(row => row.id.eq(other.id)).exists()} AND ${param(counted, "mail")} = ${other.queueName}`.toSQL()
    db.job
      .where(
        row =>
          sql`EXISTS (SELECT FROM ${other} WHERE ${other.id} <> ${row.id} AND ${other.queueName} = ${param(counted, "mail")})`,
      )
      .toSQL()

    expect(calls).toBe(2)
  })

  it("does not shadow a source of a query whose fragment of sql gives a table its alias", () => {
    const other = aliasOf(job, "job")
    const query = db.job
      .where(
        row =>
          sql`EXISTS (SELECT FROM ${other} WHERE ${other.queueName} = ${row.queueName} AND ${other.id} <> ${row.id})`,
      )
      .select("id")

    expect(query.toSQL().text).toBe(
      'SELECT "job_2"."id" AS "id" FROM "app"."job" AS "job_2" WHERE EXISTS (SELECT FROM "app"."job" AS "job" WHERE "job"."queue_name" = "job_2"."queue_name" AND "job"."id" <> "job_2"."id")',
    )
  })

  it("does not shadow a source of a query whose fragment of sql gives a table its alias without a reference to its columns", () => {
    const query = db.job
      .where(row => sql`EXISTS (SELECT FROM ${aliasOf(job, "job")} WHERE id <> ${row.id})`)
      .select("id")

    expect(query.toSQL().text).toBe(
      'SELECT "job_2"."id" AS "id" FROM "app"."job" AS "job_2" WHERE EXISTS (SELECT FROM "app"."job" AS "job" WHERE id <> "job_2"."id")',
    )
  })

  it("rejects the alias of the row proposed for insertion in an insert that updates a conflicting row, by the name of a table or by the reference to a column", () => {
    const other = aliasOf(job, "excluded")
    const upsertBy = (lockedBy: (excluded: { id: unknown }) => unknown) =>
      db.job
        .insert({ id: 1, queueName: "mail", runAt: "2026-01-15T07:00:00Z" })
        .onConflict("id")
        .update((_existing, excluded) => ({
          lockedBy: sql(t.text)`${lockedBy(excluded)}`,
        }))
    const shadowing = new Error(
      'An alias "excluded" of SQL text is reserved for the row proposed for insertion in ON CONFLICT DO UPDATE; give its source another alias',
    )

    expect(
      getThrownError(() =>
        upsertBy(
          excluded => sql`(SELECT locked_by FROM ${other} WHERE id = ${excluded.id})`,
        ).toSQL(),
      ),
    ).toEqual(shadowing)
    expect(
      getThrownError(() =>
        upsertBy(
          excluded =>
            sql`(SELECT ${other.lockedBy} FROM job AS "excluded" WHERE ${other.id} = ${excluded.id})`,
        ).toSQL(),
      ),
    ).toEqual(shadowing)
  })

  it("takes the alias of the row proposed for insertion in an expression that the statement leaves out, such as the order of a query of count", () => {
    const other = aliasOf(job, "excluded")
    const sorted = db.job.orderBy(() => sql`(SELECT max(${other.id}) FROM ${other})`)
    const upsert = db.job
      .insert({ id: 1, queueName: "mail", runAt: "2026-01-15T07:00:00Z" })
      .onConflict("id")
      .update(() => ({
        lockedBy: sql(t.text)`${sorted.count()}::text`,
      }))

    expect(upsert.toSQL().text).toContain(
      'DO UPDATE SET "locked_by" = (SELECT count(*) AS "count" FROM "app"."job" AS "job_2")::text',
    )
  })

  it("has references in a fragment of sql that a function builds for any alias", () => {
    const pending = (alias: string) => {
      const row = aliasOf(job, alias)
      return sql`${row.lockedBy} IS NULL AND ${row.queueName} = ${"mail"}`
    }

    expect(
      db.$query`SELECT 1 FROM ${aliasOf(job, "a")} WHERE ${pending("a")} AND EXISTS (SELECT 1 FROM ${aliasOf(job, "b")} WHERE ${pending("b")})`.toSQL(),
    ).toMatchObject({
      text: 'SELECT 1 FROM "app"."job" AS "a" WHERE "a"."locked_by" IS NULL AND "a"."queue_name" = $1 AND EXISTS (SELECT 1 FROM "app"."job" AS "b" WHERE "b"."locked_by" IS NULL AND "b"."queue_name" = $2)',
      parameters: ["mail", "mail"],
    })
  })

  it("reserves its alias by a reference in a nested query alone, and binds a param of either package once across the statement", () => {
    // The text gives the table its alias, so only the reference in the nested query tells the compiler of it.
    const ready = aliasOf(db.job, "job")
    const now = sql`coalesce(${param(t.timestamptz.nullable(), null)}, statement_timestamp())`
    const worker = sqlFragment`locked_by = ${paramFragment(t.text, "worker-1")}`
    const isDue = (runAt: SqlPart) => sql<boolean>`${runAt} <= ${now}`
    const isFree = (condition: SqlPart) => sql<boolean>`(locked_by IS NULL OR ${condition})`
    const isSame = (left: SqlPart, right: SqlPart) => sql<boolean>`${left} = ${right}`
    const earlier = db.job.where(row =>
      and(isSame(row.queueName, ready.queueName), isDue(row.runAt), isFree(worker)),
    )

    expect(
      db.$query`SELECT job.id FROM app.job AS job WHERE ${joinSql([isDue(sql`job.run_at`), isFree(worker), sql`NOT ${earlier.exists()}`, sql`job.id > ${0}`], sql` AND `)}`.toSQL(),
    ).toEqual({
      text: 'SELECT job.id FROM app.job AS job WHERE job.run_at <= coalesce(($1::timestamptz), statement_timestamp()) AND (locked_by IS NULL OR locked_by = ($2::text)) AND NOT EXISTS (SELECT FROM "app"."job" AS "job_2" WHERE ("job_2"."queue_name" = "job"."queue_name") AND ("job_2"."run_at" <= coalesce(($1::timestamptz), statement_timestamp())) AND ((locked_by IS NULL OR locked_by = ($2::text)))) AND job.id > $3',
      parameters: [null, "worker-1", "0"],
    })
  })

  it("names its table with the alias in a fragment of sql that a function takes as a part", () => {
    const countRows = (source: SqlPart) => sql`(SELECT count(*) FROM ${source})`

    expect(db.$query`SELECT ${countRows(sql`${aliasOf(db.job, "j")}`)}`.toSQL().text).toBe(
      'SELECT (SELECT count(*) FROM "app"."job" AS "j")',
    )
  })

  it("gives columnsOf the columns of its rows qualified by the alias, which is also the prefix of the result columns unless they take another", () => {
    const j = aliasOf(db.job, "j")

    expect(columnsOf(j, ["runAt", "id"]).text).toBe(
      '"j"."run_at" AS "j__runAt", "j"."id" AS "j__id"',
    )
    expect(columnsOf(j, ["id"], { prefix: "job" }).text).toBe('"j"."id" AS "job__id"')
  })

  it("has the references to its columns as its only enumerable properties, also of columns under the keys by which a table declaration is told", () => {
    expect(Object.keys(aliasOf(job, "j"))).toEqual(["id", "queueName", "runAt", "lockedBy"])

    const d = aliasOf(definitionLike, "d")

    expect(Object.keys(d)).toEqual(["kind", "name"])
    expect(db.$query`SELECT ${d.name} FROM ${d}`.toSQL().text).toBe(
      'SELECT "d"."name" FROM "app"."definition_like" AS "d"',
    )
    expect(columnsOf(d, ["kind"]).text).toBe('"d"."kind" AS "d__kind"')
    expect(Object.isFrozen(d)).toBe(true)
  })

  it("rejects a query of the records of a table, another value, a table of aliasOf, declared rows, rows of rowsOf, and an alias that is not a non-empty string", () => {
    const jobId = declareRows({
      id: t.integer,
    })

    expect(getThrownError(() => aliasOf(db.job.where({ id: 1 }), "j"))).toEqual(
      new TypeError(
        "aliasOf takes a table, such as db.form, not a query of its records; pass the table and keep the conditions of the query in the statement",
      ),
    )
    expect(getThrownError(() => aliasOf("job" as never, "j"))).toEqual(
      new TypeError("aliasOf takes a table or view, such as db.form or its declaration"),
    )
    expect(getThrownError(() => aliasOf(aliasOf(definitionLike, "d") as never, "e"))).toEqual(
      new TypeError("aliasOf takes a table, such as db.form, not a table of aliasOf"),
    )
    expect(getThrownError(() => aliasOf(jobId as never, "j"))).toEqual(
      new TypeError(
        "aliasOf takes a table, such as db.form, not rows of declareRows; rowsOf gives them their name",
      ),
    )
    expect(getThrownError(() => aliasOf(rowsOf(jobId, "j") as never, "e"))).toEqual(
      new TypeError("aliasOf takes a table, such as db.form, not rows of rowsOf"),
    )
    expect(getThrownError(() => aliasOf(job, ""))).toEqual(
      new TypeError("aliasOf takes an alias as a non-empty string"),
    )
  })

  it("is named only by a statement of the Db of its table", () => {
    const other = bindSchema(schema, createDatabase({ driver }))

    expect(
      getThrownError(() => db.$query`SELECT 1 FROM ${aliasOf(other.job, "j")}`.toSQL()),
    ).toEqual(new Error('Table "job" interpolated into SQL is bound to another Db'))
    expect(statements).toEqual([])
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE TABLE queue (name text PRIMARY KEY, paused boolean NOT NULL);
      INSERT INTO queue VALUES ('mail', false), ('idle', true);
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

  it("names the tables of an update with a join, whose condition compares the references", () =>
    testTransaction(async () => {
      const j = aliasOf(db.job, "j")
      const q = aliasOf(db.queue, "q")
      const claimed = columnsOf(j, ["id", "lockedBy"])

      const rows = await db.$query`
        UPDATE ${j} SET locked_by = ${"worker"}
        FROM ${q}
        WHERE ${q.name} = ${j.queueName} AND ${q.paused.eq(false)} AND ${j.lockedBy.isNull()}
        RETURNING ${claimed}
      `.select({
        job: claimed,
      })

      expect(rows).toEqual([{ job: { id: 1, lockedBy: "worker" } }])
    }))

  it("names the table of an insert with its alias, which the update of a conflict reads", () =>
    testTransaction(async () => {
      const j = aliasOf(db.job, "j")

      const count = await db.$query`
        INSERT INTO ${j} (id, queue_name, run_at) VALUES (1, 'mail', now())
        ON CONFLICT (id) DO UPDATE SET locked_by = ${j.queueName} || '-retry'
      `

      expect(count).toBe(1)
      expect(await db.job.find(1).select("lockedBy").get("lockedBy")).toBe("mail-retry")
    }))
})
