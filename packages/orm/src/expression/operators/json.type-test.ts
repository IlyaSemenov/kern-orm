import { describe, expectTypeOf, test } from "bun:test"

import type { JsonNull } from "kern-db"
import { jsonNull } from "kern-db"

import type { ResultOf } from "../../query/select"
import { from } from "../../query/select"
import { declareTable } from "../../table/table"
import { defineType } from "../../type/type"
import * as t from "../../types"
import { caseWhen, cast, coalesce } from "../functions"
import { param, sql } from "../sql"

import { jsonbOperators } from "./json"

type Details =
  | { event: "status"; status: { title: string; note?: string | null } }
  | { event: "reaction"; reaction: 1 | -1; tags: { id: string; weight: number }[] }

type Tree = { name: string; children: Tree[] }

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

const event = declareTable("event", {
  id: t.integer.primaryKey(),
  details: t.jsonb.of<Details>(),
  optional: t.jsonb.of<Details>().nullable(),
  plain: t.json.of<Details>(),
  unknown: t.jsonb,
  any: t.jsonb.of<any>(),
  marked: t.jsonbWithJsonNull.of<{ a: string } | JsonNull>(),
  unmarked: t.jsonbWithJsonNull,
  tree: t.jsonb.of<Tree>(),
  json: t.jsonb.of<Exclude<Json, null>>(),
  counts: t.jsonb.of<Record<string, number>>(),
  positions: t.jsonb.of<Record<number, boolean>>(),
  pair: t.jsonb.of<readonly [string, number?]>(),
  converted: t.jsonb.nullable().transformWithNull({ decodeNull: () => undefined }),
  loose: t.jsonb.of<Record<string, any>>(),
  mixed: t.jsonb.of<{ p: string }[] | { p: number } | "a">(),
  title: t.text,
})

const events = from(event)

