import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, max } from "../expression/aggregates"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import { fixed } from "./fixed"
import { defineHelper } from "./helper"
import type { AnySelectQuery, BindingOf } from "./select"
import { from } from "./select"
import type { StateOf } from "./state"
import type { NotOneBinding, NotRecordsInUnion, NotUnionFields, UnionCheck } from "./union"
import { unionAll } from "./union"

interface Price {
  readonly cents: number
}

const priceType = t.integer.transform({
  decode: (cents): Price => ({ cents }),
  encode: (price: Price) => price.cents,
})
const noteType = t.text.nullable().transformWithNull({ decodeNull: () => 0 })

const user = declareTable("user", {
  id: t.uuid.primaryKey(),
  name: t.text,
})
const message = declareTable("message", {
  id: t.uuid.primaryKey(),
  authorId: t.uuid,
  sentAt: t.timestamptz,
  content: t.text,
  position: t.integer,
  price: priceType,
  note: noteType,
  published: t.boolean,
})
const event = declareTable("event", {
  id: t.uuid.primaryKey(),
  authorId: t.uuid.nullable(),
  sentAt: t.timestamptz,
  type: t.enum("event_type", ["created", "closed"]),
  content: t.text.nullable(),
  position: t.text,
  price: priceType.nullable(),
  note: noteType,
  published: t.boolean.nullable(),
})
const other = declareTable("other", {
  id: t.uuid.primaryKey(),
})

