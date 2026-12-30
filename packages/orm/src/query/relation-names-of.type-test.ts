import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import { defineHelper } from "./helper"
import type { RelatedQueryOf, RelationNameOf } from "./relation-names-of"
import { relationNamesOf } from "./relation-names-of"
import type { AnySelectQuery, SelectQuery } from "./select"
import { from } from "./select"
import type { ListQueryState, QueryStateOf } from "./state"
import { unionAll } from "./union"

const author = declareTable("author", {
  id: t.integer.primaryKey(),
  name: t.text,
})
const post = declareTable("post", {
  id: t.integer.primaryKey(),
  authorId: t.integer,
  title: t.text,
})
const tag = declareTable("tag", {
  id: t.integer.primaryKey(),
  name: t.text,
})
const postTag = declareTable("post_tag", {
  postId: t.integer,
  tagId: t.integer,
})
const blog = defineSchema({ author, post, tag, postTag }).$relations({
  post: {
    author: one(author, { from: "authorId", to: "id", required: true }),
    tags: many(tag, {
      from: "id",
      through: { table: postTag, from: "postId", to: "tagId" },
      to: "id",
    }),
  },
  tag: {
    posts: many(post, {
      from: "id",
      through: { table: postTag, from: "tagId", to: "postId" },
      to: "id",
    }),
  },
})
const db = bindSchema(blog, createDatabase({ driver: createRecordingDriver().driver }))

describe("RelationNameOf", () => {
  test("gives the relations of the table in the schema, for a query of a Db and of a schema", () => {
    expectTypeOf<RelationNameOf<typeof db.post>>().toEqualTypeOf<"author" | "tags">()
    expectTypeOf<RelationNameOf<typeof blog.post>>().toEqualTypeOf<"author" | "tags">()
    expectTypeOf<RelationNameOf<typeof db.tag>>().toEqualTypeOf<"posts">()
  })

  test("includes the relations that a schema adds to those of its parts", () => {
    const comment = declareTable("comment", {
      id: t.integer.primaryKey(),
      postId: t.integer,
    })
    const extended = defineSchema(blog, { comment }).$relations({
      post: {
        comments: many(comment, { from: "id", to: "postId" }),
      },
    })

    expectTypeOf<RelationNameOf<typeof extended.post>>().toEqualTypeOf<
      "author" | "tags" | "comments"
    >()
  })

  test("gives the same names after the methods of the query", () => {
    const query = db.post.where({ id: 1 }).orderBy("title").limit(2)
    const selected = query.select("title", post => ({
      tags: post.tags.pluck("name"),
    }))
    const mapped = query.select("title").map(row => row.title)
    const found = db.post.find(1)
    const title = found.get("title")

    expectTypeOf<RelationNameOf<typeof selected>>().toEqualTypeOf<"author" | "tags">()
    expectTypeOf<RelationNameOf<typeof mapped>>().toEqualTypeOf<"author" | "tags">()
    expectTypeOf<RelationNameOf<typeof found>>().toEqualTypeOf<"author" | "tags">()
    expectTypeOf<RelationNameOf<typeof title>>().toEqualTypeOf<"author" | "tags">()
  })

  test("gives the relations of the table of a helper in its callback", () => {
    defineHelper(db.post, query => {
      expectTypeOf<RelationNameOf<typeof query>>().toEqualTypeOf<"author" | "tags">()
      return query
    })
  })

  test("leaves out $joined and $through", () => {
    const joined = db.post.join({ writer: db.author }, post =>
      post.$joined.writer.id.eq(post.authorId),
    )
    expectTypeOf<RelationNameOf<typeof joined>>().toEqualTypeOf<"author" | "tags">()

    db.post.select(post => {
      expectTypeOf<RelationNameOf<typeof post.tags>>().toEqualTypeOf<"posts">()
      return {
        tags: post.tags.select("name"),
      }
    })
  })

  test("is never for a table without relations and for a query of from and unionAll", () => {
    const titles = db.post.select("id", "title")
    const ofTable = from(post)
    const ofQuery = from(titles)
    const ofUnion = unionAll(titles, titles)

    expectTypeOf<RelationNameOf<typeof db.author>>().toEqualTypeOf<never>()
    expectTypeOf<RelationNameOf<typeof ofTable>>().toEqualTypeOf<never>()
    expectTypeOf<RelationNameOf<typeof ofQuery>>().toEqualTypeOf<never>()
    expectTypeOf<RelationNameOf<typeof ofUnion>>().toEqualTypeOf<never>()
  })

  test("gives the relations of each query of a union", () => {
    expectTypeOf<RelationNameOf<typeof db.post | typeof db.tag>>().toEqualTypeOf<
      "author" | "tags" | "posts"
    >()
  })

  test("is string for a query whose type does not specify its relations", () => {
    expectTypeOf<RelationNameOf<AnySelectQuery>>().toEqualTypeOf<string>()
    expectTypeOf<
      RelationNameOf<SelectQuery<ListQueryState, QueryBinding>>
    >().toEqualTypeOf<string>()
    expectTypeOf<
      RelationNameOf<SelectQuery<QueryStateOf<typeof post>, QueryBinding>>
    >().toEqualTypeOf<string>()
  })

  test("checks the names that a caller gives to a generic function", () => {
    function defineFields<Q extends AnySelectQuery>(
      _query: Q,
      fields: Readonly<Record<string, RelationNameOf<Q>>>,
    ): string[] {
      return Object.values(fields)
    }

    defineFields(db.post, { writer: "author" })
    // @ts-expect-error The table has no such relation.
    defineFields(db.post, { writer: "autor" })
    // @ts-expect-error The table has no relations.
    defineFields(db.author, { writer: "author" })
  })
})

