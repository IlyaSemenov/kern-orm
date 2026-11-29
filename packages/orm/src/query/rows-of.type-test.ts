import { describe, expectTypeOf, test } from "bun:test"

import { declareRows, declareTable } from "../table/table"
import * as t from "../types"

import type { TableAlias } from "./alias-of"
import { aliasOf } from "./alias-of"
import type { ColumnRefs } from "./column-refs"
import type { NamedRows } from "./rows-of"
import { rowsOf } from "./rows-of"

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  runAt: t.timestamptz,
  lockedBy: t.text.nullable(),
})

const failedJob = declareRows({
  ...job.columns,
  failedClaimId: t.bigint,
})

describe("named rows", () => {
  test("have a reference of the type of each column, as an alias of a table has to the same column", () => {
    const s = rowsOf(failedJob, "s")

    expectTypeOf(s).toEqualTypeOf<NamedRows<typeof failedJob>>()
    expectTypeOf(s.id).toEqualTypeOf<ColumnRefs<typeof job>["id"]>()
    expectTypeOf(s.runAt).toEqualTypeOf<ColumnRefs<typeof job>["runAt"]>()
    expectTypeOf(s.lockedBy).toEqualTypeOf<ColumnRefs<typeof job>["lockedBy"]>()
    s.failedClaimId.eq(7n)
    // @ts-expect-error A column of bigint takes no Boolean.
    s.failedClaimId.eq(true)
  })

  test("have no reference to a column that the rows do not declare", () => {
    const s = rowsOf(failedJob, "s")

    // @ts-expect-error The rows have no column `failed_claim_id`, only `failedClaimId`.
    void s.failed_claim_id
  })

  test("are taken by type where they have the columns that a function requires, whatever their declaration", () => {
    const claim = declareRows({
      failedClaimId: t.bigint,
    })
    const takeFailed = (failed: NamedRows<typeof failedJob>) => failed.failedClaimId
    const takeClaim = (claimed: NamedRows<typeof claim>) => claimed.failedClaimId
    const jobRows = declareRows({
      ...job.columns,
    })
    const code = declareRows({
      code: t.varchar.with(30),
    })
    const takeCode = (coded: NamedRows<typeof code>) => coded.code
    const label = declareRows({
      code: t.text,
      total: t.integer,
    })
    const key = declareRows({
      code: t.uuid,
    })

    takeFailed(rowsOf(failedJob, "s"))
    takeClaim(rowsOf(failedJob, "s"))
    takeCode(rowsOf(label, "l"))
    // @ts-expect-error The rows lack the column `failedClaimId`.
    takeFailed(rowsOf(jobRows, "s"))
    // @ts-expect-error A column of uuid has the values of text, but not its operators.
    takeCode(rowsOf(key, "k"))
  })

  test("stay apart from a table of aliasOf of the same columns", () => {
    const failure = declareTable("failure", {
      ...job.columns,
      failedClaimId: t.bigint,
    })
    const takeFailed = (failed: NamedRows<typeof failedJob>) => failed.failedClaimId
    const takeTable = (table: TableAlias<typeof failure>) => table.failedClaimId
    const takeEither = (source: NamedRows<typeof failedJob> | TableAlias<typeof failure>) =>
      source.failedClaimId

    // @ts-expect-error A table of aliasOf is not named rows.
    takeFailed(aliasOf(failure, "s"))
    // @ts-expect-error Named rows are not a table of aliasOf.
    takeTable(rowsOf(failedJob, "s"))
    takeEither(aliasOf(failure, "s"))
    takeEither(rowsOf(failedJob, "s"))
  })

  test("are of declared rows only", () => {
    // @ts-expect-error A table is not declared rows.
    rowsOf(job, "j")
    // @ts-expect-error Named rows are not declared rows.
    rowsOf(rowsOf(failedJob, "s"), "r")
  })
})
