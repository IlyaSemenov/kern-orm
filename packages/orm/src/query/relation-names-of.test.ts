import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { relationNamesOf } from "./relation-names-of"
import type { AnySelectQuery } from "./select"
import { from } from "./select"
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

describe("relationNamesOf", () => {
  const { driver, statements } = createRecordingDriver()
  const db = bindSchema(blog, createDatabase({ driver }))

  it("lists the relations of the table in the schema, for a query of a Db and of a schema", () => {
    expect(relationNamesOf(db.post)).toEqual(["author", "tags"])
    expect(relationNamesOf(blog.post)).toEqual(["author", "tags"])
    expect(statements).toEqual([])
  })

  it("lists the same relations after the methods of the query", () => {
    const query = db.post.where({ id: 1 }).orderBy("title").limit(2)

    const selected = query.select("title", post => ({
      tags: post.tags.pluck("name"),
    }))

    expect(relationNamesOf(selected)).toEqual(["author", "tags"])
    expect(relationNamesOf(query.pluck("title"))).toEqual(["author", "tags"])
    expect(relationNamesOf(query.select("title").map(row => row.title))).toEqual(["author", "tags"])
    expect(relationNamesOf(db.post.find(1))).toEqual(["author", "tags"])
  })

  it("includes the relations that a schema adds to those of its parts", () => {
    const comment = declareTable("comment", {
      id: t.integer.primaryKey(),
      postId: t.integer,
    })
    const extended = defineSchema(blog, { comment }).$relations({
      post: {
        comments: many(comment, { from: "id", to: "postId" }),
      },
    })

    // The type of the query has only the relations of the part.
    const post: typeof blog.post = extended.post
    expect(relationNamesOf(post).toSorted()).toEqual(["author", "comments", "tags"])
    expect(relationNamesOf(blog.post)).toEqual(["author", "tags"])
  })

  it("leaves out $joined and $through", () => {
    const joined = db.post.join({ writer: db.author }, post =>
      post.$joined.writer.id.eq(post.authorId),
    )
    let related: AnySelectQuery | undefined
    db.post.select(post => {
      related = post.tags
      return {
        tags: post.tags.select("name"),
      }
    })

    expect(relationNamesOf(joined)).toEqual(["author", "tags"])
    expect(relationNamesOf(related!)).toEqual(["posts"])
  })

  it("returns an empty array for a table without relations and for a query of from and unionAll", () => {
    const titles = db.post.select("id", "title")

    expect(relationNamesOf(db.author)).toEqual([])
    expect(relationNamesOf(from(post))).toEqual([])
    expect(relationNamesOf(from(titles))).toEqual([])
    expect(relationNamesOf(unionAll(titles, titles))).toEqual([])
  })

  it("returns a new array on every call", () => {
    relationNamesOf(db.post).pop()

    expect(relationNamesOf(db.post)).toEqual(["author", "tags"])
  })

  it("rejects a value that is not a select query", () => {
    const notAQuery = new TypeError(
      "relationNamesOf requires a select query from the same copy of kern-orm",
    )

    expect(getThrownError(() => relationNamesOf(post as never))).toEqual(notAQuery)
    expect(getThrownError(() => relationNamesOf(db.post.find(1).delete() as never))).toEqual(
      notAQuery,
    )
  })
})