describe("RelatedQueryOf", () => {
  test("gives the query that the callback of select receives, for a query of a Db and of a schema", () => {
    db.post.select(post => {
      expectTypeOf<RelatedQueryOf<typeof db.post, "author">>().toEqualTypeOf<typeof post.author>()
      expectTypeOf<RelatedQueryOf<typeof blog.post, "author">>().toEqualTypeOf<typeof post.author>()
      expectTypeOf<RelatedQueryOf<typeof db.post, "tags">>().toEqualTypeOf<typeof post.tags>()
      return {
        tags: post.tags.select("name"),
      }
    })
  })

  test("gives the same query after the methods of the query", () => {
    const joined = db.post
      .where({ id: 1 })
      .join({ writer: db.author }, post => post.$joined.writer.id.eq(post.authorId))
      .select("title")

    expectTypeOf<RelatedQueryOf<typeof joined, "tags">>().toEqualTypeOf<
      RelatedQueryOf<typeof db.post, "tags">
    >()
  })

  test("types the callback of a generic function by the name of the relation", () => {
    function selectRelated<
      Q extends AnySelectQuery,
      Name extends RelationNameOf<Q>,
      R extends AnySelectQuery,
    >(_query: Q, _name: Name, change: (related: RelatedQueryOf<Q, Name>) => R) {
      return change
    }

    selectRelated(db.post, "author", author => author.where({ name: "Alice" }).select("name"))
    selectRelated(db.post, "tags", tags => tags.where(tag => tag.$through.postId.gt(1)))
    // @ts-expect-error The related table has no such column.
    selectRelated(db.post, "author", author => author.select("title"))
    // @ts-expect-error The table has no such relation.
    selectRelated(db.post, "autor", related => related)
  })

  test("is a select query in a generic function", () => {
    function toAnyQuery<Q extends AnySelectQuery, Name extends RelationNameOf<Q>>(
      related: RelatedQueryOf<Q, Name>,
    ): AnySelectQuery {
      return related
    }

    expectTypeOf(toAnyQuery).returns.toEqualTypeOf<AnySelectQuery>()
  })

  test("distributes over unions of queries and of relation names", () => {
    type PostOrTag = typeof db.post | typeof db.tag

    expectTypeOf<RelatedQueryOf<PostOrTag, "author">>().toEqualTypeOf<
      RelatedQueryOf<typeof db.post, "author">
    >()
    expectTypeOf<RelatedQueryOf<PostOrTag, "posts">>().toEqualTypeOf<
      RelatedQueryOf<typeof db.tag, "posts">
    >()
    expectTypeOf<RelatedQueryOf<PostOrTag, "author" | "posts">>().toEqualTypeOf<
      RelatedQueryOf<typeof db.post, "author"> | RelatedQueryOf<typeof db.tag, "posts">
    >()
  })

  test("is AnySelectQuery for a query whose type does not specify its relations", () => {
    expectTypeOf<RelatedQueryOf<AnySelectQuery, string>>().toEqualTypeOf<AnySelectQuery>()
    expectTypeOf<RelatedQueryOf<AnySelectQuery, "author">>().toEqualTypeOf<AnySelectQuery>()
    expectTypeOf<
      RelatedQueryOf<SelectQuery<ListQueryState, QueryBinding>, string>
    >().toEqualTypeOf<AnySelectQuery>()
  })

  test("rejects a name that is not a relation of the table", () => {
    // @ts-expect-error The name is a column.
    expectTypeOf<RelatedQueryOf<typeof db.post, "title">>().toEqualTypeOf<never>()
    // @ts-expect-error The table has no relations.
    expectTypeOf<RelatedQueryOf<typeof db.author, "posts">>().toEqualTypeOf<never>()
  })
})

describe("relationNamesOf", () => {
  test("returns strings, since a query may have relations that are missing from its type", () => {
    expectTypeOf(relationNamesOf(db.post)).toEqualTypeOf<string[]>()
  })

  test("rejects a table and a mutation", () => {
    // @ts-expect-error A declaration of a table has no relations.
    relationNamesOf(post)
    // @ts-expect-error A mutation is not a select query.
    relationNamesOf(db.post.find(1).delete())
  })
})
