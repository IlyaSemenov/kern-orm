import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, max } from "../expression/aggregates"
import { TRUE } from "../expression/constants"
import { sql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { cte } from "./cte"
import { fixed } from "./fixed"
import { matches } from "./matches"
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

  test("joins them as it joins a query of from, also from a callback", async () => {
    const ofRows = db.submission
      .leftJoin({ forms }, row => row.$joined.forms.id.eq(row.formId))
      .join(
        () => ({ others: forms }),
        row => row.$joined.others.total.gt(row.$joined.forms.total),
      )
    const ofQuery = db.submission
      .leftJoin({ forms: from(forms) }, row => row.$joined.forms.id.eq(row.formId))
      .join(
        () => ({ others: from(forms) }),
        row => row.$joined.others.total.gt(row.$joined.forms.total),
      )
    expectTypeOf(ofRows).toEqualTypeOf(ofQuery)
    expectTypeOf(
      await ofRows.select(row => ({
        total: row.$joined.forms.total,
        other: row.$joined.others.total,
      })),
    ).toEqualTypeOf<{ total: number | null; other: number }[]>()
    // @ts-expect-error The query does not select the column.
    db.submission.join({ forms }, row => row.$joined.forms.name.eq("a"))
    // @ts-expect-error Without a condition, every row would match.
    db.submission.join({ forms })
    // @ts-expect-error The rows have no name.
    db.submission.join(forms, () => TRUE)
    // @ts-expect-error A call joins one source.
    db.submission.join({ forms, others: forms }, () => TRUE)
  })

  test("can be given by a generic function", async () => {
    const joinRows = <C extends typeof forms>(rows: C) =>
      db.submission
        .join({ rows }, row => row.$joined.rows.id.eq(row.formId))
        .select(row => ({
          total: row.$joined.rows.total,
        }))
    const readRows = <C extends typeof forms>(rows: C) => from(rows)
    expectTypeOf(await joinRows(forms)).toEqualTypeOf<{ total: number }[]>()
    expectTypeOf(await readRows(forms).pluck("total")).toEqualTypeOf<number[]>()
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
    const joined = from(submission).join({ rows: cte(withSubmissions) }, () => TRUE)
    expectTypeOf<StateOf<typeof joined>["uses"]>().toEqualTypeOf<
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
    // @ts-expect-error The rows have no methods of a query.
    forms.where({ id: "a" })
    // @ts-expect-error A spread is not the rows.
    from({ ...forms })
    // @ts-expect-error Nor does a join take it.
    db.form.join({ forms: { ...forms } }, () => TRUE)
    // @ts-expect-error The rows are no query; pass a query of from.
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

  test("keeps the operators that the types of a column share in both queries", async () => {
    const short = t.text.withOperators({ isShort: self => self.length().lt(10) })
    const names = db.form.select("name")
    const shortNames = db.form.select(() => ({
      name: sql(short)`'a'`,
    }))
    for (const rows of [from(flag ? names : shortNames), from(cte(flag ? names : shortNames))]) {
      expectTypeOf(await rows.where({ name: "a" }).pluck("name")).toEqualTypeOf<string[]>()
      rows.where(row => row.name.like("a%"))
      // @ts-expect-error An operator of only one of the types.
      rows.where(row => row.name.isShort())
      // @ts-expect-error The query that runs may lack the method.
      rows.where(row => (row.name.isShort.bind, TRUE))
    }
  })

  test("rejects what only the operators of one of the queries take", () => {
    const mapped = t.text.nullable().transformWithNull({ decodeNull: () => "none" })
    const mappedEq = mapped.withOperators({
      eq: (self, value: string) => self.eq(value.toLowerCase()),
    })
    const nullTest = t.text.withOperators({ isNull: (self, value: string) => self.eq(value) })
    const choice = flag
      ? db.form.select(() => ({
          mapped: sql(mapped)`NULL`,
          text: sql(t.text)`'a'`,
        }))
      : db.form.select(() => ({
          mapped: sql(mappedEq)`NULL`,
          text: sql(nullTest)`'a'`,
        }))
    for (const names of [from(choice), from(cte(choice))]) {
      // @ts-expect-error The eq of one of the types does not take null.
      names.where({ mapped: null })
      // @ts-expect-error The eq of one of the types does not take null.
      names.where(row => matches(row, { mapped: null }))
      // @ts-expect-error One of the types replaces isNull.
      names.where(row => row.text.isNull())
      names.where(row => row.text.isNotNull())
    }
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
  })

  test("between results of cte in a join has the same rule", async () => {
    const formIds = cte(db.form.select("id"))
    const submissionIds = cte(db.submission.select("id"))
    const ids = flag ? formIds : submissionIds
    expectTypeOf(
      await db.form
        .join({ ids }, form => form.$joined.ids.id.eq(form.id))
        .leftJoin(
          () => ({ others: ids }),
          form => form.$joined.others.id.ne(form.id),
        )
        .select(form => ({
          id: form.$joined.ids.id,
          other: form.$joined.others.id,
        })),
    ).toEqualTypeOf<{ id: string; other: string | null }[]>()

    const views = cte(db.form.select("views"))
    const otherViews = cte(db.submission.select("views"))
    const withId = cte(db.form.select("id", "views"))
    // @ts-expect-error The types of the column differ.
    db.form.join({ rows: flag ? views : otherViews }, TRUE)
    // @ts-expect-error Only one of them has the column "id".
    db.form.leftJoin({ rows: flag ? views : withId }, TRUE)
    // @ts-expect-error The types of the column differ, also from a callback.
    db.form.join(() => ({ rows: flag ? views : otherViews }), TRUE)
    const either = flag ? { rows: views } : { rows: otherViews }
    // @ts-expect-error The types of the column differ, also of a choice between objects.
    db.form.join(either, TRUE)
    // @ts-expect-error The types of the column differ, also of a choice between objects from a callback.
    db.form.leftJoin(() => either)
  })

  test("between a result of cte and a query of from in a join gives the columns of each", async () => {
    const ids = cte(db.form.select("id"))
    const names = from(db.form.select("id", "name"))
    expectTypeOf(
      await db.form
        .leftJoin({ rows: flag ? ids : names }, TRUE)
        .select(form => ({ name: form.views, ...form.$joined.rows })),
    ).toEqualTypeOf<
      ({ id: string | null; name: bigint } | { id: string | null; name: string | null })[]
    >()
  })
})
