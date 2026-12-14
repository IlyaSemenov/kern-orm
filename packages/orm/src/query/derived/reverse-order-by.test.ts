import { expect, it } from "bun:test"

import { sql } from "../../expression/sql"
import { many } from "../../schema/relation"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { desc } from "../order"
import { from } from "../select"

import { reverseOrderBy } from "./reverse-order-by"

const post = declareTable("post", {
  id: t.uuid.primaryKey(),
  title: t.text,
  createdAt: t.timestamptz.columnName("created_at"),
})
const comment = declareTable("comment", {
  id: t.uuid,
  postId: t.uuid,
})
const schema = defineSchema({ post, comment }).$relations({
  post: {
    comments: many(comment, { from: "id", to: "postId" }),
  },
})

it("reverses all directions and explicit placements of NULL without moving the sort keys", () => {
  const posts = from(post)
  const query = posts.orderBy(
    { title: "asc", createdAt: "desc nulls last", id: "asc nulls first" },
    { title: "desc", createdAt: "asc nulls last", id: "desc nulls first" },
  )
  const expected = posts.orderBy(
    { title: "desc", createdAt: "asc nulls first", id: "desc nulls last" },
    { title: "asc", createdAt: "desc nulls first", id: "asc nulls last" },
  )

  expect(reverseOrderBy(query).node.orderBy).toEqual(expected.node.orderBy)
})

it("reuses each expression, including a selected field, a scalar subquery and a relation aggregate", () => {
  const query = schema.post
    .select(row => ({
      length: sql(t.integer)`length(${row.title})`,
    }))
    .orderBy((row, selected) => [
      selected.length,
      sql`lower(${row.title})`,
      row.comments.orderBy("id").take().get("id"),
      desc(row.comments.count()),
    ])
  const reversed = reverseOrderBy(query).node.orderBy

  for (const [index, key] of query.node.orderBy.entries()) {
    expect(reversed[index]!.expression).toBe(key.expression)
  }
})

it("reverses only the existing sort keys and leaves the original query unchanged", () => {
  const query = from(post)
    .where({ title: "First" })
    .select("id")
    .orderBy({ createdAt: "asc nulls last" })
    .orderBy(row => desc(sql`lower(${row.title})`))
    .limit(10)
    .offset(5)
    .forUpdate()
  const original = query.toSQL()
  const reversed = reverseOrderBy(query)

  expect(reversed.orderBy("id").toSQL()).toEqual({
    text: 'SELECT "post"."id" AS "id" FROM "post" AS "post" WHERE "post"."title" = $1 ORDER BY "post"."created_at" DESC NULLS FIRST, lower("post"."title"), 1 LIMIT $2 OFFSET $3 FOR UPDATE',
    parameters: ["First", "10", "5"],
  })
  expect(query.toSQL()).toEqual(original)
  expect(reversed.use(reverseOrderBy).toSQL()).toEqual(original)
})

it("returns an unordered query unchanged", () => {
  const query = from(post).find("00000000-0000-4000-8000-000000000001")
  expect(reverseOrderBy(query)).toBe(query)
})
