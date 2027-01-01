import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { defineSchema } from "../schema/schema"
import { declareRows, declareTable, declareView } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import type { ColumnRefs } from "./column-refs"
import { columnsOf } from "./columns-of"
import { rowsOf } from "./rows-of"

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

const pendingJob = declareView("pending_job", {
  id: t.integer,
})

const db = bindSchema(
  defineSchema({ job }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

describe("alias", () => {
  test("has a reference of the type of each column, as the callbacks of queries have, of a table of a Db or of its declaration", () => {
    const j = aliasOf(db.job, "j")

    expectTypeOf(j.runAt).toEqualTypeOf<ColumnRefs<typeof job>["runAt"]>()
    expectTypeOf(j.lockedBy).toEqualTypeOf<ColumnRefs<typeof job>["lockedBy"]>()
    expectTypeOf(aliasOf(job, "j")).toEqualTypeOf(j)
    expectTypeOf(aliasOf(pendingJob, "p").id).toEqualTypeOf<ColumnRefs<typeof pendingJob>["id"]>()
    db.job.where(row => row.id.eq(j.id))
  })

  test("has no reference to a column that the table does not have", () => {
    const j = aliasOf(job, "j")

    // @ts-expect-error The table has no column `run_at`, only `runAt`.
    void j.run_at
  })

  test("has no reference to a computed column of the table", () => {
    const table = declareTable(
      "table",
      {
        id: t.integer,
      },
      {
        computed: {
          double: table => table.id.mul(2),
        },
      },
    )

    void aliasOf(table, "a").id
    // @ts-expect-error SQL text names only the columns of the database.
    void aliasOf(table, "a").double
  })

  test("has references that take the values of their columns", () => {
    const j = aliasOf(job, "j")

    j.id.eq(1)
    j.lockedBy.eq("worker")
    // @ts-expect-error An integer column takes no string.
    j.id.eq("1")
  })

  test("gives columnsOf the columns of its table", () => {
    expectTypeOf(columnsOf(aliasOf(db.job, "j"), "*")).toEqualTypeOf(columnsOf(job, "*"))
    expectTypeOf(columnsOf(aliasOf(job, "j"), ["id"])).toEqualTypeOf(columnsOf(job, ["id"]))
    // @ts-expect-error The table has no column `task`.
    columnsOf(aliasOf(job, "j"), ["task"])
    // @ts-expect-error A spread of the references is not an alias.
    columnsOf({ ...aliasOf(job, "j") }, "*")
  })

  test("takes no declared rows, which rowsOf names", () => {
    const jobId = declareRows({
      id: t.integer,
    })

    // @ts-expect-error Declared rows are not a table.
    aliasOf(jobId, "j")
    // @ts-expect-error Rows of rowsOf are not a table.
    aliasOf(rowsOf(jobId, "j"), "e")
  })
})
