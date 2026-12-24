import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { avg, count, max } from "../expression/aggregates"
import type { Expression } from "../expression/expression"
import { sql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnsOf } from "./columns-of"
import { fixed } from "./fixed"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import type { NotColumnFields, NotRecordSource, SourceQueryCheck } from "./query-source"
import type { AnySelectQuery } from "./select"
import { from } from "./select"
import type { StateOf } from "./state"

interface Price {
  readonly cents: number
}

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  status: t.enum("form_status", ["draft", "published"]),
  published: t.boolean,
  views: t.bigint,
  archivedAt: t.timestamptz.nullable(),
  note: t.text.nullable().transformWithNull({ decodeNull: () => 0 }),
  slug: t.text.transform({ decode: value => value, encode: (value: string) => value }),
  path: t.text.transform({ decode: value => value, encode: (value: string[]) => value.join("/") }),
  label: t.text.transformWithNull({ decodeNull: () => 0 }),
  code: t.text.transformWithNull({
    decode: value => (value === "" ? null : value),
    encodeNull: () => "",
  }),
  price: t.integer.transform({
    decode: (cents): Price => ({ cents }),
    encode: (price: Price) => price.cents,
  }),
})
const submission = declareTable("submission", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  score: t.integer.nullable(),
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

const forms = from(db.form.select("*"))

describe("the columns of a source", () => {
  test("have the values of the fields of the query, also of expressions and aggregates of groups", async () => {
    expectTypeOf(await forms.select("*")).toEqualTypeOf<
      {
        id: string
        name: string
        status: "draft" | "published"
        published: boolean
        views: bigint
        archivedAt: string | null
        note: string | number
        slug: string
        path: string
        label: string
        price: Price
        code: string | null
      }[]
    >()

    const totals = from(
      db.submission.groupBy("formId").select("formId", submission => ({
        total: count(),
        average: avg(submission.score),
        best: max(submission.score),
        label: sql(t.text)`'a'`,
        forms: db.form.count(),
        listed: db.form.exists(),
      })),
    )
    expectTypeOf(await totals.where(row => row.total.gt(1)).select("*")).toEqualTypeOf<
      {
        formId: string
        total: number
        average: number | null
        best: number | null
        label: string
        forms: number
        listed: boolean
      }[]
    >()
    expectTypeOf(await totals.take().optional().pluck("best")).toEqualTypeOf<
      number | null | undefined
    >()
    expectTypeOf(await totals.sum("total")).toEqualTypeOf<number | null>()
  })

  test("have the operators and inputs of their types, with null where the value may be NULL", () => {
    forms.where({ status: "draft", published: true, views: 1n, archivedAt: null })
    forms.where(row => matches(row, { status: "draft", name: "a" }))
    forms.where(row => row.published)
    forms.where(row => row.name.like("a%"))
    forms.where(row => row.views.gt(1n))
    // @ts-expect-error A value outside the enum is rejected.
    forms.where({ status: "missing" })
    // @ts-expect-error The column is not nullable.
    forms.where({ name: null })
    // @ts-expect-error A Boolean column has no text operators.
    forms.where(row => row.published.like("a%"))
    // @ts-expect-error The source has no column of this name.
    forms.where({ missing: 1 })
  })

  test("are nullable through a left join, also of a source", async () => {
    const rows = from(
      db.submission
        .leftJoin({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
        .select("id", submission => ({
          name: submission.$joined.form.name,
          note: submission.$joined.form.note,
        })),
    )
    rows.where({ name: null })
    expectTypeOf(await rows.select("*")).toEqualTypeOf<
      { id: string; name: string | null; note: string | number }[]
    >()
    expectTypeOf(
      await db.form
        .leftJoin({ row: rows }, form => form.$joined.row.name.eq(form.name))
        .select(form => ({
          id: form.$joined.row.id,
        })),
    ).toEqualTypeOf<{ id: string | null }[]>()
  })

  test("of an aggregate of a group take NULL only where the aggregate may be NULL, also with a conversion of NULL", async () => {
    const groups = from(
      db.form.groupBy("id").select("id", form => ({
        label: max(form.label),
        filtered: max(form.label, { filter: form.published }),
        note: max(form.note),
      })),
    )
    expectTypeOf(await groups.select("*")).toEqualTypeOf<
      { id: string; label: string; filtered: string | number; note: string | number }[]
    >()
    groups.where({ filtered: null, note: null })
    groups.where({ label: "a" })
    // @ts-expect-error A group has a row, whose label is not NULL.
    groups.where({ label: null })
    for (const direction of ["after", "before"] as const) {
      groups.orderBy("filtered", "note")[direction]({ filtered: null, note: null })
      groups.orderBy("label")[direction]({ label: "a" })
      // @ts-expect-error A group has a row, whose label is not NULL.
      groups.orderBy("label")[direction]({ label: null })
    }
    expectTypeOf(
      await groups.select(group => ({
        label: group.label.upper(),
        filtered: group.filtered.upper(),
      })),
    ).toEqualTypeOf<{ label: string; filtered: string | null }[]>()

    // An empty code is read as null, which does not make the column nullable.
    const codes = db.form.select("id", form => ({
      code: max(form.code),
      filteredCode: max(form.code, { filter: form.published }),
    }))
    for (const source of [
      from(codes.groupBy("id")),
      from(
        db.form.groupBy("id").select("id", form => ({
          code: max(form.code),
          filteredCode: max(form.code, { filter: form.published }),
        })),
      ),
    ]) {
      expectTypeOf(
        await source.select(group => ({
          code: group.code.upper(),
          filteredCode: group.filteredCode.upper(),
        })),
      ).toEqualTypeOf<{ code: string; filteredCode: string | null }[]>()
    }

    // The column and its aggregate have one type in a group.
    const labels = from(
      db.form.groupBy("label").select(form => ({
        label: flag ? max(form.label) : form.label,
      })),
    )
    expectTypeOf(await labels.pluck("label")).toEqualTypeOf<string[]>()

    const joined = from(
      db.submission
        .leftJoin({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
        .groupBy("id")
        .select("id", submission => ({
          label: max(submission.$joined.form.label),
        })),
    )
    expectTypeOf(await joined.pluck("label")).toEqualTypeOf<(string | number)[]>()
    joined.where({ label: null })
  })

  test("take NULL as a boundary where the value may be NULL", () => {
    for (const direction of ["after", "before"] as const) {
      forms.orderBy("archivedAt", "id")[direction]({ archivedAt: null, id: "a" })
      forms.orderBy({ archivedAt: "desc nulls last" })[direction]({ archivedAt: null })
      // @ts-expect-error The column is never NULL.
      forms.orderBy("id")[direction]({ id: null })
    }
  })

  test("have the values of an expression whose type tells no operators", async () => {
    const named = from(
      db.form.select(form => ({
        name: form.name as Expression<string>,
      })),
    )
    expectTypeOf(await named.pluck("name")).toEqualTypeOf<string[]>()
  })

  test("are those of a source at any depth", async () => {
    const nested = from(from(from(forms.select("id", "status")).select("*")).select("status"))
    expectTypeOf(await nested.pluck("status")).toEqualTypeOf<("draft" | "published")[]>()
    nested.where({ status: "draft" })
  })
})

describe("a query over a source", () => {
  test("starts from a union of queries with the same fields, also of other tables, row modes, and groups", async () => {
    const differentRowModes = from(flag ? db.form.select("id") : db.form.take().select("id"))
    expectTypeOf(await differentRowModes.select("id")).toEqualTypeOf<{ id: string }[]>()
    differentRowModes.where({ id: "a" })
    const differentTables = from(flag ? db.form.select("id") : db.submission.select("id"))
    expectTypeOf(await differentTables.select("id")).toEqualTypeOf<{ id: string }[]>()
    const all = db.form.select("id", "name", "price", "code")
    const groups = db.form.groupBy("id").select("id", form => ({
      name: max(form.name),
      price: max(form.price),
      code: max(form.code),
    }))
    const rowsOrGroups = from(flag ? all : groups)
    expectTypeOf(await rowsOrGroups.select("*")).toEqualTypeOf<
      { id: string; name: string; price: Price; code: string | null }[]
    >()
  })

  test("keeps NULL when only one of two queries can return it", async () => {
    const names = db.form.select("name")
    const largest = db.form.select(form => ({
      name: max(form.name),
    }))
    const rows = from(flag ? names : largest)

    rows.where({ name: null })
    expectTypeOf(await rows.select("name")).toEqualTypeOf<{ name: string | null }[]>()
  })

  test("has no relations, keys, or mutations", () => {
    // @ts-expect-error The source has no relations.
    forms.select(row => ({ submissions: row.submissions }))
    // @ts-expect-error The source has no primary key.
    forms.find("a")
    // @ts-expect-error The rows of a query cannot be changed.
    forms.insert({ id: "a" })
    // @ts-expect-error The rows of a query cannot be changed.
    forms.delete()
  })

  test("runs on a Db whose schema has the tables of its source", async () => {
    const rows = from(from(schema.form.select("id", "views")).select("id"))
    expectTypeOf(await db.$execute(rows.select("id"))).toEqualTypeOf<{ id: string }[]>()
    db.$compile(rows.select("id"))
    // @ts-expect-error The schema of the Db has no table "form".
    void otherDb.$execute(rows.select("id"))
  })

  test("requires the relations of its source, also as a source of a join", () => {
    const withSubmissions = db.form.select("id", form => ({
      submissions: form.submissions.count(),
    }))
    type Uses = StateOf<typeof withSubmissions>["uses"]
    const rows = from(withSubmissions).where({ submissions: 1 }).select("id")
    const joined = db.submission.join({ row: from(withSubmissions) }, submission =>
      submission.$joined.row.id.eq(submission.formId),
    )

    expectTypeOf<Uses>().not.toBeNever()
    expectTypeOf<StateOf<typeof rows>["uses"]>().toEqualTypeOf<Uses>()
    expectTypeOf<StateOf<typeof joined>["uses"]>().toEqualTypeOf<Uses>()
  })

  test("cannot stand in for a declared table", () => {
    // @ts-expect-error An alias takes a table.
    aliasOf(forms, "f")
    // @ts-expect-error The columns are those of a table.
    columnsOf(forms, "*")
    // @ts-expect-error A schema has tables.
    defineSchema({ forms: forms.table })
    // @ts-expect-error A query starts from a table, or from the query itself.
    from(forms.table)
  })
})

describe("join and leftJoin", () => {
  test("take a source, and a query over one takes joins", async () => {
    const drafts = from(db.form.where({ status: "draft" }).select("id", "name"))
    const joined = db.submission.join({ draft: drafts }, submission =>
      submission.$joined.draft.id.eq(submission.formId),
    )
    expectTypeOf(
      await joined.select("id", submission => ({
        name: submission.$joined.draft.name,
      })),
    ).toEqualTypeOf<{ id: string; name: string }[]>()
    expectTypeOf(
      await drafts
        .leftJoin({ submission: db.submission }, row => row.$joined.submission.formId.eq(row.id))
        .select("name", row => ({
          submissionId: row.$joined.submission.id,
        })),
    ).toEqualTypeOf<{ name: string; submissionId: string | null }[]>()
    // @ts-expect-error The source has only the columns that its query selects.
    joined.where(submission => submission.$joined.draft.status.eq("draft"))
  })
})

describe("from rejects", () => {
  test("a query without selected fields, of values, an aggregate, exists, or map", () => {
    // @ts-expect-error The query has no selected fields.
    from(db.form)
    // @ts-expect-error The query has no selected fields.
    from(db.form.where({ status: "draft" }))
    // @ts-expect-error The selection is empty.
    from(db.form.select())
    // @ts-expect-error The selection is empty.
    from(db.form.select(() => ({})))
    from(db.form.select("id").select(() => ({})))
    // @ts-expect-error The query gives values.
    from(db.form.pluck("name"))
    // @ts-expect-error The query gives values.
    from(db.form.get("name"))
    // @ts-expect-error The query gives a value.
    from(db.form.count())
    // @ts-expect-error The query gives a value.
    from(db.form.exists())
    // @ts-expect-error The query converts its rows.
    from(db.form.select("id").map(row => row.id))
    // @ts-expect-error A query of records converts its rows too.
    from(db.form.select("id").map(row => ({ id: row.id })))
  })

  test("fields without one type of column", () => {
    // @ts-expect-error Nested rows.
    from(db.form.select(form => ({ submissions: form.submissions.select("id") })))
    // @ts-expect-error A fixed field.
    from(db.form.select(() => ({ kind: fixed("form") })))
    // @ts-expect-error An optional field.
    from(db.form.select(flag ? "name" : "status"))
    // @ts-expect-error A union of types.
    from(db.form.select(form => ({ value: flag ? form.name : form.views })))
    // @ts-expect-error A union of a value and a nullable one of another type.
    from(db.form.select(form => ({ value: flag ? form.published : form.archivedAt })))
    // @ts-expect-error A union of types that decode to the same values and encode others.
    from(db.form.select(form => ({ value: flag ? form.slug : form.path })))
    const paths = db.form.select(form => ({
      value: flag ? max(form.slug) : max(form.path),
    }))
    // @ts-expect-error A union of such types of aggregates of a group.
    from(paths.groupBy("id"))
    const groupedPaths = db.form.groupBy("id").select(form => ({
      value: flag ? max(form.slug) : max(form.path),
    }))
    // @ts-expect-error A union of such types of aggregates of a group.
    from(groupedPaths)
    // @ts-expect-error A key that columns reserve.
    from(db.form.select(form => ({ $name: form.name })))
    // @ts-expect-error Keys that the type does not tell.
    from(db.form.select(form => ({ [String(flag)]: form.name })))
  })

  test("a union of queries of which one is rejected", () => {
    const ids = db.form.select("id")
    const fixedKinds = db.form.select("id", () => ({ kind: fixed("form") }))
    const query = ids as typeof ids | typeof fixedKinds
    // @ts-expect-error A query of the union has a fixed field.
    from(query)
    // @ts-expect-error A query of the union has no selected fields.
    from(ids as typeof ids | typeof db.form)
  })

  test("the input fields of a helper, which its type does not tell", () => {
    defineHelper(schema.form.select("id"), query => {
      // @ts-expect-error Other fields of the query are not known.
      from(query)
      return query
    })
  })

  test("with the reason in the type", () => {
    type Check<Q extends AnySelectQuery> = SourceQueryCheck<StateOf<Q>>
    const values = db.form.pluck("name")
    const nested = db.form.select("id", form => ({
      submissions: form.submissions.select("id"),
    }))
    const records = db.form.select("id")
    expectTypeOf<Check<typeof values>>().toEqualTypeOf<NotRecordSource>()
    expectTypeOf<Check<typeof db.form>>().toEqualTypeOf<NotRecordSource>()
    expectTypeOf<Check<typeof nested>>().toEqualTypeOf<NotColumnFields<"submissions">>()
    expectTypeOf<Check<typeof records>>().toEqualTypeOf<unknown>()
  })
})