const schema = defineSchema({ user, message, event }).$relations({
  message: {
    author: one(user, { from: "authorId", to: "id", required: true }),
  },
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))
const otherDb = bindSchema(
  defineSchema({ other }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

declare const flag: boolean

const feed = unionAll(db.message.select("id", "sentAt"), db.event.select("id", "sentAt"))

describe("a union of queries", () => {
  test("gives records of the selected fields, whatever their order in each query", async () => {
    expectTypeOf(await feed).toEqualTypeOf<{ id: string; sentAt: string }[]>()
    expectTypeOf(
      await unionAll(db.message.select("id", "sentAt"), db.event.select("sentAt", "id")),
    ).toEqualTypeOf<{ id: string; sentAt: string }[]>()
    expectTypeOf(await feed.take()).toEqualTypeOf<{ id: string; sentAt: string }>()
    expectTypeOf(await feed.pluck("id")).toEqualTypeOf<string[]>()
    expectTypeOf(await feed.count()).toEqualTypeOf<number>()
    expectTypeOf(await feed.map(row => row.id)).toEqualTypeOf<string[]>()
  })

  test("takes the fields as columns in its clauses", () => {
    feed
      .where({ id: "a" })
      .where(row => row.sentAt.gt("2026-01-01"))
      .orderBy({ sentAt: "desc" }, "id")
      .after({ sentAt: "2026-01-01", id: "a" })
      .offset(1)
      .limit(50)
    // @ts-expect-error A column that the queries do not select.
    feed.where({ authorId: "a" })
    // @ts-expect-error A column that the queries do not select.
    feed.orderBy("authorId")
    // @ts-expect-error A value of another type.
    feed.orderBy("id").after({ id: 1 })
  })

  test("adds, replaces, and drops fields after unionAll", async () => {
    expectTypeOf(
      await unionAll(db.message.select("id", "authorId"), db.event.select("id", "authorId"))
        .groupBy("authorId")
        .select(row => ({
          author: db.user.where(user => user.id.eq(row.authorId)).select("name"),
          id: count(),
        })),
    ).toEqualTypeOf<{ id: number; authorId: string | null; author: { name: string }[] }[]>()
    expectTypeOf(await feed.clearSelect().select("id")).toEqualTypeOf<{ id: string }[]>()
  })

  test("makes a field nullable when it is nullable in one query", async () => {
    for (const query of [
      unionAll(
        db.message.select("authorId", "content", "price", "note", "published"),
        db.event.select("authorId", "content", "price", "note", "published"),
      ),
      unionAll(
        db.event.select("authorId", "content", "price", "note", "published"),
        db.message.select("authorId", "content", "price", "note", "published"),
      ),
    ]) {
      expectTypeOf(await query).toEqualTypeOf<
        {
          authorId: string | null
          content: string | null
          price: Price | null
          note: string | number
          published: boolean | null
        }[]
      >()
      query.where({ authorId: null, content: null, price: null, published: null })
      query.where({ price: { cents: 1 } })
      query.where(row => row.content.like("a%"))
    }
    // @ts-expect-error The field is never NULL.
    feed.where({ id: null })
    const joined = db.user
      .leftJoin({ message: db.message }, user => user.$joined.message.authorId.eq(user.id))
      .select(user => ({
        id: user.$joined.message.id,
      }))
    expectTypeOf(await unionAll(db.message.select("id"), joined)).toEqualTypeOf<
      { id: string | null }[]
    >()
  })

  test("accepts groups, another union, and a query of one row", async () => {
    const latest = db.message.groupBy("authorId").select("authorId", message => ({
      sentAt: max(message.sentAt),
    }))
    expectTypeOf(await unionAll(latest, db.message.select("authorId", "sentAt"))).toEqualTypeOf<
      { authorId: string; sentAt: string }[]
    >()
    expectTypeOf(await unionAll(feed, db.message.take().select("id", "sentAt"))).toEqualTypeOf<
      { id: string; sentAt: string }[]
    >()
  })

  test("works in from, a nested field, and a join", async () => {
    expectTypeOf(
      await from(unionAll(db.message.select("authorId"), db.event.select("authorId")))
        .groupBy("authorId")
        .select("authorId", () => ({
          total: count(),
        })),
    ).toEqualTypeOf<{ authorId: string | null; total: number }[]>()
    expectTypeOf(
      await db.user.select("id", user => ({
        feed: unionAll(
          db.message.where({ authorId: user.id }).select("id"),
          db.event.where({ authorId: user.id }).select("id"),
        )
          .orderBy("id")
          .limit(3),
      })),
    ).toEqualTypeOf<{ id: string; feed: { id: string }[] }[]>()
    expectTypeOf(
      await db.user
        .leftJoin({ row: from(feed) }, user => user.$joined.row.id.eq(user.id))
        .select("id", user => ({
          sentAt: user.$joined.row.sentAt,
        })),
    ).toEqualTypeOf<{ id: string; sentAt: string | null }[]>()
  })

  test("runs on a Db whose schema has the tables and the relations of every query", async () => {
    const query = unionAll(schema.message.select("id"), schema.event.select("id"))
    expectTypeOf(await db.$execute(query)).toEqualTypeOf<{ id: string }[]>()
    // @ts-expect-error The schema of the Db has no tables of the queries.
    void otherDb.$execute(query)
    // @ts-expect-error An unbound query does not execute.
    void query.then()
    const counted = db.message.select(message => ({
      total: message.author.count(),
    }))
    const total = db.user.select(() => ({
      total: count(),
    }))
    const union = unionAll(total, counted)
    expectTypeOf<StateOf<typeof union>["uses"]>().toEqualTypeOf<StateOf<typeof counted>["uses"]>()
  })

  test("accepts optional queries after the first", async () => {
    const messages = db.message.select("id")
    const events = db.event.select("id")
    expectTypeOf(await unionAll(messages, ...(flag ? [events] : []))).toEqualTypeOf<
      { id: string }[]
    >()
    expectTypeOf(await unionAll(messages)).toEqualTypeOf<{ id: string }[]>()
    // @ts-expect-error The list may be empty.
    unionAll(...(flag ? [events] : []))
    // @ts-expect-error At least one query.
    unionAll()
  })
})

describe("unionAll rejects", () => {
  test("queries of different fields", () => {
    // @ts-expect-error The first query lacks a field.
    unionAll(db.message.select("id"), db.event.select("id", "sentAt"))
    // @ts-expect-error The second query lacks a field.
    unionAll(db.message.select("id", "sentAt"), db.event.select("id"))
    // @ts-expect-error A query lacks the field when the flag is false.
    unionAll(db.message.select("id"), db.event.select(flag ? "id" : "sentAt"))
    const chosenKeys = db.message.select(row => {
      const byId = { value: row.content, id: row.id }
      const byDate = { value: row.content, sentAt: row.sentAt }
      return flag ? byId : byDate
    })
    // @ts-expect-error Fields that only some records have.
    unionAll(chosenKeys, chosenKeys)
  })

  test("a field of different types", () => {
    // @ts-expect-error A number and a string.
    unionAll(db.message.select("position"), db.event.select("position"))
    const prices = db.message.select(message => ({ position: message.price }))
    // @ts-expect-error A number and a price.
    unionAll(db.message.select("position"), prices)
    const chosenValue = db.message.select(row => ({ value: flag ? row.content : row.position }))
    // @ts-expect-error A string or a number in one query.
    unionAll(chosenValue, chosenValue)
    const chosenField = db.message.select(row =>
      flag ? { value: row.content } : { value: row.position },
    )
    // @ts-expect-error A string or a number in one query.
    unionAll(chosenField, chosenField)
  })

  test("fields that cannot become columns", () => {
    const messageKinds = db.message.select(() => ({ kind: fixed("message") }))
    const eventKinds = db.event.select(() => ({ kind: fixed("event") }))
    // @ts-expect-error Fixed fields.
    unionAll(messageKinds, eventKinds)
    const authors = db.message.select(message => ({ author: message.author.select("name") }))
    // @ts-expect-error Nested rows.
    unionAll(authors, authors)
    // @ts-expect-error A key that columns reserve.
    unionAll(db.message.select(message => ({ $id: message.id })))
    // @ts-expect-error Keys that the type does not tell.
    unionAll(db.message.select(message => ({ [String(flag)]: message.id })))
  })

  test("queries without selected fields, of values, and with map", () => {
    const messages = db.message.select("id")
    // @ts-expect-error The query has no selected fields.
    unionAll(messages, db.event)
    // @ts-expect-error The query gives values.
    unionAll(messages, db.event.pluck("id"))
    // @ts-expect-error The query gives a value.
    unionAll(messages, db.event.count())
    const mapped = db.event.select("id").map(row => ({ id: row.id }))
    // @ts-expect-error The query converts its rows.
    unionAll(messages, mapped)
  })

  test("a query of a helper, whose other fields are unknown", () => {
    defineHelper(schema.message.select("id"), query => {
      // @ts-expect-error Other fields of the query are not known.
      unionAll(query)
      return query
    })
  })

  test("a bound query beside an unbound one", () => {
    // @ts-expect-error Only one of the queries has a Db.
    unionAll(db.message.select("id"), schema.event.select("id"))
  })

  test("queries with an error that names the reason", () => {
    type Check<Q extends AnySelectQuery, B extends QueryBinding = BindingOf<Q>> = UnionCheck<
      StateOf<Q>,
      B
    >
    const ids = db.message.select("id")
    const values = db.message.pluck("id")
    const fields = db.event.select("id", "sentAt")
    const messagePositions = db.message.select("position")
    const eventPositions = db.event.select("position")
    expectTypeOf<Check<typeof ids | typeof values>>().toEqualTypeOf<NotRecordsInUnion>()
    expectTypeOf<Check<typeof ids | typeof db.event>>().toEqualTypeOf<NotRecordsInUnion>()
    expectTypeOf<Check<typeof ids, QueryBinding>>().toEqualTypeOf<NotOneBinding>()
    expectTypeOf<Check<typeof ids | typeof fields>>().toEqualTypeOf<NotUnionFields<"sentAt">>()
    expectTypeOf<Check<typeof messagePositions | typeof eventPositions>>().toEqualTypeOf<
      NotUnionFields<"position">
    >()
    expectTypeOf<Check<typeof ids>>().toEqualTypeOf<unknown>()
  })
})
