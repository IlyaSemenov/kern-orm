import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { coalesce } from "../expression/functions"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import type { ColumnRefs, RelationRefs } from "./column-refs"
import { defineHelper } from "./helper"
import type { AnyMutationQuery } from "./mutation"
import type { RequiredScalarQuery } from "./operand"
import type { ResultOf, SelectQuery } from "./select"
import { from } from "./select"
import type { EmptyRecord, FoundKey, QueryStateOf, StateOf } from "./state"
import type { InsertValues, UpdateSet, UpdateValues } from "./values"

declare const flag: boolean

const post = declareTable("post", {
  id: t.uuid.primaryKey().hasDefault(),
  title: t.text,
  subtitle: t.text.nullable(),
  publishedAt: t.timestamptz.hasDefault(),
  status: t.text.default("draft"),
  commentCount: t.integer.nullable(),
  hasComments: t.boolean.nullable(),
})

const comment = declareTable("comment", {
  id: t.uuid.primaryKey(),
  postId: t.uuid,
})

const blog = defineSchema({ post, comment }).$relations({
  post: {
    comments: many(comment, { from: "id", to: "postId" }),
  },
  comment: {
    post: one(post, { from: "postId", to: "id", required: true }),
  },
})

const db = bindSchema(blog, createDatabase({ driver: createRecordingDriver().driver }))

