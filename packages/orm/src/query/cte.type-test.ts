import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, max } from "../expression/aggregates"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { CteCheck, NotSameColumns } from "./cte"
import { cte } from "./cte"
import { fixed } from "./fixed"
import { from } from "./select"
import type { StateOf } from "./state"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  views: t.bigint,
  archivedAt: t.timestamptz.nullable(),
})
const submission = declareTable("submission", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  name: t.text.nullable(),
  views: t.integer,
})
const other = declareTable("other", {
  id: t.uuid.primaryKey(),
})

const schema = defineSchema({ form, submission }).$relations({
  form: {
    submissions: many(submission, { from: "id", to: "formId" }),
  },
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))
const otherDb = bindSchema(
  defineSchema({ other }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

declare const flag: boolean

describe("a query over the rows of cte", () => {
  const query = db.form.groupBy("id").select("id", "archivedAt", form => ({
    total: count(),
    views: max(form.views, { filter: form.name.eq("a") }),
  }))
  const forms = cte(query, { materialized: true })

  test("has the state of a query over the query itself", () => {
    const overRows = from(forms)
    const overQuery = from(query)
    expectTypeOf(overRows).toEqualTypeOf(overQuery)
  })

  test("reads its columns, also inside itself and in a join", async () => {
    const rows = from(forms).where(row =>
      from(forms)
        .where(next => next.total.gt(row.total))
        .exists(),
    )
    expectTypeOf(await rows.select("*")).toEqualTypeOf<
      { id: string; archivedAt: string | null; total: number; views: bigint | null }[]
    >()
    expectTypeOf(
      await db.submission
        .leftJoin({ form: from(forms) }, row => row.$joined.form.id.eq(row.formId))
        .select(row => ({
          total: row.$joined.form.total,
        })),
    ).toEqualTypeOf<{ total: number | null }[]>()
    // @ts-expect-error The query does not select the column.
    from(forms).where({ name: "a" })
    // @ts-expect-error The rows of a query cannot be changed.
    from(forms).delete()
  })

  test("runs on a Db whose schema has the tables and the relations of the query", () => {
    const withSubmissions = schema.form.select("id", form => ({
      submissions: form.submissions.count(),
    }))
    const rows = from(cte(withSubmissions)).select("id")
    expectTypeOf<StateOf<typeof rows>["uses"]>().not.toBeNever()
    expectTypeOf<StateOf<typeof rows>["uses"]>().toEqualTypeOf<
      StateOf<typeof withSubmissions>["uses"]
    >()
    db.$compile(rows)
    // @ts-expect-error The schema of the Db has no table "form".
    void otherDb.$execute(rows)
  })
})

describe("cte", () => {
  test("gives a value that is no query", () => {
    const forms = cte(db.form.select("id"))
    expectTypeOf(forms.table.columns.id.type).toEqualTypeOf(from(forms).table.columns.id.type)
    // @ts-expect-error The rows are read by from.
    forms.where({ id: "a" })
    // @ts-expect-error A spread is not the rows.
    from({ ...forms })
    // @ts-expect-error A join takes a query of from.
    db.form.join({ forms }, true)
    // @ts-expect-error The rows are read by from.
    cte(forms)
  })

  test("rejects the queries that from rejects", () => {
    // @ts-expect-error The query has no selected fields.
    cte(db.form)
    // @ts-expect-error The query gives values.
    cte(db.form.pluck("id"))
    // @ts-expect-error The query converts its rows.
    cte(db.form.select("id").map(row => row))
    // @ts-expect-error Nested rows.
    cte(db.form.select(form => ({ submissions: form.submissions.select("id") })))
    // @ts-expect-error A fixed field.
    cte(db.form.select(() => ({ kind: fixed("form") })))
    // @ts-expect-error A table is no query.
    cte(form)
  })
})

describe("a choice", () => {
  test("between queries passed to cte takes what from does", async () => {
    const names = db.form.select("name")
    const largest = db.form.select(form => ({
      name: max(form.name),
    }))
    const rows = from(cte(flag ? names : largest))
    expectTypeOf(await rows.pluck("name")).toEqualTypeOf<(string | null)[]>()
    // @ts-expect-error Only the name of one of the tables can be NULL.
    cte(flag ? names : db.submission.select("name"))
  })

  test("between results of cte takes those of the same columns, also of different tables", async () => {
    const formIds = cte(db.form.select("id"))
    const submissionIds = cte(db.submission.select("id"))
    const rows = from(flag ? formIds : submissionIds)
    expectTypeOf(await rows.where({ id: "a" }).select("*")).toEqualTypeOf<{ id: string }[]>()
    const fromQueries = from(flag ? db.form.select("id") : db.submission.select("id"))
    expectTypeOf(rows).toEqualTypeOf(fromQueries)

    const names = cte(db.form.select("name"))
    const largest = cte(
      db.form.select(form => ({
        name: max(form.name),
      })),
    )
    const views = cte(db.form.select("views"))
    const otherViews = cte(db.submission.select("views"))
    const withId = cte(db.form.select("id", "views"))
    // @ts-expect-error The types of the column differ.
    from(flag ? views : otherViews)
    // @ts-expect-error Only one of them has the column "id".
    from(flag ? views : withId)
    // @ts-expect-error Only the name of one of them can be NULL.
    from(flag ? names : largest)
    expectTypeOf<CteCheck<typeof views | typeof withId>>().toEqualTypeOf<NotSameColumns<"id">>()
    expectTypeOf<CteCheck<typeof views>>().toEqualTypeOf<unknown>()
  })
})