describe("get", () => {
  // In Kysely, a required key of a value that is not nullable is not nullable: https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/json-path-builder.ts#L163-L177
  test("has the values of the key among the members of a union, and null", () => {
    const query = events.select(event => ({
      event: event.details.get("event"),
      status: event.details.get("status"),
      note: event.details.get("status").get("note"),
      weight: event.details.get("tags").get(0).get("weight"),
      last: event.details.get("tags").get(-1),
      optional: event.optional.get("reaction"),
      plain: event.plain.get("reaction"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      event: "status" | "reaction" | null
      status: { title: string; note?: string | null } | null
      note: string | null
      weight: number | null
      last: { id: string; weight: number } | null
      optional: 1 | -1 | null
      plain: 1 | -1 | null
    }>()
  })

  test("rejects a key that the shape lacks", () => {
    // @ts-expect-error No member of the union has the key.
    events.where(event => event.details.get("evnt").isNull())
    // @ts-expect-error An object has no index.
    events.where(event => event.details.get(0).isNull())
    // @ts-expect-error An array has indexes alone.
    events.where(event => event.details.get("tags").get("id").isNull())
    // @ts-expect-error A string has no keys.
    events.where(event => event.details.get("event").get("length").isNull())
  })

  test("takes any key of a value without a shape", () => {
    const query = events.select(event => ({
      unknown: event.unknown.get("a").get(0),
      any: event.any.get("a"),
      loose: event.loose.get("a"),
      looseText: event.loose.getText("a"),
      unmarked: event.unmarked.get("a"),
      json: event.json.get("a").get(0),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      unknown: unknown
      any: unknown
      loose: unknown
      looseText: string | null
      unmarked: unknown
      json: Json
    }>()
  })

  test("reads records, tuples, and values of several kinds", () => {
    const query = events.select(event => ({
      count: event.counts.get("a"),
      position: event.positions.get("42"),
      first: event.pair.get(0),
      second: event.pair.get(1),
      any: event.pair.get(-1),
      property: event.mixed.get("p"),
      element: event.mixed.get(0),
      child: event.tree.get("children").get(0).get("name"),
      marked: event.marked.get("a"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      count: number | null
      position: boolean | null
      first: string | null
      second: number | null
      any: string | number | null
      property: number | null
      element: { p: string } | "a" | null
      child: string | null
      marked: string | null
    }>()
  })

  test("compares values of `jsonb`, and gives a fallback for a missing one", () => {
    events.where(event => event.details.get("reaction").eq(-1))
    events.where(event => event.details.get("reaction").in([1, -1]))
    // @ts-expect-error The property has no such value.
    events.where(event => event.details.get("reaction").eq(2))
    // @ts-expect-error `json` has no equality.
    events.where(event => event.plain.get("reaction").eq(1))

    const query = events.select(event => ({
      note: coalesce(event.details.get("status").get("note"), "none"),
    }))
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ note: string }>()
  })
})

describe("getText", () => {
  // In Kysely, `->>` of a number has the type of the number: https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/json-path-builder.ts#L163-L177
  test("keeps a union of strings, and is a string for other values", () => {
    const query = events.select(event => ({
      event: event.details.getText("event"),
      reaction: event.details.getText("reaction"),
      note: event.details.get("status").getText("note"),
      tags: event.plain.getText("tags"),
      unknown: event.unknown.getText("a"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      event: "status" | "reaction" | null
      reaction: string | null
      note: string | null
      tags: string | null
      unknown: string | null
    }>()
  })

  test("has the operators of text", () => {
    events.where(event => event.details.getText("event").eq("status"))
    // @ts-expect-error The property has no such value.
    events.where(event => event.details.getText("event").eq("stats"))
    events.where(event => event.details.get("status").getText("title").icontains("done"))
  })
})

test("isJsonNull is never NULL", () => {
  const query = events.select(event => ({
    optional: event.optional.isJsonNull(),
    property: event.plain.get("status").isJsonNull(),
  }))

  expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ optional: boolean; property: boolean }>()
})

describe("contains", () => {
  test("takes a part of the shape at any depth", () => {
    events.where(event => event.details.contains({ status: { title: "Done" } }))
    events.where(event => event.details.contains({ status: { note: null } }))
    events.where(event => event.details.contains({ tags: [{ id: "a" }] }))
    events.where(event => event.details.get("tags").contains([{ weight: 1 }]))
    events.where(event => event.tree.contains({ children: [{ children: [{ name: "a" }] }] }))
    events.where(event => event.json.contains({ a: [null, { b: 1 }] }))
    events.where(event => event.unknown.contains({ a: null }))
    events.where(event => event.any.contains({ a: 1 }))

    // @ts-expect-error The property is a string.
    events.where(event => event.details.contains({ status: { title: 1 } }))
    // @ts-expect-error No member of the union has the key.
    events.where(event => event.details.contains({ event: "status", stats: {} }))
    // @ts-expect-error `NULL` contains nothing.
    events.where(event => event.optional.contains(null))
    // @ts-expect-error `isJsonNull` finds a JSON `null` value.
    events.where(event => event.marked.contains(jsonNull))
    // @ts-expect-error `json` has no `@>`.
    events.where(event => event.plain.contains({ event: "status" }))
  })

  test("takes an expression of a part, and is NULL when either can be", () => {
    const query = events.select(event => ({
      value: event.details.contains({ event: "status" }),
      optional: event.optional.contains({ event: "status" }),
      expression: event.details.contains(event.details),
      nullable: event.details.contains(event.optional),
      param: event.unknown.contains(param(t.jsonb, { a: 1 })),
      fragment: event.unknown.contains(sql`'{}'`),
      unknown: event.unmarked.contains(event.unknown.get("a")),
      converted: event.unmarked.contains(event.converted),
      query: event.unmarked.contains(events.get("converted")),
      mixed: event.unmarked.contains(Math.random() > 0.5 ? event.optional : { event: "status" }),
      plain: event.unmarked.contains({ event: "status" }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      value: boolean
      optional: boolean | null
      expression: boolean
      nullable: boolean | null
      param: boolean | null
      fragment: boolean | null
      unknown: boolean | null
      converted: boolean | null
      query: boolean | null
      mixed: boolean | null
      plain: boolean
    }>()

    // @ts-expect-error Text is not a part of the shape.
    events.where(event => event.details.contains(event.title))
  })
})

describe("containedIn", () => {
  test("takes a whole value of the shape", () => {
    const allowed = [{ id: "a", weight: 1 }] as const
    events.where(event => event.details.get("tags").containedIn(allowed))
    events.where(event => event.details.containedIn({ event: "status", status: { title: "Done" } }))
    events.where(event => event.pair.containedIn(["a"]))
    events.where(event => event.tree.containedIn({ name: "a", children: [] }))
    events.where(event => event.unknown.containedIn({ a: null }))
    events.where(event => event.any.containedIn({ a: 1 }))

    // @ts-expect-error A value that contains only the kind lacks the required status.
    events.where(event => event.details.containedIn({ event: "status" }))
    events.where(event =>
      // @ts-expect-error The shape lacks the key.
      event.details.containedIn({ event: "status", status: { title: "Done" }, stats: {} }),
    )
    // @ts-expect-error `NULL` contains nothing.
    events.where(event => event.optional.containedIn(null))
    // @ts-expect-error `isJsonNull` finds a JSON `null` value.
    events.where(event => event.marked.containedIn(jsonNull))
    // @ts-expect-error `json` has no `<@`.
    events.where(event => event.plain.containedIn({ event: "status", status: { title: "" } }))
  })

  test("takes an expression of the shape, and is NULL when either can be", () => {
    const query = events.select(event => ({
      value: event.details.containedIn({ event: "status", status: { title: "Done" } }),
      optional: event.optional.containedIn({ event: "status", status: { title: "Done" } }),
      expression: event.details.containedIn(event.details),
      nullable: event.details.containedIn(event.optional),
      query: event.details.containedIn(events.get("details")),
      unknown: event.unmarked.containedIn(event.unknown.get("a")),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      value: boolean
      optional: boolean | null
      expression: boolean
      nullable: boolean | null
      query: boolean | null
      unknown: boolean | null
    }>()

    // @ts-expect-error Text is not a value of the shape.
    events.where(event => event.details.containedIn(event.title))
  })
})

describe("a converted type", () => {
  const stored = t.jsonb.of<{ id: string; tags: string[] }>()
  const decode = (value: { id: string }) => ({ id: Number(value.id) })
  const encode = (value: { id: number }) => ({ id: String(value.id), tags: [] })

  const converted = from(
    declareTable("converted", {
      once: stored.transform({ decode, encode }).nullable(),
      twice: stored.transform({ decode, encode }).transform({ decode: value => value.id }),
      withNull: stored.nullable().transformWithNull({ decode, decodeNull: () => undefined }),
      added: defineType(stored)
        .withOperators({ contains: jsonbOperators.contains })
        .transform({ decode, encode }),
    }),
  )

  test("reads the stored JSON", () => {
    const query = converted.select(row => ({
      once: row.once.get("id"),
      twice: row.twice.getText("id"),
      withNull: row.withNull.get("tags"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      once: string | null
      twice: string | null
      withNull: string[] | null
    }>()

    converted.where(row => row.once.contains({ id: "1" }))
    converted.where(row => row.withNull.contains({ tags: ["a"] }))
    converted.where(row => row.added.contains({ id: "1" }))
    converted.where(row => row.once.containedIn({ id: "1", tags: ["a"] }))
    converted.where(row => row.once.hasKey("tags"))
    converted.where(row => row.twice.hasAllKeys(["id", "tags"]))
    // @ts-expect-error The stored property is a string.
    converted.where(row => row.once.contains({ id: 1 }))
    // @ts-expect-error The stored property is a string.
    converted.where(row => row.once.containedIn({ id: 1, tags: [] }))
    // @ts-expect-error The stored JSON has no such key.
    converted.where(row => row.once.hasKey("name"))
    // @ts-expect-error The stored property is a string.
    converted.where(row => row.added.contains({ id: 1 }))
  })

  test("has a type that functions take when the stored JSON has no keys", () => {
    const amount = t.jsonb
      .of<number>()
      .transform({ decode: value => String(value), encode: (value: string) => Number(value) })
    const scalar = from(
      declareTable("scalar", {
        amount,
      }),
    )

    const query = scalar.select(row => ({
      param: param(amount, "1"),
      fragment: sql(amount)`1`,
      choice: caseWhen(amount, [[row.amount.eq("1"), "2"]], "3"),
      cast: cast(param(t.text, "1"), amount),
    }))
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      param: string
      fragment: string
      choice: string
      cast: string
    }>()

    // @ts-expect-error A number has no keys.
    scalar.where(row => row.amount.get("a").isNull())
    // @ts-expect-error A number has no keys.
    scalar.where(row => row.amount.getText("a").isNull())
  })

  test("keeps the operators of other types by their name", () => {
    const upper = t.text.transform({
      decode: text => text.length,
      encode: (n: number) => String(n),
    })
    expectTypeOf(upper.operators).toEqualTypeOf(t.text.operators)
  })
})
