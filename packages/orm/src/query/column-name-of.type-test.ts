import { describe, expectTypeOf, test } from "bun:test"

import type { UntypedExpression } from "../expression/expression"
import { declareTable } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnNameOf } from "./column-name-of"

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  runAt: t.timestamptz.columnName("run_at"),
})

describe("column name", () => {
  test("is an untyped expression of a column of an alias", () => {
    const j = aliasOf(job, "j")

    expectTypeOf(columnNameOf(j.runAt)).toEqualTypeOf<UntypedExpression>()
  })

  test("takes no alias or key of a column", () => {
    const j = aliasOf(job, "j")

    // @ts-expect-error An alias of a table is not a column.
    columnNameOf(j)
    // @ts-expect-error A key of a column is not a column.
    columnNameOf("runAt")
  })
})
