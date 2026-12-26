import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, sum } from "../expression/aggregates"
import { TRUE } from "../expression/constants"
import type { AnyExpression } from "../expression/expression"
import { coalesce } from "../expression/functions"
import { and, not, or } from "../expression/predicates"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable, declareView } from "../table/table"
import * as t from "../types"

import type { ColumnRefs } from "./column-refs"
import { includeDeleted } from "./derived/deleted-records"
import { defineHelper } from "./helper"
import type { JoinSource, JoinSourceCheck, LeftColumnRefs, NotOneSource } from "./join"
import { matches } from "./matches"
import { desc } from "./order"
import type { QueryResult } from "./rows"
import type { AnySelectQuery } from "./select"
import { from } from "./select"
import type { StateOf } from "./state"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  status: t.enum("form_status", ["draft", "published"]),
  published: t.boolean,
  note: t.text.nullable().transformWithNull({ decodeNull: () => 0 }),
})
const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  label: t.text,
  score: t.integer.nullable(),
})
const submission = declareTable(
  "submission",
  {
    id: t.uuid.primaryKey(),
    formId: t.uuid,
    removedAt: t.timestamptz.nullable(),
  },
  { softDelete: "removedAt" },
)
const formTag = declareTable("form_tag", {
  formId: t.uuid,
  tagId: t.uuid,
  position: t.integer,
})
const tag = declareTable("tag", {
  id: t.uuid.primaryKey(),
  name: t.text,
})
const settings = declareTable(
  "settings",
  {
    theme: t.text,
  },
  { singleton: true },
)

const publishedForm = declareView("published_form", {
  id: t.uuid,
  name: t.text,
})

