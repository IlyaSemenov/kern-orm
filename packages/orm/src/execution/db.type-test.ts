import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { Database } from "kern-db"
import { createDatabase } from "kern-db"

import type { QueryBinding } from "../query/binding"
import type { ResultOf, SelectQuery } from "../query/select"
import { from } from "../query/select"
import type { InitialQueryState, queryState, StateOf } from "../query/state"
import { many, one } from "../schema/relation"
import type { Schema } from "../schema/schema"
import { defineSchema, schemaRelations } from "../schema/schema"
import type { AnySequence } from "../schema/sequence"
import { declareSequence } from "../schema/sequence"
import type { AnyDeclaredSource } from "../table/table"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { AnyDb, Db, DbOf } from "./db"
import { bindSchema } from "./db"

const post = declareTable("post", {
  id: t.uuid.primaryKey(),
  title: t.text,
})
const other = declareTable("other", {
  id: t.uuid,
})
const schema = defineSchema({ post })
const database = createDatabase({ driver: createRecordingDriver().driver })
const db = bindSchema(schema, database)

describe("bindSchema", () => {
  test("takes the tables, the sequences, and the relations of a schema in this order", () => {
    const postSeq = declareSequence("post_seq")
    const related = defineSchema({ post, other, postSeq }).$relations({
      post: {
        others: many(other, { from: "id", to: "id" }),
      },
    })
    type T = (typeof related)["$tables"]
    type S = (typeof related)["$sequences"]
    type R = (typeof related)[typeof schemaRelations]
    const schemaOfParts: Schema<T, S, R> = related

    expectTypeOf(bindSchema<T, S, R>(schemaOfParts, database)).toEqualTypeOf<Db<T, S, R>>()
  })

  test("takes a function that returns the database, giving the same type of Db as the database itself", () => {
    expectTypeOf(bindSchema(schema, () => database)).toEqualTypeOf(db)
  })

  test("rejects a function that returns a promise of a database or takes arguments", () => {
    // @ts-expect-error The function must return the database itself.
    bindSchema(schema, async () => database)
    // @ts-expect-error The Db calls the function without arguments.
    bindSchema(schema, (tenant: string) => (tenant === "" ? database : database))
  })
})

describe("AnyDb", () => {
  test("accepts a Db with relations and exposes its table and sequence descriptors", () => {
    const postSeq = declareSequence("post_seq")
    const related = defineSchema({ post, other, postSeq }).$relations({
      post: {
        others: many(other, { from: "id", to: "id" }),
      },
    })
    const anyDb: AnyDb = bindSchema(related, database)

    for (const key of Object.keys(anyDb)) {
      expectTypeOf(anyDb.$schema.$tables[key]).toEqualTypeOf<AnyDeclaredSource | undefined>()
      expectTypeOf(anyDb.$schema.$sequences[key]).toEqualTypeOf<AnySequence | undefined>()
      if (!key.startsWith("$") && Object.hasOwn(anyDb, key)) {
        // @ts-expect-error An own key can name a table query or a sequence reference.
        void anyDb[key]
        // @ts-expect-error The unbound schema has the same entry kinds.
        void anyDb.$schema[key]
      }
    }
  })
})

describe("$database", () => {
  test("is the database that the schema is bound to, without anything of the ORM", () => {
    expectTypeOf(db.$database).toEqualTypeOf<Database>()
  })
})

describe("$execute and $compile", () => {
  test("accept a union of queries and give the union of their results", () => {
    const pick = (optional: boolean) =>
      optional ? schema.post.get("title").optional() : schema.post.get("title")

    expectTypeOf(db.$execute(pick(true))).toEqualTypeOf<Promise<string | undefined>>()
    db.$compile(pick(true))
  })

  test("accept a query with either binding", () => {
    const posts: SelectQuery<InitialQueryState<typeof post>, QueryBinding> = db.post

    expectTypeOf(db.$execute(posts.select("id"))).toEqualTypeOf<Promise<{ id: string }[]>>()
    db.$compile(posts)
  })

  test("reject a query over a table outside the schema", () => {
    // @ts-expect-error The schema has no table `other`.
    void db.$execute(from(other))
    // @ts-expect-error The schema has no table `other`.
    db.$compile(from(other))
  })

  test("reject a query of SQL text, which executes when awaited", () => {
    const query = db.$query`SELECT 1`.get(t.integer)

    // @ts-expect-error A query of SQL text executes when awaited.
    void db.$execute(query)
    // @ts-expect-error A query of SQL text compiles with its toSQL.
    db.$compile(query)
  })

  test("reject an object that is not a query, such as a copy of a query", () => {
    const imitation: Pick<typeof schema.post, typeof queryState> = schema.post
    const { node, ...withoutNode } = schema.post
    const { db: postDb, ...withoutDb } = db.post
    void [node, postDb]

    // @ts-expect-error Only a query executes.
    void db.$execute(imitation)
    // @ts-expect-error Only a query compiles.
    db.$compile(imitation)
    // @ts-expect-error A copy of a query is not a query.
    void db.$execute(withoutNode)
    // @ts-expect-error A copy of a query is not a query.
    db.$compile(withoutDb)
    // @ts-expect-error A copy of a query is not a query.
    void db.$execute({ ...schema.post })
  })
})