const vote = declareTable(
  "vote",
  {
    id: t.uuid.primaryKey().hasDefault(),
    postId: t.uuid,
    userId: t.uuid,
    votes: t.integer,
    note: t.text.nullable(),
  },
  { unique: [["postId", "userId"]] },
)
const votes = bindSchema(
  defineSchema({ vote }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

describe("values", () => {
  test("require the columns without a default that are not nullable", () => {
    expectTypeOf<keyof InsertValues<typeof post>>().toEqualTypeOf<
      "id" | "title" | "subtitle" | "publishedAt" | "status" | "commentCount" | "hasComments"
    >()

    blog.post.insert({ title: "Hello" })
    blog.post.insert({
      title: "Hello",
      subtitle: null,
      publishedAt: new Date(),
      status: "published",
      id: undefined,
    })
    // @ts-expect-error A column without a default that is not nullable is required.
    blog.post.insert({ subtitle: "World" })
    // @ts-expect-error `undefined` omits a column, so a required column rejects it.
    blog.post.insertMany([{ title: undefined }])
    // @ts-expect-error A column that is not nullable rejects `null`.
    blog.post.insert({ title: null })
  })

  test("take expressions of the values of their columns", () => {
    blog.post.insert({ title: sql`'Hello'`, subtitle: sql`NULL` })
    blog.post.find("post-id").update(columns => ({
      subtitle: columns.title,
      title: sql(t.text)`upper(${columns.title})`,
    }))
    // @ts-expect-error A column that is not nullable rejects an expression that may be `NULL`.
    blog.post.find("post-id").update(columns => ({ title: columns.subtitle }))
    // @ts-expect-error An expression of other values is rejected.
    blog.post.insert({ title: sql(t.integer)`1` })
  })

  test("check stored nullability and compatible values for assignments and defaults", () => {
    const slug = t.text.transformWithNull({ decode: value => value || null, encodeNull: () => "" })
    const name = t.text.nullable().transformWithNull({ decodeNull: () => "" })
    const forms = from(
      declareTable("form", {
        slug,
        name,
      }),
    )
    const nullable = sql(t.text.nullable())`NULL::text`
    forms.insert({ slug: null, name: nullable })
    forms.all().update({ name: nullable })
    forms.all().update(f => ({ name: f.slug }))
    name.default(nullable)
    name.columnName("label").defaultOnUpdate(() => nullable)

    // @ts-expect-error A decoded null on a NOT NULL column does not permit SQL NULL.
    forms.insert({ slug: nullable })
    // @ts-expect-error The source may be SQL NULL even though its decoded value is a string.
    forms.all().update(f => ({ slug: f.name }))
    // @ts-expect-error A default expression can supply SQL NULL.
    slug.default(nullable)
    // @ts-expect-error A callback cannot supply SQL NULL to this column either.
    slug.columnName("key").defaultOnUpdate(() => nullable)
    // @ts-expect-error The non-NULL result values of the expression must also be compatible.
    forms.all().update({ name: sql(t.text.transformWithNull({ decode: Number }))`'1'` })
  })

  test("take null only of a nullable type, whatever the `encode` of transform takes", () => {
    const name = t.text.transform({
      decode: value => value,
      encode: (value: string | null) => value ?? "",
    })
    const forms = from(
      declareTable("form", {
        name,
        hint: name.nullable(),
      }),
    )
    forms.insert({ name: "Survey", hint: null })
    // @ts-expect-error The column is not nullable.
    forms.insert({ name: null })
    // @ts-expect-error The column is not nullable.
    forms.all().update({ name: null })
  })

  test("take the same SQL timestamp for string and Date columns, including as a default", () => {
    const now = sql`now()`
    const asDate = t.timestamptz.transform({ decode: text => new Date(text) })
    const event = declareTable("event", {
      createdAt: t.timestamptz.default(now),
      updatedAt: asDate.defaultOnUpdate(() => now),
    })
    const { event: events } = defineSchema({ event })
    events.insert({ createdAt: now, updatedAt: now })
    events.all().update({ createdAt: now, updatedAt: now })
    const optionalDate = asDate.nullable().transformWithNull({ decodeNull: () => undefined })
    optionalDate.default(sql(asDate.nullable())`now()`)
    // @ts-expect-error The timestamp column takes timestamp inputs.
    events.insert({ updatedAt: 123 })
  })

  test("take literals of the values of their columns in a callback", () => {
    const article = declareTable("article", {
      id: t.uuid.primaryKey(),
      status: t.enum("article_status", ["draft", "live"]),
      history: t.array(t.enum("article_status", ["draft", "live"])),
    })
    const found = defineSchema({ article }).article.find("article-id")
    const published = true as boolean

    found.update(() => ({ status: "live" }))
    found.update(() => ({ status: published ? "live" : "draft" }))
    found.update(() => ({ history: ["draft", "live"] }))
    found.update(columns => ({ status: "live", history: columns.history }))

    // @ts-expect-error A literal of other values is rejected.
    found.update(() => ({ status: "archived" }))
    // @ts-expect-error A literal of other values is rejected.
    found.update(columns => ({ status: "archived", history: columns.history }))
  })

  test("take a query of one value of the values of their columns", () => {
    blog.post.insert({ title: "Hello", subtitle: blog.comment.get("id") })
    blog.post.insert({ title: blog.comment.min("id").coalesce("Hello") })
    blog.post.insertMany([{ title: "Hello", subtitle: blog.comment.max("id") }])
    blog.post.find("post-id").update({ subtitle: blog.comment.get("id") })
    blog.post.find("post-id").update(() => ({
      subtitle: blog.comment.get("id"),
    }))

    // @ts-expect-error A query of other values is rejected.
    blog.post.insert({ title: blog.comment.exists() })
    // @ts-expect-error A query of an array is not of one value.
    blog.post.find("post-id").update({ subtitle: blog.comment.pluck("id") })
    // @ts-expect-error A query of records is not of one value.
    blog.post.find("post-id").update({ subtitle: blog.comment.select("id") })
  })

  test("reject a query of a mutation", () => {
    // Annotated with a state of `any`, so that the state alone does not tell it from a query of one value.
    const mutation: AnyMutationQuery = blog.comment.find("comment-id").delete().get("id")

    // @ts-expect-error A mutation is not a value of a column.
    blog.post.find("post-id").update({ title: mutation })
    // @ts-expect-error A mutation is not a value of a column.
    blog.post.find("post-id").update({ subtitle: mutation })
  })

  test("take a query that requires its row for a column that is not nullable", () => {
    const found = blog.post.find("post-id")
    const commentId = blog.comment.get("id")

    blog.post.insert({ title: commentId })
    blog.post.insertMany([{ title: blog.comment.find("comment-id").get("id") }])
    found.upsert({ title: commentId })
    found.update({ title: commentId })
    found.update(() => ({ title: commentId }))
    found.update({ title: blog.comment.take().optional().required().get("id") })
    blog.post.insert({ title: "Hello" }).onConflict("id").update({ title: commentId })

    const optional = blog.comment.take().optional().get("id")
    found.update({ subtitle: optional })
    found.update({ title: coalesce(optional, "Hello") })
    // @ts-expect-error The query allows a missing row.
    blog.post.insert({ title: optional })
    // @ts-expect-error The query allows a missing row.
    blog.post.insertMany([{ title: optional }])
    // @ts-expect-error The query allows a missing row.
    found.upsert({ title: optional })
    // @ts-expect-error The query allows a missing row.
    found.update({ title: optional })
    // @ts-expect-error The query allows a missing row.
    found.update(() => ({ title: optional }))
    // @ts-expect-error The query allows a missing row.
    blog.post.insert({ title: "Hello" }).onConflict("id").update({ title: optional })
    // @ts-expect-error The method `coalesce` keeps a missing row missing.
    found.update({ title: optional.coalesce("Hello") })
    // @ts-expect-error A query of a record that allows a missing row does not require its value either.
    found.update({ title: blog.comment.take().nullable().get("id") })
    // @ts-expect-error An expression of the value does not require the row.
    found.update({ title: commentId.expr() })

    const settings = declareTable("settings", { locale: t.text }, { singleton: true })
    const { settings: current } = defineSchema({ settings })
    found.update({ title: current.required().get("locale") })
    // @ts-expect-error The row of a singleton table may be missing.
    found.update({ title: current.get("locale") })
  })

  test("take a query of a relation that requires its row for a column that is not nullable", () => {
    const reply = declareTable("reply", {
      id: t.uuid.primaryKey(),
      parentId: t.uuid.nullable(),
      threadId: t.uuid,
    })
    const thread = declareTable("thread", {
      id: t.uuid.primaryKey(),
    })
    const replies = defineSchema({ reply, thread })
      .$relations({
        reply: {
          parent: one(reply, { from: "parentId", to: "id" }),
          thread: one(thread, { from: "threadId", to: "id", required: true }),
        },
      })
      .reply.all()

    replies.update(({ thread }) => ({ threadId: thread.get("id") }))
    replies.update(({ thread }) => ({ threadId: thread.where({ id: "x" }).required().get("id") }))
    replies.update(({ parent }) => ({ threadId: parent.required().get("threadId") }))
    // @ts-expect-error The relation does not guarantee a record that also passes a filter.
    replies.update(({ thread }) => ({ threadId: thread.where({ id: "x" }).get("id") }))
    // @ts-expect-error The record of a relation that is not required may be missing.
    replies.update(({ parent }) => ({ threadId: parent.get("threadId") }))
  })

  test("take a query whose value is never NULL for a column that is not nullable", () => {
    const found = blog.post.find("post-id")

    found.update({ title: blog.post.get("title") })
    found.update({ title: blog.post.get("subtitle").coalesce("Hello") })
    found.update({ title: blog.post.max("title").coalesce("Hello") })
    votes.vote.find("vote-id").update({ votes: blog.post.count() })

    // @ts-expect-error The column of the query is nullable.
    found.update({ title: blog.post.get("subtitle") })
    // @ts-expect-error The column of the query is nullable.
    found.update({ title: blog.post.get(columns => columns.subtitle) })
    // @ts-expect-error An aggregate without values is `NULL`.
    found.update({ title: blog.post.max("title") })
    // @ts-expect-error An aggregate without values is `NULL`.
    votes.vote.find("vote-id").update({ votes: votes.vote.sum("votes") })
  })

  test("take a query by its stored value for a column that is not nullable", () => {
    const schema = defineSchema({
      form: declareTable("form", {
        title: t.text,
        note: t.text.nullable(),
        // Never `NULL`, though its values include `null`.
        slug: t.text.transformWithNull({ decode: value => value || null, encodeNull: () => "" }),
        // May be `NULL`, though its values do not include `null`.
        name: t.text.nullable().transformWithNull({ decodeNull: () => "" }),
      }),
    })

    schema.form.all().update({ title: schema.form.get("slug") })
    schema.form.all().update({ slug: schema.form.get("slug") })
    schema.form.all().update({ slug: schema.form.get("title") })
    schema.form.all().update({ name: schema.form.max("name") })
    schema.form.all().update({ title: schema.form.get("name").coalesce("Hello") })

    // @ts-expect-error The stored value may be `NULL`.
    schema.form.all().update({ title: schema.form.get("name") })
    // @ts-expect-error The stored value may be `NULL`.
    schema.form.all().update({ slug: schema.form.get("name") })
    // @ts-expect-error The stored value may be `NULL`.
    schema.form.all().update({ title: schema.form.get(columns => columns.name) })
    // @ts-expect-error An aggregate without values is `NULL`.
    schema.form.all().update({ slug: schema.form.max("slug") })
    // @ts-expect-error `null` of a value without conversions is `NULL`, though the values of the column include `null`.
    schema.form.all().update({ slug: schema.form.max("title") })
    // @ts-expect-error `null` of a value without conversions is `NULL`, though the values of the column include `null`.
    schema.form.all().update({ slug: schema.form.get("note") })
    // @ts-expect-error A query of other stored values is rejected.
    schema.form.all().update({ title: schema.form.count() })
  })

  test("take a value typed by a column that is not nullable for a nullable column", () => {
    const value = null! as InsertValues<typeof post>["title"]

    blog.post.insert({ title: value, subtitle: value })
    blog.post.all().update({ subtitle: value })

    const item = declareTable("item", {
      // Its values include `null`, which is not `NULL`.
      title: t.text.transformWithNull({ decode: value => value || null, encodeNull: () => "" }),
      note: t.text.nullable(),
      size: t.integer.nullable(),
    })
    const converted = null! as Extract<
      InsertValues<typeof item>["title"],
      RequiredScalarQuery<string | null>
    >
    defineSchema({ item }).item.insert({ title: converted, note: converted })
    // @ts-expect-error A value of another type is rejected.
    defineSchema({ item }).item.all().update({ size: converted })
  })

  test("take a query by its stored value for a nullable column", () => {
    const schema = defineSchema({
      form: declareTable("form", {
        title: t.text,
        note: t.text.nullable(),
        name: t.text.nullable().transformWithNull({ decodeNull: () => undefined }),
        slug: t.text.transformWithNull({ decode: value => value || null, decodeNull: () => 0 }),
        size: t.integer.nullable().transformWithNull({ decodeNull: () => "" }),
      }),
    })

    schema.form.all().update({ note: schema.form.get("name") })
    schema.form.all().update({ note: schema.form.get("name").optional() })
    schema.form.all().update({ note: schema.form.max("name") })
    schema.form.all().update({ note: schema.form.get("slug") })
    schema.form.all().update({ name: schema.form.get("slug") })
    schema.form.all().update({ name: schema.form.get("title") })
    schema.form.all().update({ name: schema.form.get("note") })
    schema.form.all().update({ size: schema.form.get("size") })

    // @ts-expect-error A query of other stored values is rejected.
    schema.form.all().update({ note: schema.form.get("size") })
    // @ts-expect-error A query of other stored values is rejected.
    schema.form.all().update({ size: schema.form.get("name") })
    // @ts-expect-error A value that the column decodes `NULL` to is not its stored value.
    schema.form.all().update({ size: schema.form.get("title") })
    // @ts-expect-error The query has no one value.
    schema.form.all().update({ note: schema.form.pluck("name") })
  })

  test("take a query of a relation of the changed rows in a callback", () => {
    blog.post.find("post-id").update(columns => ({
      subtitle: columns.comments.get("id"),
      commentCount: columns.comments.count(),
      hasComments: columns.comments.exists(),
    }))
    blog.comment.where({ postId: "post-id" }).update(columns => ({
      postId: columns.post.get("id"),
    }))

    blog.post.find("post-id").update(columns => ({
      title: columns.comments.get("id"),
    }))
    // @ts-expect-error A query of other values is rejected.
    blog.post.find("post-id").update(columns => ({ title: columns.comments.exists() }))
    // @ts-expect-error A query of an array is not of one value.
    blog.post.find("post-id").update(columns => ({ subtitle: columns.comments.pluck("id") }))
    // @ts-expect-error A query of records is not of one value.
    blog.post.find("post-id").update(columns => ({ subtitle: columns.comments.select("id") }))
  })

  test("take the values of update as a variable of its argument", () => {
    const set: UpdateSet<typeof post, StateOf<typeof blog.post>["schema"]> = {
      title: "Hello",
    }

    blog.post.find("post-id").update(set)
  })

  test("fit the columns of every table chosen by a condition", () => {
    const page = declareTable("page", {
      title: t.text.nullable(),
      status: t.boolean,
    })
    const chosen = from(flag ? post : page)

    chosen.insert({ title: "Hello", status: sql`DEFAULT` })
    chosen.where({ title: "Hello" }).update({ title: "World" })
    // @ts-expect-error A value of the column of only one table.
    chosen.insert({ title: "Hello", status: "draft" })
    // @ts-expect-error `null` of the nullable column of only one table.
    chosen.where({ title: "Hello" }).update({ title: null })
    // @ts-expect-error A value of the column of only one table.
    chosen.where({ title: "Hello" }).update(() => ({ status: "draft" }))
  })

  test("reject a key that is not a column", () => {
    // @ts-expect-error Not a column.
    blog.post.insert({ title: "Hello", body: "World" })
    // @ts-expect-error Not a column.
    blog.post.find("post-id").update({ body: "World" })
    // @ts-expect-error Not a column.
    blog.post.find("post-id").update(columns => ({ body: columns.title }))
  })
})

describe("results", () => {
  test("are the number of the changed rows without a selection", () => {
    expectTypeOf(db.post.insert({ title: "Hello" })).resolves.toEqualTypeOf<number>()
    expectTypeOf(db.post.find("post-id").delete()).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      db.$execute(blog.post.where({ title: "Hello" }).update({ subtitle: null })),
    ).resolves.toEqualTypeOf<number>()
  })

  test("are the selected fields of the changed rows in their rows mode", () => {
    expectTypeOf(db.post.insertMany([{ title: "Hello" }]).select("id")).resolves.toEqualTypeOf<
      { id: string }[]
    >()
    expectTypeOf(
      db.post
        .insert({ title: "Hello" })
        .select("id")
        .select(columns => ({
          heading: columns.title,
        })),
    ).resolves.toEqualTypeOf<{ id: string; heading: string }>()
    expectTypeOf(
      db.post.find("post-id").optional().update({ title: "Hello" }).select("title"),
    ).resolves.toEqualTypeOf<{ title: string } | undefined>()
    expectTypeOf(
      db.post.find("post-id").nullable().delete().select("title"),
    ).resolves.toEqualTypeOf<{ title: string } | null>()
  })

  test("return dynamic column keys as optional fields", () => {
    const fields: ("id" | "title")[] = []
    const changed = db.post.find("post-id").delete()
    expectTypeOf(changed.select(...fields)).resolves.toEqualTypeOf<{
      id?: string
      title?: string
    }>()
    expectTypeOf(changed.select("id", ...fields)).resolves.toEqualTypeOf<{
      id: string
      title?: string
    }>()
  })

  test("are the columns of keys or * and the fields of a callback after them", () => {
    const changed = db.post.find("post-id").update({ title: "Hello" })
    const keys: ("id" | "title")[] = []

    expectTypeOf(
      changed.select("id", ...keys, columns => ({
        length: columns.title.length(),
      })),
    ).toEqualTypeOf(
      changed.select("id", ...keys).select(columns => ({
        length: columns.title.length(),
      })),
    )
    expectTypeOf(
      changed.select("id", "title", columns => ({
        title: columns.title.length(),
        comments: columns.comments.select("id"),
      })),
    ).toEqualTypeOf(
      changed.select("id", "title").select(columns => ({
        title: columns.title.length(),
        comments: columns.comments.select("id"),
      })),
    )
    expectTypeOf(
      changed.select("*", columns => ({
        title: columns.title.length(),
      })),
    ).toEqualTypeOf(
      changed.select("*").select(columns => ({
        title: columns.title.length(),
      })),
    )
  })

  test('take "*" at any place among column keys, and reject an unknown key beside it', () => {
    const changed = db.post.find("post-id").delete()
    const allOrId = flag ? "*" : "id"

    expectTypeOf(changed.select("*", "id")).toEqualTypeOf(changed.select("*"))
    expectTypeOf(changed.select("id", "*")).toEqualTypeOf(changed.select("*"))
    const chosen = changed.select(allOrId, "title")
    expectTypeOf<StateOf<typeof chosen>["result"]["title"]>().toEqualTypeOf<string>()
    expectTypeOf<StateOf<typeof chosen>["result"]["id"]>().toEqualTypeOf<string | undefined>()
    // @ts-expect-error The table has no such column.
    changed.select("*", "missing")
    // @ts-expect-error The last argument may be a key or a callback.
    changed.select("*", flag ? "title" : () => ({ one: sql(t.integer)`1` }))
  })

  test("include a previously selected field in an open key lookup", () => {
    const columns: Record<string, typeof t.text> = { title: t.text }
    const changed = from(declareTable("post", columns)).all().delete()
    const returning = (key: string) =>
      changed
        .select(() => ({
          title: sql(t.integer)`1`,
        }))
        .select(key)
    type Row = ResultOf<ReturnType<typeof returning>>
    expectTypeOf<Row[string]>().toEqualTypeOf<number | string | undefined>()
    expectTypeOf<Row>().toMatchTypeOf<{ title: number | string | undefined }>()
  })

  test("gain no field from a selection without keys", () => {
    expectTypeOf(db.post.find("post-id").delete().select()).resolves.toEqualTypeOf<EmptyRecord>()
    expectTypeOf(db.post.insert({ title: "Hello" }).select("id").select()).resolves.toEqualTypeOf<{
      id: string
    }>()
  })

  test("are the values of get and pluck", () => {
    expectTypeOf(db.post.insert({ title: "Hello" }).get("id")).resolves.toEqualTypeOf<string>()
    expectTypeOf(
      db.post
        .find("post-id")
        .nullable()
        .delete()
        .get(columns => columns.subtitle),
    ).resolves.toEqualTypeOf<string | null | undefined>()
    expectTypeOf(db.post.all().delete().pluck("publishedAt")).resolves.toEqualTypeOf<string[]>()
    expectTypeOf<ResultOf<ReturnType<typeof deleteTitles>>>().toEqualTypeOf<string>()
  })

  test("are the values of queries of one value in callbacks", () => {
    expectTypeOf(
      db.post
        .find("post-id")
        .update({ title: "Hello" })
        .get(columns => columns.comments.count()),
    ).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      db.post
        .all()
        .delete()
        .pluck(columns => columns.comments.get("id")),
    ).resolves.toEqualTypeOf<(string | null)[]>()
    expectTypeOf(
      db.comment
        .insert({ id: "comment-id", postId: "post-id" })
        .get(columns => columns.post.get("title")),
    ).resolves.toEqualTypeOf<string>()
  })

  test("nest the rows of relations, which a Db must have", () => {
    const deleted = blog.comment
      .where({ postId: "post-id" })
      .delete()
      .select(columns => ({
        post: columns.post.select("title"),
      }))
    const other = bindSchema(
      defineSchema({ post, comment }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )

    expectTypeOf(db.$execute(deleted)).resolves.toEqualTypeOf<{ post: { title: string } }[]>()
    // @ts-expect-error The schema of the Db lacks the relation.
    other.$execute(deleted)
  })

  test("add the relations of the queries of values to the state, which a Db must have", () => {
    const other = bindSchema(
      defineSchema({ post, comment }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )
    const updated = blog.post.find("post-id").update(columns => ({
      commentCount: columns.comments.count(),
      subtitle: "Hello",
    }))
    const byExpression = blog.post.find("post-id").update(columns => ({
      commentCount: columns.comments.count().expr(),
    }))
    const returned = blog.post
      .find("post-id")
      .delete()
      .get(columns => columns.comments.count())
    const plucked = blog.post
      .all()
      .delete()
      .pluck(columns => columns.comments.count())

    expectTypeOf(db.$execute(updated)).resolves.toEqualTypeOf<number>()
    expectTypeOf(db.$execute(returned)).resolves.toEqualTypeOf<number>()
    // @ts-expect-error The schema of the Db lacks the relation.
    other.$execute(updated)
    // @ts-expect-error The schema of the Db lacks the relation.
    other.$execute(returned)
    // @ts-expect-error The schema of the Db lacks the relation.
    other.$execute(plucked)
    // An expression does not carry the relations of its queries, so only the `Db` that runs it rejects them.
    expectTypeOf<StateOf<typeof byExpression>["uses"]>().toBeNever()

    type PostRefs = ColumnRefs<typeof post> & RelationRefs<StateOf<typeof blog.post>["schema"]>
    const withCount = (columns: PostRefs) => ({
      commentCount: columns.comments.count(),
    })
    const withSubtitle = (columns: PostRefs) => ({
      subtitle: columns.title,
    })
    const byBranch = blog.post.find("post-id").update(flag ? withCount : withSubtitle)
    db.$execute(byBranch)
    // @ts-expect-error The schema of the Db lacks the relation that one branch uses.
    other.$execute(byBranch)

    // The values of an annotated callback may hold a query of any relation, as may a `Selection`, so types reject them on a Db of known relations.
    const annotated = blog.post.find("post-id").update((columns): UpdateValues<typeof post> => ({
      commentCount: columns.comments.count(),
    }))
    // @ts-expect-error The annotation tells no relations.
    other.$execute(annotated)
    // The columns of the table are not nullable.
    const required = blog.comment.all().update((columns): UpdateValues<typeof comment> => ({
      postId: columns.post.get("id"),
    }))
    // @ts-expect-error The annotation tells no relations.
    other.$execute(required)

    // A JSON object contributes no relations and must not hide those of a query in the same update.
    const event = declareTable("event", {
      postId: t.uuid,
      payload: t.jsonb,
    })
    const events = defineSchema({ post, event }).$relations({
      event: {
        post: one(post, { from: "postId", to: "id", required: true }),
      },
    }).event
    // With the relation `posts` instead of `post`, since a Db without relations would also reject relations of `any`.
    const eventDb = bindSchema(
      defineSchema({ post, event }).$relations({
        event: {
          posts: many(post, { from: "postId", to: "id" }),
        },
      }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )
    const payload = { exists: false }
    const withoutRelation = events.all().update(() => ({ payload }))
    expectTypeOf<StateOf<typeof withoutRelation>["uses"]>().toBeNever()
    // @ts-expect-error A UUID column rejects a plain JSON object.
    events.all().update({ postId: payload })
    const withRelation = events.all().update(({ post }) => ({ payload, postId: post.get("id") }))
    // @ts-expect-error The schema of the Db lacks the relation `post`.
    eventDb.$execute(withRelation)
  })

  test("reject get of many rows and select after get or pluck", () => {
    // @ts-expect-error A mutation of many rows returns the values of pluck.
    db.post.all().delete().get("id")
    // @ts-expect-error `select` cannot follow `get`.
    db.post.insert({ title: "Hello" }).get("id").select("title")
  })
})

describe("conflicts", () => {
  const record = { postId: "post-id", userId: "user-id", votes: 1 }

  test("skip the rows that conflict, which insert returns as a missing row", () => {
    expectTypeOf(
      votes.vote.insert(record).onConflict("userId", "postId").doNothing(),
    ).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      votes.vote.insert(record).onConflict().doNothing().get("id"),
    ).resolves.toEqualTypeOf<string | undefined>()
    expectTypeOf(
      votes.vote.insert(record).onConflict("id").doNothing().select("id", "votes"),
    ).resolves.toEqualTypeOf<{ id: string; votes: number } | undefined>()
    expectTypeOf(
      votes.vote.insertMany([record]).onConflict("postId", "userId").doNothing().pluck("id"),
    ).resolves.toEqualTypeOf<string[]>()
    expectTypeOf(
      votes.$execute(defineSchema({ vote }).vote.insert(record).onConflict().doNothing()),
    ).resolves.toEqualTypeOf<number>()
  })

  test("return the inserted or the existing row of each record by doSelect", () => {
    const kept = votes.vote.insert(record).onConflict("userId", "postId").doSelect()

    expectTypeOf(kept).resolves.toEqualTypeOf<number>()
    expectTypeOf(kept.get("id")).resolves.toEqualTypeOf<string>()
    expectTypeOf(kept.select("id", "votes")).resolves.toEqualTypeOf<{
      id: string
      votes: number
    }>()
    expectTypeOf(
      votes.vote.insertMany([record]).onConflict("id").doSelect().pluck("id"),
    ).resolves.toEqualTypeOf<string[]>()
    // @ts-expect-error The values of the insert are the only ones.
    votes.vote.insert(record).onConflict("id").doSelect("votes")
  })

  test("update the existing records by merge and update, returning a row of each record", () => {
    expectTypeOf(
      votes.vote.insert(record).onConflict("postId", "userId").merge("votes").get("id"),
    ).resolves.toEqualTypeOf<string>()
    expectTypeOf(
      votes.vote.insertMany([record]).onConflict("id").merge().pluck("votes"),
    ).resolves.toEqualTypeOf<number[]>()
    expectTypeOf(
      votes.vote
        .insert(record)
        .onConflict("postId", "userId")
        .update((existing, excluded) => ({
          votes: sql(t.integer)`${existing.votes} + ${excluded.votes}`,
        })),
    ).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      votes.vote.insert(record).onConflict("id").update({ votes: 0 }).select("votes"),
    ).resolves.toEqualTypeOf<{ votes: number }>()
  })

  test("check the columns of merge and the values of update", () => {
    const byId = votes.vote.insert(record).onConflict("id")

    // @ts-expect-error A column of the key.
    votes.vote.insert(record).onConflict("postId", "userId").merge("userId")
    // @ts-expect-error Not a column.
    byId.merge("title")
    // @ts-expect-error A value of another type.
    byId.update({ votes: "many" })
    // @ts-expect-error An expression of another type.
    byId.update((_, excluded) => ({ votes: excluded.userId }))
  })

  test("reject doSelect, merge, and update of a conflict on any key", () => {
    // @ts-expect-error A conflict on any key.
    votes.vote.insert(record).onConflict().doSelect()
    // @ts-expect-error A conflict on any key.
    votes.vote.insert(record).onConflict().merge("votes")
    // @ts-expect-error A conflict on any key.
    votes.vote.insert(record).onConflict().update({ votes: 0 })
  })

  test("add the relations of the queries of update to the state, which a Db must have", () => {
    const other = bindSchema(
      defineSchema({ post, comment }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )
    const updated = blog.post
      .insert({ title: "Hello" })
      .onConflict("id")
      .update(existing => ({
        commentCount: existing.comments.count(),
      }))

    expectTypeOf(db.$execute(updated)).resolves.toEqualTypeOf<number>()
    // @ts-expect-error The schema of the Db lacks the relation.
    other.$execute(updated)

    type PostRefs = ColumnRefs<typeof post> & RelationRefs<StateOf<typeof blog.post>["schema"]>
    const withCount = (existing: PostRefs) => ({
      commentCount: existing.comments.count(),
    })
    const withSubtitle = (existing: PostRefs) => ({
      subtitle: existing.title,
    })
    const updatedByBranch = blog.post
      .insert({ title: "Hello" })
      .onConflict("id")
      .update(flag ? withCount : withSubtitle)
    db.$execute(updatedByBranch)
    // @ts-expect-error The schema of the Db lacks the relation that one branch uses.
    other.$execute(updatedByBranch)

    const annotated = blog.comment
      .insert({ id: "comment-id", postId: "post-id" })
      .onConflict("id")
      .update((existing): UpdateValues<typeof comment> => ({
        postId: existing.post.get("id"),
      }))
    // @ts-expect-error The annotation tells no relations.
    other.$execute(annotated)
  })

  test("take the columns of exactly one key", () => {
    // @ts-expect-error Not a key.
    votes.vote.insert(record).onConflict("userId")
    // @ts-expect-error More columns than a key.
    votes.vote.insert(record).onConflict("id", "votes")
    // @ts-expect-error Not a column.
    votes.vote.insert(record).onConflict("name")
  })

  test("apply only right after insert or insertMany, once", () => {
    // @ts-expect-error Not an insert.
    votes.vote.find("vote-id").update({ votes: 2 }).onConflict()
    // @ts-expect-error Not an insert.
    votes.vote.find("vote-id").delete().onConflict()
    // @ts-expect-error After a selection.
    votes.vote.insert(record).select("id").onConflict()
    // @ts-expect-error After an action.
    votes.vote.insert(record).onConflict().doNothing().onConflict()
    // @ts-expect-error After an action.
    votes.vote.insert(record).onConflict("id").merge().onConflict()
  })

  test("need an action before the mutation runs", async () => {
    // @ts-expect-error A conflict without an action is no query to await.
    await votes.vote.insert(record).onConflict()
  })
})

describe("upsert", () => {
  const key = { postId: "post-id", userId: "user-id" }

  test("inserts or updates the record of the key of find or findBy, returning its row", () => {
    expectTypeOf(votes.vote.findBy(key).upsert({ votes: 1 })).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      votes.vote
        .find("vote-id")
        .upsert({ ...key, votes: 1 })
        .get("id"),
    ).resolves.toEqualTypeOf<string>()
    expectTypeOf(
      votes.vote.findBy(key).upsert({ votes: 1, note: null }).select("id", "note"),
    ).resolves.toEqualTypeOf<{ id: string; note: string | null }>()
    expectTypeOf(
      votes.$execute(defineSchema({ vote }).vote.findBy(key).upsert({ votes: 1 })),
    ).resolves.toEqualTypeOf<number>()
  })

  test("takes the values of an insert without the columns of the key", () => {
    votes.vote.findBy(key).upsert({ votes: sql`1`, note: undefined })
    // @ts-expect-error A column of the key.
    votes.vote.findBy(key).upsert({ userId: "user-id", votes: 1 })
    // @ts-expect-error A column of the key.
    votes.vote.find("vote-id").upsert({ ...key, id: "vote-id", votes: 1 })
    // @ts-expect-error A column that an insert requires.
    votes.vote.find("vote-id").upsert({ votes: 1 })
    // @ts-expect-error A value of another type.
    votes.vote.findBy(key).upsert({ votes: "many" })
    // @ts-expect-error Not a column.
    votes.vote.findBy(key).upsert({ votes: 1, title: "Hello" })
  })

  test("takes no values where an insert requires none apart from the key", () => {
    const { settings } = defineSchema({
      settings: declareTable("settings", {
        userId: t.uuid.primaryKey(),
        theme: t.text.hasDefault(),
      }),
    })
    settings.find("user-id").upsert({})
    // @ts-expect-error A missing record has no value of a column that an insert requires.
    votes.vote.findBy(key).upsert({})
  })

  test("takes the values by the key of the query, which a query of another key does not stand for", () => {
    const item = declareTable(
      "item",
      {
        id: t.uuid.primaryKey(),
        tenantId: t.uuid,
        title: t.text,
      },
      { unique: [["tenantId", "id"]] },
    )
    const items = bindSchema(
      defineSchema({ item }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )
    let byId = items.item.find("item-id")
    let byTenant = items.item.findBy({ tenantId: "tenant-id", id: "item-id" })
    // @ts-expect-error A query of another key.
    byId = items.item.findBy({ tenantId: "tenant-id", id: "item-id" })
    // @ts-expect-error The query gives `id` but not `tenantId`.
    byTenant = items.item.find("item-id")
    const upsertById = (query: typeof byId) => query.upsert({ tenantId: "tenant-id", title: "A" })
    const upsertByTenant = (query: typeof byTenant) => query.upsert({ title: "A" })
    // @ts-expect-error A query of another key.
    void upsertById(items.item.findBy({ tenantId: "tenant-id", id: "item-id" }))
    // @ts-expect-error The query gives `id` but not `tenantId`.
    void upsertByTenant(items.item.find("item-id"))
    const upsertByState = (
      query: SelectQuery<QueryStateOf<typeof item> & FoundKey<"tenantId" | "id">, QueryBinding>,
    ) => query.upsert({ title: "A" })
    void upsertByState(items.item.findBy({ tenantId: "tenant-id", id: "item-id" }))
    // @ts-expect-error The query gives `id` but not `tenantId`.
    void upsertByState(items.item.find("item-id"))
  })

  test("applies right after find or findBy", () => {
    // @ts-expect-error Not a query of find.
    votes.vote.upsert({ ...key, votes: 1 })
    // @ts-expect-error Not a query of find.
    votes.vote.where(key).take().upsert({ votes: 1 })
    // @ts-expect-error After optional.
    votes.vote.findBy(key).optional().upsert({ votes: 1 })
    // @ts-expect-error After a selection.
    votes.vote.findBy(key).select("id").upsert({ votes: 1 })
    // @ts-expect-error After get.
    votes.vote.findBy(key).get("id").upsert({ votes: 1 })
    // @ts-expect-error After an update.
    votes.vote.findBy(key).update({ votes: 1 }).upsert({ votes: 1 })
    // @ts-expect-error After an upsert.
    votes.vote.findBy(key).upsert({ votes: 1 }).onConflict()
  })
})

describe("singleton tables", () => {
  const license = declareTable(
    "license",
    {
      id: t.uuid.primaryKey().hasDefault(),
      token: t.text,
      note: t.text.nullable(),
    },
    { singleton: true },
  )
  const licenses = bindSchema(
    defineSchema({ license }),
    createDatabase({ driver: createRecordingDriver().driver }),
  )

  test("upsert the row of the query of the table with the values of an insert, returning the row", () => {
    expectTypeOf(licenses.license.upsert({ token: "token" })).resolves.toEqualTypeOf<number>()
    expectTypeOf(
      licenses.license.upsert({ token: "token", note: null }).get("id"),
    ).resolves.toEqualTypeOf<string>()
    expectTypeOf(
      licenses.$execute(
        defineSchema({ license }).license.upsert({ token: "token" }).select("id", "note"),
      ),
    ).resolves.toEqualTypeOf<{ id: string; note: string | null }>()
    // @ts-expect-error A column that an insert requires.
    licenses.license.upsert({ note: "note" })
    // @ts-expect-error A column of another table.
    licenses.license.upsert({ token: "token", votes: 1 })
    // @ts-expect-error A value of another type.
    licenses.license.upsert({ token: 1 })
  })

  test("upsert only the query of the table without the methods that change its state, or of find", () => {
    expectTypeOf(
      licenses.license.find("license-id").upsert({ token: "token" }),
    ).resolves.toEqualTypeOf<number>()
    // @ts-expect-error After take.
    licenses.license.take().upsert({ token: "token" })
    // @ts-expect-error After required.
    licenses.license.required().upsert({ token: "token" })
    // @ts-expect-error After a selection.
    licenses.license.select("id").upsert({ token: "token" })
  })

  test("insert the row, but not several rows", () => {
    expectTypeOf(
      licenses.license.insert({ token: "token" }).get("id"),
    ).resolves.toEqualTypeOf<string>()
    // @ts-expect-error A singleton table holds one row.
    licenses.license.insertMany([{ token: "token" }])
  })

  test("update the row on a conflict without columns", () => {
    expectTypeOf(
      licenses.license.insert({ token: "token" }).onConflict().merge().get("id"),
    ).resolves.toEqualTypeOf<string>()
    expectTypeOf(
      licenses.license.insert({ token: "token" }).onConflict().update({ note: null }),
    ).resolves.toEqualTypeOf<number>()
  })

  test("update and delete the row without all, allowing a missing row unless required", () => {
    expectTypeOf(licenses.license.update({ token: "token" })).resolves.toEqualTypeOf<number>()
    expectTypeOf(licenses.license.update({ token: "token" }).get("id")).resolves.toEqualTypeOf<
      string | undefined
    >()
    expectTypeOf(licenses.license.delete().select("token")).resolves.toEqualTypeOf<
      { token: string } | undefined
    >()
    expectTypeOf(licenses.license.required().delete().get("id")).resolves.toEqualTypeOf<string>()
  })
})

describe("use", () => {
  const values = { title: "Hello" }
  const withTitle = defineHelper(blog.post, query => query.select("title"))
  type Titled = { title: string }

  test("selects what a helper selects, in the rows mode of the changed rows", () => {
    expectTypeOf(db.post.insert(values).use(withTitle)).resolves.toEqualTypeOf<Titled>()
    expectTypeOf(db.post.insertMany([values]).use(withTitle)).resolves.toEqualTypeOf<Titled[]>()
    expectTypeOf(
      db.post.find("post-id").update(values).use(withTitle),
    ).resolves.toEqualTypeOf<Titled>()
    expectTypeOf(db.post.find("post-id").optional().delete().use(withTitle)).resolves.toEqualTypeOf<
      Titled | undefined
    >()
    expectTypeOf(db.post.all().delete().use(withTitle)).resolves.toEqualTypeOf<Titled[]>()
  })

  test("adds what a helper selects to the fields selected before", () => {
    expectTypeOf(db.post.insert(values).select("id").use(withTitle)).resolves.toEqualTypeOf<{
      id: string
      title: string
    }>()
  })

  test("checks the arguments of a helper", () => {
    const withLabel = defineHelper(blog.post, (query, label: string) =>
      query.select(() => ({
        label: sql(t.text)`${label}`,
      })),
    )

    expectTypeOf(db.post.insert(values).use(withLabel, "a")).resolves.toEqualTypeOf<{
      label: string
    }>()
    // @ts-expect-error The helper takes a label.
    void db.post.insert(values).use(withLabel)
    // @ts-expect-error The label is a string.
    void db.post.insert(values).use(withLabel, 1)
  })

  test("keeps the number of the rows with a helper that selects nothing", () => {
    const same = defineHelper(blog.post, query => query)

    expectTypeOf(db.post.insert(values).use(same)).resolves.toEqualTypeOf<number>()
  })

  test("keeps the binding of the mutation", () => {
    expectTypeOf(blog.post.insert(values).use(withTitle).then).toBeUndefined()
  })

  test("applies a helper of a table, on a schema that adds relations to it", () => {
    const ofTable = defineHelper(post, query => query.select("title"))

    expectTypeOf(db.post.insert(values).use(ofTable)).resolves.toEqualTypeOf<Titled>()
  })

  test("selects the relations of a helper of a schema, which the mutation must have", () => {
    const plain = defineSchema({ post, comment })
    const withCommentIds = defineHelper(blog.post, query =>
      query.select(columns => ({
        commentIds: columns.comments.pluck("id"),
      })),
    )

    expectTypeOf(db.post.insert(values).use(withCommentIds)).resolves.toEqualTypeOf<{
      commentIds: string[]
    }>()
    // @ts-expect-error The schema has no relation `post.comments`.
    void plain.post.insert(values).use(withCommentIds)
  })

  test("applies a callback, which returns a mutation, with the result of either branch", () => {
    const returnTable = () => blog.post
    const returnFields = Boolean(values.title)
    const either = db.post
      .insert(values)
      .use(query => (returnFields ? query.select("id", "title") : query))

    expectTypeOf(db.post.insert(values).use(query => query.select("id"))).resolves.toEqualTypeOf<{
      id: string
    }>()
    expectTypeOf<Awaited<typeof either>>().toEqualTypeOf<number | { id: string; title: string }>()
    // @ts-expect-error The callback returns no mutation.
    void blog.post.insert(values).use(returnTable)
  })

  test("rejects a helper that filters, joins, or takes one row, which a mutation lacks", () => {
    const filtered = defineHelper(blog.post, query => query.where({ title: "Hello" }))
    const taken = defineHelper(blog.post, query => query.take())
    const found = defineHelper(blog.post, query => query.find("post-id"))
    const optional = defineHelper(blog.post, query => query.take().optional())
    const joined = defineHelper(blog.post, query =>
      query.join({ comment: blog.comment }, post => post.$joined.comment.postId.eq(post.id)),
    )

    // @ts-expect-error A mutation does not filter.
    void db.post.insert(values).use(filtered)
    // @ts-expect-error A mutation does not take one row.
    void db.post.insert(values).use(taken)
    // @ts-expect-error A mutation does not filter.
    void db.post.insert(values).use(found)
    // @ts-expect-error A mutation does not take one row.
    void db.post.insert(values).use(optional)
    // @ts-expect-error A mutation does not join.
    void db.post.insert(values).use(joined)
  })

  test("applies a helper that joins only in some branches, which fails at runtime where it joins", () => {
    const maybeJoined = defineHelper(blog.post, (query, joins: boolean) =>
      joins
        ? query.join({ comment: blog.comment }, post => post.$joined.comment.postId.eq(post.id))
        : query,
    )
    const joinedEither = defineHelper(blog.post, (query, joinsComment: boolean) =>
      joinsComment
        ? query.join({ comment: blog.comment }, post => post.$joined.comment.postId.eq(post.id))
        : query.join({ other: blog.post }, post => post.$joined.other.id.eq(post.id)),
    )

    void db.post.insert(values).use(maybeJoined, false)
    // @ts-expect-error Every branch joins.
    void db.post.insert(values).use(joinedEither, true)
  })

  test("rejects a helper that replaces records with values in any branch", () => {
    const titles = defineHelper(blog.post, query => query.pluck("title"))
    const title = defineHelper(blog.post, query => query.get("title"))
    const maybeTitles = defineHelper(blog.post, (query, values: boolean) =>
      values ? query.use(titles) : query,
    )
    // @ts-expect-error A helper of pluck requires a select query.
    void db.post.insertMany([values]).use(titles)
    // @ts-expect-error A helper of get requires a select query.
    void db.post.insert(values).use(title)
    // @ts-expect-error One branch returns values.
    void db.post.insert(values).select("id").use(maybeTitles, true)
  })

  test("rejects a choice between helpers of different results, which a callback can make", async () => {
    const same = defineHelper(blog.post, query => query)
    const maybeTitle = defineHelper(blog.post, query => (flag ? query.select("title") : query))

    // @ts-expect-error Only one of the helpers selects a field.
    void db.post.insert(values).use(flag ? withTitle : same)
    // @ts-expect-error A branch of one of the helpers selects a field.
    void db.post.insert(values).use(flag ? maybeTitle : same)
    expectTypeOf(
      await db.post.insert(values).use(query => (flag ? query.use(withTitle) : query)),
    ).toEqualTypeOf<number | { title: string }>()
  })

  test("rejects a helper of another table", () => {
    const ofComment = defineHelper(comment, query => query.select("postId"))

    // @ts-expect-error The helper is of another table.
    void db.post.insert(values).use(ofComment)
  })

  test("rejects a helper that selects fields after get", () => {
    const value = db.post.insert(values).get("id")

    // @ts-expect-error `select` cannot follow `get`.
    void value.use(withTitle)
  })
})

/** Deletes the posts of `title`, returning their titles. */
function deleteTitles(title: string) {
  return blog.post.where({ title }).delete().pluck("title")
}
