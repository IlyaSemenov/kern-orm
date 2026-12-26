import { describe, expect, it } from "bun:test"

import { getRejection, getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { SqlStatement } from "kern-db"
import { createDatabase, createStatement, identifier, param, queryOn, sql } from "kern-db"
import type { AnySqlColumns } from "kern-db/builder"
import { startSqlQuery } from "kern-db/builder"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { defineSchema } from "../schema/schema"
import { toSnakeCase } from "../table/snake-case"
import { createTableFactory, declareRows, declareTable, declareView } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnsOf } from "./columns-of"
import { rowsOf } from "./rows-of"

const { declareTable: defineSnakeCaseTable } = createTableFactory({ columnName: toSnakeCase })

const queue = declareTable("queue", {
  name: t.text.primaryKey(),
})

const job = defineSnakeCaseTable("job", {
  id: t.integer.primaryKey(),
  queueName: t.text,
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

const membership = declareTable(
  "membership",
  {
    userId: t.integer,
    teamId: t.integer,
    role: t.text,
  },
  { primaryKey: ["userId", "teamId"] },
)

const pendingJob = declareView("pending_job", {
  id: t.integer,
  note: t.text.nullable(),
})

/** Point in time read as seconds since the epoch, whose text does not depend on `DateStyle`. */
const epoch = defineType({
  sqlType: "timestamptz",
  read: value => `extract(epoch from ${value})`,
}).transform({
  decode: text => new Date(Math.round(Number(text) * 1000)),
  encode: (value: Date) => value.toISOString(),
})

const event = declareTable("event", {
  id: t.integer.primaryKey(),
  at: epoch,
})

const schema = defineSchema({ queue, job, membership, event })

/** Reads the record of `columns` without a prefix from a row of the text values of `row` by the names of its result columns. */
async function readRecord(
  columns: AnySqlColumns,
  row: Record<string, string | null>,
): Promise<unknown> {
  const { driver } = createRecordingDriver({
    respond: () => ({
      columns: Object.keys(row).map(name => ({ name, type: 25 })),
      rows: [Object.values(row)],
    }),
  })
  const { record } = await queryOn(driver)`SELECT ${columns}`
    .select({
      record: columns,
    })
    .take()
  return record
}

describe("columns", () => {
  const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

  it('of "*" are all the columns of a table of a Db or of its declaration, by their physical names, under their keys', () => {
    const text =
      '"id" AS "id", "queue_name" AS "queueName", "run_at" AS "runAt", "locked_by" AS "lockedBy"'

    expect(columnsOf(db.job, "*").text).toBe(text)
    expect(columnsOf(job, "*").text).toBe(text)
    expect(columnsOf(pendingJob, "*").text).toBe('"id" AS "id", "note" AS "note"')
  })

  it("render reused columns with the physical names of the table or view that reuses them", () => {
    const member = defineSnakeCaseTable("member", {
      memberId: membership.columns.userId,
      queueName: job.columns.queueName,
    })
    const jobQueue = declareView("job_queue", {
      queue: job.columns.queueName,
    })

    expect(columnsOf(member, "*").text).toBe(
      '"member_id" AS "memberId", "queue_name" AS "queueName"',
    )
    expect(columnsOf(jobQueue, "*").text).toBe('"queue" AS "queue"')
  })

  it("take an alias of the table, which is also the prefix of the result columns unless they take another, and the columns to select in their order", () => {
    expect(columnsOf(aliasOf(db.job, "j"), ["runAt", "id"]).text).toBe(
      '"j"."run_at" AS "j__runAt", "j"."id" AS "j__id"',
    )
    expect(columnsOf(aliasOf(db.job, "j"), ["id"], { prefix: "job" }).text).toBe(
      '"j"."id" AS "job__id"',
    )
    expect(columnsOf(db.job, ["id"], { prefix: "job" }).text).toBe('"id" AS "job__id"')
  })

  it("select a column of a type with a read expression by the expression", () => {
    expect(columnsOf(aliasOf(event, "e"), "*").text).toBe(
      '"e"."id" AS "e__id", extract(epoch from "e"."at") AS "e__at"',
    )
  })

  it("decode their values by the types of the columns", async () => {
    expect(
      await readRecord(columnsOf(event, "*"), {
        id: "1",
        at: "1768460400",
      }),
    ).toEqual({ id: 1, at: new Date("2026-01-15T07:00:00Z") })
  })

  it('reject a query of the records of a table, another value, columns that are neither "*" nor a list, and a column that the table does not have', () => {
    expect(getThrownError(() => columnsOf(db.job.where({ id: 1 }), "*"))).toEqual(
      new TypeError(
        "columnsOf takes a table, such as db.form, not a query of its records; pass the table and keep the conditions of the query in the statement",
      ),
    )
    expect(getThrownError(() => columnsOf("job" as never, "*"))).toEqual(
      new TypeError("columnsOf takes a table or view, such as db.form or its declaration"),
    )
    expect(getThrownError(() => columnsOf(db.job, "id" as never))).toEqual(
      new TypeError('columnsOf takes "*" or an array of column keys as its second argument'),
    )
    expect(getThrownError(() => columnsOf(db.job, ["task" as never]))).toEqual(
      new Error('table "job" has no column "task"'),
    )
    expect(getThrownError(() => columnsOf(db.job, []))).toEqual(
      new Error("Columns of a record must include at least one column"),
    )
  })

  it("reject rows of declareRows, also under their name of rowsOf", () => {
    const jobId = declareRows({
      id: t.integer,
    })

    expect(getThrownError(() => columnsOf(jobId as never, "*"))).toEqual(
      new TypeError("columnsOf takes a table, such as db.form, not rows of declareRows"),
    )
    expect(getThrownError(() => columnsOf(rowsOf(jobId, "s") as never, "*"))).toEqual(
      new TypeError("columnsOf takes a table, such as db.form, not rows of rowsOf"),
    )
  })

  it("tell a missing row by the primary key when they include all its columns", async () => {
    const missingKey = new Error(
      "nullable() tells a missing row by the key of the record, which these columns do not include; pass the columns that are never NULL in a row in `by`",
    )

    const queueColumns = columnsOf(db.queue, "*").nullable()
    expect(await readRecord(queueColumns, { name: null })).toBeNull()
    expect(await readRecord(queueColumns, { name: "mail" })).toEqual({ name: "mail" })
    const membershipColumns = columnsOf(membership, ["role", "teamId", "userId"]).nullable()
    expect(
      await readRecord(membershipColumns, { role: "admin", teamId: null, userId: null }),
    ).toBeNull()
    expect(
      await readRecord(membershipColumns, { role: "admin", teamId: "2", userId: "1" }),
    ).toEqual({ role: "admin", teamId: 2, userId: 1 })
    expect(
      await getRejection(
        readRecord(membershipColumns, { role: "admin", teamId: null, userId: "1" }),
      ),
    ).toMatchObject({ name: "ResultDecodeError", path: "record" })
    // @ts-expect-error Columns without the whole primary key take the columns in `by`.
    expect(getThrownError(() => columnsOf(membership, ["role", "teamId"]).nullable())).toEqual(
      missingKey,
    )
    // @ts-expect-error A view has no primary key.
    expect(getThrownError(() => columnsOf(pendingJob, "*").nullable())).toEqual(missingKey)
    expect(
      await readRecord(columnsOf(pendingJob, "*").nullable({ by: ["id"] }), {
        id: null,
        note: null,
      }),
    ).toBeNull()
    // @ts-expect-error A column that can be `NULL` does not tell a missing row.
    expect(getThrownError(() => columnsOf(pendingJob, "*").nullable({ by: ["note"] }))).toEqual(
      new Error('Column "note" is nullable, so its NULL does not tell a missing row of the record'),
    )
  })

  it("are selected by a statement of $query and read as records of select", async () => {
    const { driver, statements } = createRecordingDriver({
      respond: () => ({
        columns: ["j__id", "j__queueName", "lag"].map(name => ({ name, type: 25 })),
        rows: [["1", "mail", "5"]],
      }),
    })
    const recorded = bindSchema(schema, createDatabase({ driver }), { schemaName: "app" })
    const claimed = columnsOf(aliasOf(recorded.job, "j"), ["id", "queueName"])

    const rows = await recorded.$query`
      UPDATE ${recorded.job} j SET locked_by = ${"worker"} RETURNING ${claimed}, 5 AS lag
    `.select({
      job: claimed,
      lag: t.integer,
    })

    expect(rows).toEqual([{ job: { id: 1, queueName: "mail" }, lag: 5 }])
    expect(statements[0]).toMatchObject({
      text: expect.stringContaining(
        'UPDATE "app"."job" j SET locked_by = $1 RETURNING "j"."id" AS "j__id", "j"."queue_name" AS "j__queueName", 5 AS lag',
      ),
      parameters: ["worker"],
    })
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE TABLE queue (name text PRIMARY KEY);
      INSERT INTO queue VALUES ('mail'), ('idle');
      CREATE TABLE job (
        id integer PRIMARY KEY,
        queue_name text NOT NULL,
        run_at timestamptz NOT NULL,
        locked_by text
      );
      INSERT INTO job VALUES (1, 'mail', '2026-01-15T07:00:00Z', NULL);
    `),
  )

  const db = bindSchema(schema, database)

  it("reads the records of two tables of an outer join, null without the row of the joined one", () =>
    testTransaction(async () => {
      const queueColumns = columnsOf(aliasOf(db.queue, "q"), "*")
      const jobColumns = columnsOf(aliasOf(db.job, "j"), "*").nullable()

      const rows = await db.$query`
        SELECT ${queueColumns}, ${jobColumns}, j.id IS NOT NULL AS claimed
        FROM ${db.queue} q LEFT JOIN ${db.job} j ON j.queue_name = q.name
        ORDER BY q.name
      `.select({
        queue: queueColumns,
        job: jobColumns,
        claimed: t.boolean,
      })

      expect(rows).toEqual([
        { queue: { name: "idle" }, job: null, claimed: false },
        {
          queue: { name: "mail" },
          job: { id: 1, queueName: "mail", runAt: "2026-01-15T07:00:00.000000Z", lockedBy: null },
          claimed: true,
        },
      ])
    }))

  it("reads the record that a statement built as text returns, selected by the text of the columns", () =>
    testTransaction(async () => {
      const jobColumns = columnsOf(aliasOf(db.job, "j"), "*")
      const statement = createStatement(
        `WITH claimed AS (
           UPDATE job j SET locked_by = $1 WHERE j.id = $2::text::integer
           RETURNING ${jobColumns.text}
         )
         SELECT * FROM claimed`,
        ["worker", "1"],
      )

      const row = await startSqlQuery(() => statement, database)
        .select({
          job: jobColumns,
        })
        .take()

      expect(row.job).toMatchObject({ id: 1, queueName: "mail", lockedBy: "worker" })
    }))

  it("reads the records of a claim that a template of queryOn runs on a wrapper of execute, with the values that it binds", () =>
    testTransaction(async () => {
      const jobColumns = columnsOf(aliasOf(db.job, "j"), ["id", "queueName", "lockedBy"])
      const sent: string[] = []
      const timed = {
        execute(statement: SqlStatement) {
          sent.push(statement.text)
          return database.execute(statement)
        },
      }
      const now = sql`coalesce(${new Date("2026-01-15T07:00:05Z")}, statement_timestamp())`

      const claims = await queryOn(timed)`
        /* claim */ WITH due AS (
          SELECT id FROM ${identifier("job")}
          WHERE run_at <= ${now} AND id = ANY(${param(t.array(t.integer), [1, 2])})
          FOR UPDATE SKIP LOCKED
        )
        UPDATE job j SET locked_by = ${"worker"} FROM due WHERE j.id = due.id
        RETURNING ${jobColumns}, extract(epoch FROM ${now} - j.run_at)::float8 AS lag
      `.select({
        job: jobColumns,
        lag: t.doublePrecision,
      })

      expect(claims).toEqual([{ job: { id: 1, queueName: "mail", lockedBy: "worker" }, lag: 5 }])
      expect(sent).toEqual([expect.stringContaining("/* claim */ WITH due AS")])
    }))

  it("reads a column of a type with a read expression whatever the DateStyle of the session", () =>
    testTransaction(async () => {
      await database.script(`
        SET LOCAL DateStyle = 'SQL, DMY';
        CREATE TABLE event (id integer PRIMARY KEY, at timestamptz NOT NULL);
        INSERT INTO event VALUES (1, '2026-01-15T07:00:00.123Z');
      `)
      const eventColumns = columnsOf(aliasOf(db.event, "e"), "*").nullable()

      const rows = await db.$query`
        SELECT ${eventColumns}
        FROM generate_series(1, 2) AS n LEFT JOIN ${db.event} e ON e.id = n
        ORDER BY n
      `.select({
        event: eventColumns,
      })

      expect(rows).toEqual([
        { event: { id: 1, at: new Date("2026-01-15T07:00:00.123Z") } },
        { event: null },
      ])
    }))
})