describe("$query", () => {
  test("decodes the fields of its rows by the types of kern-orm", async () => {
    expectTypeOf(await db.$query`DELETE FROM ${db.post}`).toEqualTypeOf<number>()
    expectTypeOf(
      await db.$query`SELECT * FROM ${db.post}`.select({
        id: t.uuid,
        title: t.text.nullable(),
      }),
    ).toEqualTypeOf<{ id: string; title: string | null }[]>()
  })

  test("gives ResultOf the row of a statement, also in a union with a query of a table", () => {
    const ids = db.$query`SELECT id FROM ${db.post}`.select({ id: t.uuid })
    const titles = db.post.pluck("title")

    expectTypeOf<ResultOf<typeof ids>>().toEqualTypeOf<{ id: string }>()
    expectTypeOf<ResultOf<typeof ids | typeof titles>>().toEqualTypeOf<{ id: string } | string>()
  })
})

describe("$queryOn", () => {
  test("takes an executor of statements and gives the template of $query", async () => {
    const { driver } = createRecordingDriver()

    expectTypeOf(
      await db.$queryOn(driver)`SELECT * FROM ${db.post}`.select({
        id: t.uuid,
      }),
    ).toEqualTypeOf<{ id: string }[]>()
    // @ts-expect-error A template takes an executor before its statement.
    void db.$queryOn`SELECT 1`
  })
})

describe("$transaction, $ensureTransaction, and $session", () => {
  test("take a callback that returns a bound query and give the result of the query", () => {
    expectTypeOf(db.$transaction(() => db.post.select("id"))).toEqualTypeOf<
      Promise<{ id: string }[]>
    >()
    expectTypeOf(db.$ensureTransaction(() => db.post.find("x").get("title"))).toEqualTypeOf<
      Promise<string>
    >()
    expectTypeOf(db.$session(() => db.$query`SELECT 1`)).toEqualTypeOf<Promise<number>>()
  })

  test("take an async callback and give its result", () => {
    expectTypeOf(db.$transaction(async () => await db.post.select("id"))).toEqualTypeOf<
      Promise<{ id: string }[]>
    >()
  })

  test("reject a callback that returns an unbound query or a conflict target, which execute nothing, or a value", () => {
    const pick = (bound: boolean) => (bound ? db.post.select("id") : schema.post.select("id"))

    // @ts-expect-error An unbound query is not thenable.
    void db.$transaction(() => schema.post.select("id"))
    // @ts-expect-error A union with an unbound query is not thenable.
    void db.$ensureTransaction(() => pick(true))
    // @ts-expect-error A conflict target executes nothing before its action.
    void db.$session(() => db.post.insert({ id: "x", title: "x" }).onConflict("id"))
    // @ts-expect-error The result of the callback must fit PromiseLike.
    void db.$transaction(() => 1)
  })
})

describe("$afterCommit", () => {
  test("takes a callback that returns nothing, a promise, or a bound query", () => {
    db.$afterCommit(() => {})
    db.$afterCommit(async () => {
      await db.post.select("id")
    })
    db.$afterCommit(() => db.post.find("x").delete())
  })

  test("rejects a callback that returns an unbound query or a conflict target, which execute nothing", () => {
    // @ts-expect-error An unbound query is not thenable.
    db.$afterCommit(() => schema.post.select("id"))
    // @ts-expect-error A conflict target executes nothing before its action.
    db.$afterCommit(() => db.post.insert({ id: "x", title: "x" }).onConflict("id"))
  })
})

describe("relations", () => {
  const comment = declareTable("comment", {
    id: t.uuid,
    postId: t.uuid,
  })
  const blog = defineSchema({ post, comment }).$relations({
    post: {
      comments: many(comment, { from: "id", to: "postId" }),
    },
  })
  type BlogDb = DbOf<typeof blog>

  test("give the queries of a table the relations of the schema", () => {
    const blogDb = bindSchema(blog, database)

    expectTypeOf<StateOf<typeof blogDb.post>>().toEqualTypeOf<StateOf<typeof blog.post>>()
  })

  test("execute a query of the relations of the schema, of a schema it includes, or of none", () => {
    const moderated = defineSchema(blog).$relations({
      comment: {
        post: one(post, { from: "postId", to: "id" }),
      },
    })
    const withComments = blog.post.select(post => ({
      comments: post.comments.select("id"),
    }))

    expectTypeOf(bindSchema(moderated, database).$execute(withComments)).toEqualTypeOf<
      Promise<{ comments: { id: string }[] }[]>
    >()
    bindSchema(blog, database).$compile(withComments)
    bindSchema(defineSchema({ post, comment }), database).$execute(blog.post.select("id"))
  })

  test("reject a query of a relation that the schema lacks, also in a nested query", () => {
    const plainDb = bindSchema(defineSchema({ post, comment }), database)
    const nested = blog.post.select(post => ({
      comments: post.comments.select(() => ({
        posts: blog.post.select(post => ({
          comments: post.comments,
        })),
      })),
    }))

    void plainDb.$execute(
      // @ts-expect-error The schema has no relation `post.comments`.
      blog.post.select(post => ({
        comments: post.comments,
      })),
    )
    // @ts-expect-error The schema has no relation `post.comments`.
    plainDb.$compile(nested)
  })

  test("let a Db of a schema that includes another one serve as a Db of that schema", () => {
    const moderated = defineSchema(blog).$relations({
      comment: {
        post: one(post, { from: "postId", to: "id" }),
      },
    })

    const blogDb: BlogDb = bindSchema(moderated, database)
    // @ts-expect-error The schema lacks the relations of the blog.
    const plainDb: BlogDb = bindSchema(defineSchema({ post, comment }), database)
    void [blogDb, plainDb]
  })
})
