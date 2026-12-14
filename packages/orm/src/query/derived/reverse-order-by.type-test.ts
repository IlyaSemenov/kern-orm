import { expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../../execution/db"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { defineHelper } from "../helper"
import { from } from "../select"

import { reverseOrderBy } from "./reverse-order-by"

declare const flag: boolean

const post = declareTable("post", {
  id: t.uuid,
  title: t.text,
})

const db = bindSchema(
  defineSchema({ post }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

test("keeps the exact type of bound and unbound queries of records, values and mapped rows", () => {
  const records = from(post).select("id").orderBy("id").take().optional()
  const values = db.post.orderBy("title").pluck("title")
  const mapped = db.post
    .orderBy("id")
    .select("title")
    .map(row => row.title)

  expectTypeOf(reverseOrderBy(records)).toEqualTypeOf(records)
  expectTypeOf(values.use(reverseOrderBy)).toEqualTypeOf(values)
  expectTypeOf(reverseOrderBy(mapped)).toEqualTypeOf(mapped)
})

test("keeps unions and allows conditional reversal with use and a helper", () => {
  const posts = db.post.orderBy("id")
  const query = flag ? posts.select("id").take() : posts.select("title")
  expectTypeOf(reverseOrderBy(query)).toEqualTypeOf(query)
  expectTypeOf(query.use(reverseOrderBy)).toEqualTypeOf(query)
  expectTypeOf(posts.use(q => (flag ? reverseOrderBy(q) : q))).toEqualTypeOf(posts)

  const reverse = defineHelper(post, reverseOrderBy)
  const titles = posts.pluck("title").use(reverse)
  expectTypeOf<Awaited<typeof titles>>().toEqualTypeOf<string[]>()
})