const schema = defineSchema({
  form,
  field,
  submission,
  formTag,
  tag,
  settings,
  publishedForm,
}).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
    tags: many(tag, {
      from: "id",
      through: { table: formTag, from: "formId", to: "tagId" },
      to: "id",
    }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

declare const flag: boolean
declare const overlapping:
  | { form: typeof db.form; tag: typeof db.tag }
  | { form: typeof db.form; settings: typeof db.settings }

/** Result of executing query `Q`. */
type Executed<Q extends AnySelectQuery> = QueryResult<StateOf<Q>>

const joined = db.field.join({ form: db.form }, field => field.$joined.form.id.eq(field.formId))
const leftJoined = db.field.leftJoin({ form: db.form }, field =>
  field.$joined.form.id.eq(field.formId),
)

describe("$joined", () => {
  test("gives the columns of the source to the callbacks of the query", async () => {
    const query = joined
      .where(field => field.$joined.form.published)
      .where(field => and(matches(field.$joined.form, { status: "draft" }), { label: "Email" }))
      .orderBy(field => [desc(field.$joined.form.name), field.id])
      .distinctOn(field => field.$joined.form.name)
      .select("id", field => ({
        name: field.$joined.form.name,
        note: field.$joined.form.note,
      }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      { id: string; name: string; note: string | number }[]
    >()
    expectTypeOf(await joined.pluck(field => field.$joined.form.status)).toEqualTypeOf<
      ("draft" | "published")[]
    >()
    expectTypeOf(await joined.max(field => field.$joined.form.name)).toEqualTypeOf<string | null>()
    expectTypeOf(
      await joined
        .groupBy(field => field.$joined.form.name)
        .having(field => field.$joined.form.name.ne(""))
        .select(field => ({
          name: field.$joined.form.name,
          fields: count(),
          score: sum(field.score),
        })),
    ).toEqualTypeOf<{ name: string; fields: number; score: number | null }[]>()
  })

  test("gives nullable columns after leftJoin, with the operators of their types, but not in its own condition", () => {
    db.field.leftJoin({ form: db.form }, field => {
      expectTypeOf(field.$joined.form.name).toExtend<AnyExpression<string>>()
      return field.$joined.form.id.eq(field.formId)
    })
    const query = leftJoined
      .where(field => or(field.$joined.form.id.isNull(), field.$joined.form.name.like("S%")))
      .select(field => ({
        name: field.$joined.form.name,
        status: field.$joined.form.status,
        note: field.$joined.form.note,
        title: coalesce(field.$joined.form.name, "Untitled"),
        own: field.label,
      }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      {
        name: string | null
        status: "draft" | "published" | null
        note: string | number
        title: string
        own: string
      }[]
    >()
  })

  test("gives the sources of every join, whose columns keep the nullability of their own join", () => {
    const query = leftJoined
      .join({ twin: db.field }, field => {
        expectTypeOf(field.$joined.form.name).not.toExtend<AnyExpression<string>>()
        return field.$joined.twin.formId.eq(field.$joined.form.id)
      })
      .select(field => ({
        formName: field.$joined.form.name,
        label: field.$joined.twin.label,
      }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      { formName: string | null; label: string }[]
    >()
  })

  test("stays beside the relations and $through of the query", () => {
    const query = db.form.select(form => ({
      tags: form.tags
        .join({ other: db.formTag }, tag =>
          and(
            tag.$joined.other.tagId.eq(tag.id),
            tag.$joined.other.position.gt(tag.$through.position),
          ),
        )
        .select(tag => ({
          position: tag.$through.position,
          other: tag.$joined.other.position,
        })),
      fields: form.fields
        .join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
        .select(field => ({
          joined: field.$joined.form.name,
          related: field.form.select("name"),
        })),
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      {
        tags: { position: number; other: number }[]
        fields: { joined: string; related: { name: string } }[]
      }[]
    >()
  })

  test("is left out of a spread of the references", () => {
    const query = joined.select(({ form: _, ...columns }) => columns)
    const spread = leftJoined.select(field => ({
      ...field.$joined.form,
      fieldId: field.id,
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      { id: string; formId: string; label: string; score: number | null }[]
    >()
    expectTypeOf<Executed<typeof spread>[number]["name"]>().toEqualTypeOf<string | null>()
  })

  test("has no relations of the joined table", () => {
    // @ts-expect-error A source gives only its columns.
    joined.where(field => field.$joined.form.fields.exists())
    // @ts-expect-error The query joins no source of this name.
    joined.where(field => field.$joined.tag.id.isNull())
    // @ts-expect-error The query has no joins.
    db.field.where(field => field.$joined.form.published)
    // @ts-expect-error Object conditions name the columns and the relations of the table of the query.
    joined.where({ name: "Survey" })
    // @ts-expect-error Column keys name the columns of the table of the query.
    joined.select("name")
  })
})

describe("the source", () => {
  test("is a query of a table, a view, or a singleton table, bound or unbound, also with the deleted records", () => {
    schema.field.join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
    db.form.join({ submission: db.submission.use(includeDeleted) }, form =>
      form.$joined.submission.formId.eq(form.id),
    )
    db.form.join({ settings: db.settings }, form => form.$joined.settings.theme.eq(form.name))
    db.form.join({ published: db.publishedForm }, form => form.$joined.published.id.eq(form.id))
    from(field).join({ form: from(form) }, field => field.$joined.form.id.eq(field.formId))
  })

  test("can be an object of an interface", () => {
    interface Source {
      form: typeof db.form
    }
    const source: Source = { form: db.form }

    db.field.join(source, field => field.$joined.form.id.eq(field.formId))
  })

  test("has one string key, which types know", () => {
    const optional: { form?: typeof db.form } = {}
    const optionalMember: { toString?: typeof db.form } = { toString: db.form }
    const dynamic: Record<string, typeof db.form> = {}
    const prefixed: Record<`form${number}`, typeof db.form> = {}
    const either = flag ? { form: db.form } : { other: db.form }
    const mixed: Record<string, typeof db.form> & { form: typeof db.form } = { form: db.form }
    const symbol: unique symbol = Symbol("form")

    // @ts-expect-error The object has no source.
    db.field.join({}, TRUE)
    // @ts-expect-error A call joins one source.
    db.field.join({ form: db.form, tag: db.tag }, TRUE)
    // @ts-expect-error The key is optional.
    db.field.join(optional, TRUE)
    // The error tells the reason only when the object fits the constraint.
    expectTypeOf(optional).toExtend<JoinSource<typeof optional>>()
    expectTypeOf<JoinSourceCheck<typeof optional>>().toEqualTypeOf<NotOneSource>()
    // @ts-expect-error The key is optional, also one that names a member of Object.
    db.field.join(optionalMember, TRUE)
    db.field.join({ toString: db.form }, field => field.$joined.toString.id.eq(field.formId))
    // @ts-expect-error The key is not known.
    db.field.join(dynamic, TRUE)
    // @ts-expect-error The key is not known.
    db.field.leftJoin(prefixed, TRUE)
    // @ts-expect-error The key is one of several.
    db.field.leftJoin(either, TRUE)
    // @ts-expect-error The object may have other keys.
    db.field.join(mixed, TRUE)
    // @ts-expect-error Each branch of the union has two sources, although they share one key.
    db.field.join(overlapping, TRUE)
    // @ts-expect-error A symbol names no source.
    db.field.join({ [symbol]: db.form }, TRUE)
    // @ts-expect-error A number is not a name.
    db.field.join({ 0: db.form }, TRUE)
  })

  test("is neither a table declaration nor a query of values, an aggregate, or map", () => {
    // @ts-expect-error A declaration is not a query.
    db.field.join({ form }, TRUE)
    // @ts-expect-error A query of values has no columns of its table.
    db.field.join({ form: db.form.pluck("id") }, TRUE)
    // @ts-expect-error An aggregate is a value.
    db.field.join({ form: db.form.count() }, TRUE)
    // @ts-expect-error The result of map is no row.
    db.field.join({ form: db.form.select("id").map(row => row.id) }, TRUE)
  })
})

describe("the callback of the source", () => {
  test("receives the columns, the relations, and the joined sources, and returns the rows of a query", () => {
    const query = joined
      .leftJoin(
        field => ({
          next: from(
            field.form
              .select("id", form => ({
                title: form.name,
              }))
              .where(form => form.name.ne(field.$joined.form.name)),
          ),
        }),
        field => field.$joined.next.id.ne(field.formId),
      )
      .join(field => ({
        total: from(
          db.submission.where({ formId: field.$joined.next.id }).select(() => ({
            submissions: count(),
          })),
        ),
      }))
      .select("id", field => ({
        title: field.$joined.next.title,
        submissions: field.$joined.total.submissions,
      }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      { id: string; title: string | null; submissions: number }[]
    >()
  })

  test("can take its query from a generic function, which keeps the fields that the function selects", () => {
    const byId = from(db.field.select("id"))
    const joinLast = <Q extends typeof byId>(makeRows: (formId: AnyExpression<string>) => Q) =>
      db.form.leftJoin(form => ({ last: makeRows(form.id) }))
    const query = joinLast(formId =>
      from(db.field.where({ formId }).limit(1).select("id", "label")),
    ).select(form => ({
      label: form.$joined.last.label,
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ label: string | null }[]>()
  })

  test("must return one named query wrapped in from or result of cte", () => {
    // @ts-expect-error A table is not wrapped in from, also as one of two sources.
    db.form.join(() => ({ field: flag ? db.field : from(db.field.select("id")) }))
    // @ts-expect-error Also with a condition.
    db.form.join(() => ({ field: db.field }), TRUE)
    // @ts-expect-error A table reads no row of the query: pass it without a callback.
    db.form.join(() => ({ field: db.field }))
    // @ts-expect-error A relation is passed to from.
    db.form.join(form => ({ field: form.fields }))
    // @ts-expect-error A query is passed to from.
    db.form.leftJoin(form => ({ field: form.fields.select("id") }))
    // @ts-expect-error The source has no name.
    db.form.join(form => from(form.fields.select("id")))
    // @ts-expect-error The object has no source.
    db.form.join(() => ({}))
    // @ts-expect-error A call joins one source.
    db.form.join(() => ({ a: from(db.tag.select("id")), b: from(db.tag.select("id")) }))
  })
})

describe("the condition", () => {
  test("is a Boolean expression, SQL text, or a query of one Boolean value, also combined", () => {
    db.field.join({ form: db.form }, TRUE)
    db.field.join({ form: db.form }, field => sql`${field.$joined.form.id} = ${field.formId}`)
    db.field.join({ form: db.form }, () => db.submission.exists())
    db.field.join({ form: db.form }, field =>
      or(
        and(field.$joined.form.id.eq(field.formId), field.$joined.form.status.eq("draft")),
        not(field.form.get("published")),
      ),
    )
  })

  test("is optional only after a callback", () => {
    db.form.join(form => ({ field: from(form.fields.select("id")) }))
    db.form.join(
      form => ({ field: from(form.fields.select("id")) }),
      form => form.$joined.field.id.ne(form.id),
    )
    // @ts-expect-error Without a condition, every row of the table would match.
    db.field.join({ form: db.form })
    // @ts-expect-error Without a condition, every row of the query would match.
    db.field.leftJoin({ form: from(db.form.select("id")) })
  })

  test("is not an object of column values, also in and, or, and not, nor another value", () => {
    // @ts-expect-error A condition on columns names their source: matches(field.$joined.form, { published: true }).
    db.field.join({ form: db.form }, { label: "Email" })
    // @ts-expect-error A condition on columns names their source.
    db.field.join({ form: db.form }, () => ({ label: "Email" }))
    // @ts-expect-error A condition on columns names their source.
    db.field.join({ form: db.form }, field => and(field.$joined.form.published, { label: "Email" }))
    // @ts-expect-error A condition on columns names their source.
    db.field.join({ form: db.form }, () => not({ label: "Email" }))
    // @ts-expect-error A condition on columns names their source; the runtime gets only TRUE.
    db.field.join({ form: db.form }, () => or({ label: "Email" }, TRUE))
    // @ts-expect-error A Boolean value is not an expression: use TRUE or FALSE.
    db.field.join({ form: db.form }, () => true)
    // @ts-expect-error The expression is not Boolean.
    db.field.join({ form: db.form }, field => field.label)
  })
})

describe("a query with a join", () => {
  test("keeps the methods of its rows, and applies only to many rows", async () => {
    expectTypeOf(await joined.find("a").select("label")).toEqualTypeOf<{ label: string }>()
    expectTypeOf(await joined.count()).toEqualTypeOf<number>()
    expectTypeOf(await joined.take().optional().get("id")).toEqualTypeOf<string | undefined>()
    db.field.limit(5).distinctOn("formId").join({ form: db.form }, TRUE)

    // @ts-expect-error A join could repeat the row.
    db.field.take().join({ form: db.form }, TRUE)
    // @ts-expect-error A join could repeat the row.
    db.field.find("a").leftJoin({ form: db.form }, TRUE)
    // @ts-expect-error An aggregate has one row.
    db.field.count().join({ form: db.form }, TRUE)
  })

  test("in a union with another query gives the sources that both have, nullable where one is a left join", () => {
    const byKind = flag ? joined : leftJoined
    const byName = flag
      ? joined
      : db.field.join({ other: db.form }, field => field.$joined.other.id.eq(field.formId))

    byKind.where(field => {
      expectTypeOf(field.$joined.form.name).not.toExtend<AnyExpression<string>>()
      expectTypeOf(field.$joined.form.name).toExtend<AnyExpression<string | null>>()
      return TRUE
    })
    // @ts-expect-error One of the queries joins no source of this name.
    byName.where(field => field.$joined.form.published)
  })

  test("takes helpers of its table, and a helper can join a source", async () => {
    const addLabel = defineHelper(schema.field, query => query.select("label"))
    const addFormName = defineHelper(schema.field, query =>
      query
        .leftJoin({ helperForm: schema.form }, field =>
          field.$joined.helperForm.id.eq(field.formId),
        )
        .select(field => ({
          formName: field.$joined.helperForm.name,
        })),
    )
    const pluckFormName = defineHelper(schema.field, query =>
      query
        .join({ helperForm: schema.form }, field => field.$joined.helperForm.id.eq(field.formId))
        .pluck(field => field.$joined.helperForm.name),
    )
    const getFormName = defineHelper(schema.field, query =>
      query
        .leftJoin({ helperForm: schema.form }, field =>
          field.$joined.helperForm.id.eq(field.formId),
        )
        .take()
        .get(field => field.$joined.helperForm.name),
    )

    expectTypeOf(
      await joined
        .use(addLabel)
        .use(addFormName)
        .where(field => field.$joined.form.published),
    ).toEqualTypeOf<{ label: string; formName: string | null }[]>()
    expectTypeOf(await db.field.use(pluckFormName)).toEqualTypeOf<string[]>()
    expectTypeOf(await db.field.use(getFormName)).toEqualTypeOf<string | null>()
    // @ts-expect-error A join could repeat the row.
    db.field.take().use(addFormName)
  })

  test("gives the sources that a helper joins to the later callbacks, beside its own and $through", () => {
    const joinForm = defineHelper(schema.field, query =>
      query.leftJoin({ helperForm: schema.form }, field =>
        field.$joined.helperForm.id.eq(field.formId),
      ),
    )
    const joinPublishedForm = defineHelper(schema.field, query =>
      query.use(joinForm).where(field => field.$joined.helperForm.published),
    )
    const joinFields = defineHelper(schema.tag, query => query.join({ field: schema.field }, TRUE))

    joined.use(joinPublishedForm).where(field => {
      expectTypeOf(field.$joined.form).toEqualTypeOf<ColumnRefs<typeof form>>()
      expectTypeOf(field.$joined.helperForm.name).toEqualTypeOf<
        LeftColumnRefs<(typeof form)["columns"]>["name"]
      >()
      return TRUE
    })
    db.form.select(form => ({
      tags: form.tags
        .use(joinFields)
        .orderBy(tag => [tag.$through.position, tag.$joined.field.label])
        .pluck("name"),
    }))
  })

  test("is one query, with the sources of every branch, after a helper that joins in some branches", async () => {
    const maybeJoinForm = defineHelper(schema.field, (query, joins: boolean) =>
      joins
        ? query
            .join({ helperForm: schema.form }, field =>
              field.$joined.helperForm.id.eq(field.formId),
            )
            .where(field => field.$joined.helperForm.published)
        : query,
    )
    const joinEither = defineHelper(schema.field, (query, left: boolean) =>
      left
        ? query.leftJoin({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
        : query.join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId)),
    )
    const maybeJoined = db.field.use(maybeJoinForm, flag)

    expectTypeOf(await maybeJoined.select("label")).toEqualTypeOf<{ label: string }[]>()
    db.field.take().use(maybeJoinForm, false)
    // @ts-expect-error One of the branches joins no source.
    maybeJoined.where(field => field.$joined.helperForm.published)

    expectTypeOf(
      await db.field.use(joinEither, flag).select(field => ({
        name: field.$joined.form.name,
      })),
    ).toEqualTypeOf<{ name: string | null }[]>()
  })

  test("is one query, with none of the sources, after a helper whose branches join sources under different names", async () => {
    const joinOne = defineHelper(schema.field, (query, joinsForm: boolean) =>
      joinsForm ? query.join({ form: schema.form }, TRUE) : query.join({ tag: schema.tag }, TRUE),
    )
    const joinedOne = db.field.use(joinOne, flag)

    expectTypeOf(await joinedOne.select("label").take()).toEqualTypeOf<{ label: string }>()
    // @ts-expect-error One of the branches joins no source of this name.
    joinedOne.where(field => field.$joined.form.published)
    // @ts-expect-error One of the branches joins no source of this name.
    joinedOne.orderBy(field => field.$joined.tag.name)
    // @ts-expect-error Each of the branches could repeat the row.
    db.field.take().use(joinOne, flag)
  })

  test("rejects a choice between helpers that join different sources", async () => {
    const joinForm = defineHelper(schema.field, query => query.join({ form: schema.form }, TRUE))
    const leftJoinForm = defineHelper(schema.field, query =>
      query.leftJoin({ form: schema.form }, TRUE),
    )
    const joinTag = defineHelper(schema.field, query => query.join({ tag: schema.tag }, TRUE))
    const labeled = defineHelper(schema.field, query => query.where({ label: "a" }))
    const joinLabeled = defineHelper(schema.field, query => query.use(joinForm).use(labeled))

    db.field
      .use(flag ? joinForm : joinLabeled)
      .where(field => field.$joined.form.published)
      .select("id")
    expectTypeOf(
      await db.field.use(flag ? joinForm : leftJoinForm).select(field => ({
        name: field.$joined.form.name,
      })),
    ).toEqualTypeOf<{ name: string | null }[]>()
    // @ts-expect-error The helpers join different sources.
    db.field.use(flag ? joinForm : joinTag)
    // @ts-expect-error The helper joins another source.
    const otherSource: typeof joinForm = joinTag
    // @ts-expect-error The helper joins no source.
    const noSource: typeof joinForm = labeled
    // @ts-expect-error The helper joins a source, so it applies neither to a query of one row nor to a mutation.
    const source: typeof labeled = joinForm
    void [otherSource, noSource, source]
  })

  test("nests in other queries, whose Db runs it", async () => {
    expectTypeOf(
      await db.form.select(form => ({
        names: schema.field
          .join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
          .where({ formId: form.id })
          .pluck(field => field.$joined.form.name),
      })),
    ).toEqualTypeOf<{ names: string[] }[]>()
  })
})
