import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { explainStatement } from "kern-db/testing"

import { describePostgres } from "../../../testing/postgres"
import { bindSchema } from "../../execution/db"
import { desc } from "../../query/order"
import { from } from "../../query/select"
import { unionAll } from "../../query/union"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { count } from "../aggregates"
import type { AnyExpression } from "../expression"
import { getType, toExpression, toNode } from "../expression"
import { coalesce } from "../functions"
import { not } from "../predicates"
import { param, sql } from "../sql"

type Details = {
  event?: string
  status?: { title: string; note?: string | null } | null
  tags?: string[] | null
  count?: number
  active?: boolean
}

const event = declareTable("event", {
  id: t.integer.primaryKey(),
  details: t.jsonb.of<Details>().nullable(),
  plain: t.json.of<Details>().nullable(),
})

/** Returns the SQL that selects `expression`. */
function compile(expression: AnyExpression) {
  const { text, parameters } = from(event)
    .select(() => ({
      value: toExpression<unknown>(toNode(expression), getType(expression) ?? t.jsonb),
    }))
    .toSQL()
  return { text: text.slice("SELECT ".length, text.indexOf(' AS "value"')), parameters }
}

const jsonb = sql(t.jsonb)`j`
const json = sql(t.json)`j`

describe("get", () => {
  it("gives the value of a key as the type of the expression, with NULL for a JSON null value", () => {
    expect(compile(jsonb.get("a")).text).toBe(`nullif(((j) -> 'a'), 'null')`)
    expect(compile(json.get("a")).text).toBe(`nullif(((j) -> 'a')::text, 'null')::json`)
    expect(getType(jsonb.get("a"))).toBe(t.jsonb)
    expect(getType(json.get("a"))).toBe(t.json)
  })

  it("reads a property of a property without the text around it", () => {
    expect(compile(jsonb.get("a").get(0).get(-1)).text).toBe(
      `nullif(((j) -> 'a' -> 0 -> -1), 'null')`,
    )
  })

  it("quotes a key", () => {
    expect(compile(jsonb.getText("it's")).text).toBe(`(j) ->> 'it''s'`)
    expect(compile(jsonb.getText("a\\b")).text).toBe(String.raw`(j) ->> E'a\\b'`)
    expect(compile(jsonb.getText("0")).text).toBe(`(j) ->> '0'`)
  })

  it("rejects a key other than a string and an integer", () => {
    for (const key of [1.5, 2 ** 31, Number.NaN, null, undefined, sql`'a'`]) {
      expect(getThrownError(() => jsonb.get(key as never))).toEqual(
        new TypeError("A key of JSON must be a string, or an integer as an index of an array"),
      )
    }
  })
})

describe("getText", () => {
  it("gives the value of a key as text", () => {
    expect(
      from(event)
        .where(event => event.details.get("status").getText("title").eq("Done"))
        .select(event => ({
          event: event.plain.getText("event"),
        }))
        .toSQL(),
    ).toEqual({
      text: `SELECT "event"."plain" ->> 'event' AS "event" FROM "event" AS "event" WHERE "event"."details" -> 'status' ->> 'title' = $1`,
      parameters: ["Done"],
    })
    expect(getType(jsonb.getText("a"))).toBe(t.text)
  })
})

describe("isJsonNull", () => {
  it("compares the kind of the value, and of the property itself after get", () => {
    expect(compile(jsonb.isJsonNull()).text).toBe(`(jsonb_typeof(j)) IS NOT DISTINCT FROM 'null'`)
    expect(compile(json.get("a").isJsonNull()).text).toBe(
      `(json_typeof(((j) -> 'a'))) IS NOT DISTINCT FROM 'null'`,
    )
  })
})

describe("contains", () => {
  it("compiles @> with a parameter of the JSON text", () => {
    expect(compile(jsonb.contains({ a: [1, { b: null }] }))).toEqual({
      text: `(j) @> $1`,
      parameters: ['{"a":[1,{"b":null}]}'],
    })
    expect(compile(jsonb.get("a").contains(["b"]))).toEqual({
      text: `(j) -> 'a' @> $1`,
      parameters: ['["b"]'],
    })
  })

  it("puts an operand with an operator in parentheses", () => {
    expect(compile(jsonb.contains(jsonb.contains({}) as never)).text).toBe(`(j) @> ((j) @> $1)`)
  })

  it("writes a date as JSON does", () => {
    expect(compile(jsonb.contains({ at: new Date(0) })).parameters).toEqual([
      '{"at":"1970-01-01T00:00:00.000Z"}',
    ])
  })

  it("rejects a value that JSON would lose, which would match other records", () => {
    const lost = [
      undefined,
      Number.NaN,
      Infinity,
      () => 1,
      Symbol("a"),
      new Map([["b", 1]]),
      sql`1`,
      from(event),
    ]
    for (const value of lost) {
      const error = new TypeError(
        'contains of JSON takes only JSON values, unlike the value of "a"; pass a SQL expression as the whole value',
      )
      expect(getThrownError(() => jsonb.contains({ a: value }))).toEqual(error)
      expect(getThrownError(() => jsonb.contains({ b: [{ a: value }] }))).toEqual(error)
    }
    expect(getThrownError(() => jsonb.contains(new Set([1])))).toEqual(
      new TypeError(
        "contains of JSON takes only JSON values; pass a SQL expression as the whole value",
      ),
    )
  })

  it("binds the value as it was when the query was built", () => {
    const value = { a: 1 }
    const condition = jsonb.contains(value)
    value.a = 2
    expect(compile(condition).parameters).toEqual(['{"a":1}'])
  })

  it("rejects null and undefined, also of toJSON", () => {
    expect(getThrownError(() => jsonb.contains({ toJSON: () => null }))).toEqual(
      new TypeError("contains of JSON takes a value other than one that JSON writes as null"),
    )
    for (const value of [null, undefined]) {
      expect(getThrownError(() => jsonb.contains(value as never))).toEqual(
        new TypeError(`contains of JSON takes a value other than ${value}`),
      )
    }
  })
})

describe("containedIn", () => {
  it("compiles <@ with a parameter of the JSON text or an expression", () => {
    expect(compile(jsonb.get("a").containedIn(["b"]))).toEqual({
      text: `(j) -> 'a' <@ $1`,
      parameters: ['["b"]'],
    })
    expect(compile(jsonb.containedIn(sql`k`)).text).toBe(`(j) <@ (k)`)
  })

  it("rejects the values that contains rejects", () => {
    expect(getThrownError(() => jsonb.containedIn({ a: undefined }))).toEqual(
      new TypeError(
        'containedIn of JSON takes only JSON values, unlike the value of "a"; pass a SQL expression as the whole value',
      ),
    )
    expect(getThrownError(() => jsonb.containedIn(null as never))).toEqual(
      new TypeError("containedIn of JSON takes a value other than null"),
    )
    expect(getThrownError(() => jsonb.containedIn({ toJSON: () => null }))).toEqual(
      new TypeError("containedIn of JSON takes a value other than one that JSON writes as null"),
    )
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const db = bindSchema(defineSchema({ event }), database)

  const details = [
    { event: "status", status: { title: "Done", note: "a" }, tags: ["a", "b"], active: true },
    { event: "status", status: { title: "New", note: null }, tags: null, count: 2 },
    { event: "it's", status: null, tags: [], count: 10 },
    {},
    null,
  ]

  useTestFixture(async () => {
    await database.script(`
      CREATE TABLE event (id integer PRIMARY KEY, details jsonb, plain json);
      CREATE INDEX event_kind ON event ((details ->> 'event'));
      CREATE INDEX event_tags ON event USING gin ((details -> 'tags'));
    `)
    await db.event.insertMany(
      details.map((value, index) => ({ id: index + 1, details: value, plain: value })),
    )
  })

  it("gives null exactly where isNull holds, and tells a JSON null value from a missing key", async () => {
    const query = db.event.orderBy("id").select(event => ({
      note: event.details.get("status").get("note"),
      isNull: event.details.get("status").get("note").isNull(),
      isJsonNull: event.details.get("status").get("note").isJsonNull(),
      plain: event.plain.get("status").get("note"),
      isPlainNull: event.plain.get("status").get("note").isNull(),
      isPlainJsonNull: event.plain.get("status").get("note").isJsonNull(),
      text: event.plain.get("status").getText("note"),
      fallback: coalesce(event.details.get("status").get("note"), "none"),
    }))

    const missing = { isNull: true, isJsonNull: false, isPlainNull: true, isPlainJsonNull: false }
    expect(await testTransaction(async () => await query)).toEqual([
      {
        note: "a",
        isNull: false,
        isJsonNull: false,
        plain: "a",
        isPlainNull: false,
        isPlainJsonNull: false,
        text: "a",
        fallback: "a",
      },
      {
        note: null,
        isNull: true,
        isJsonNull: true,
        plain: null,
        isPlainNull: true,
        isPlainJsonNull: true,
        text: null,
        fallback: "none",
      },
      { ...missing, note: null, plain: null, text: null, fallback: "none" },
      { ...missing, note: null, plain: null, text: null, fallback: "none" },
      { ...missing, note: null, plain: null, text: null, fallback: "none" },
    ])
  })

  it("filters by properties", async () => {
    const ids = await testTransaction(async () => ({
      text: await db.event.where(e => e.details.getText("event").eq("it's")).pluck("id"),
      boolean: await db.event.where(e => e.details.get("active").eq(true)).pluck("id"),
      number: await db.event.where(e => e.details.get("count").in([2, 3])).pluck("id"),
      element: await db.event.where(e => e.plain.get("tags").getText(-1).eq("b")).pluck("id"),
      part: await db.event.where(e => e.details.contains({ status: { note: null } })).pluck("id"),
      elements: await db.event.where(e => e.details.contains({ tags: ["b", "a"] })).pluck("id"),
      expression: await db.event
        .where(e => e.details.contains(param(t.jsonb.of<{ count: number }>(), { count: 10 })))
        .pluck("id"),
    }))

    expect(ids).toEqual({
      text: [3],
      boolean: [1],
      number: [2],
      element: [1],
      part: [2],
      elements: [1],
      expression: [3],
    })
  })

  it("finds that a JSON null value contains nothing, and gives NULL without the key", async () => {
    const query = db.event.orderBy("id").pluck(e => e.details.get("tags").contains(["a"]))
    const others = db.event
      .where(e => not(e.details.get("tags").contains(["a"])))
      .orderBy("id")
      .pluck("id")

    expect(await testTransaction(async () => await query)).toEqual([true, false, false, null, null])
    expect(await testTransaction(async () => await others)).toEqual([2, 3])
  })

  it("finds the values that another one contains, with NULL without the key", async () => {
    const query = db.event
      .orderBy("id")
      .pluck(e => e.details.get("tags").containedIn(["c", "b", "a"]))
    const ids = db.event
      .where(e => e.details.containedIn({ event: "it's", status: null, tags: [], count: 10 }))
      .orderBy("id")
      .pluck("id")

    // The array contains the empty one, and has no element of a JSON null value.
    expect(await testTransaction(async () => await query)).toEqual([true, false, true, null, null])
    expect(await testTransaction(async () => await ids)).toEqual([3, 4])
  })

  it("gives the element of a JSON null value in place of an array as in PostgreSQL", async () => {
    const values = [null, [null], []].map(tags => param(t.jsonb, { tags }).get("tags"))
    const query = db.event.find(1).select(() => ({
      isJsonNull: values[0]!.get(0).isJsonNull(),
      isElementJsonNull: values[1]!.get(0).isJsonNull(),
      isMissingJsonNull: values[2]!.get(0).isJsonNull(),
      contains: values[0]!.get(-1).contains("a"),
      missingContains: values[2]!.get(-1).contains("a"),
      text: values[0]!.getText(0),
    }))

    expect(await testTransaction(async () => await query)).toEqual({
      isJsonNull: true,
      isElementJsonNull: true,
      isMissingJsonNull: false,
      contains: false,
      missingContains: null,
      text: null,
    })
  })

  it("reads the properties of a property that is a key of groups", async () => {
    const query = db.event
      .select(event => ({
        status: event.details.get("status"),
        count: count(),
      }))
      .groupBy((_event, selected) => selected.status)
      .having((_event, selected) => selected.status.getText("title").ne("Done"))

    expect(await testTransaction(async () => await query)).toEqual([
      { status: { title: "New", note: null }, count: 1 },
    ])
  })

  it("matches a part of a property that is a key of groups", async () => {
    const query = db.event
      .select(event => ({
        status: event.details.get("status"),
        count: count(),
      }))
      .groupBy((_event, selected) => selected.status)
      .having((_event, selected) => selected.status.contains({ title: "Done" }))

    expect(await testTransaction(async () => await query)).toEqual([
      { status: { title: "Done", note: "a" }, count: 1 },
    ])
  })

  it("reads the properties of the value that groups are of", async () => {
    const query = db.event
      .pluck(event => event.details.get("status"))
      .groupBy((_event, status) => status)
      .having((_event, status) => status.getText("title").eq("Done"))

    expect(await testTransaction(async () => await query)).toEqual([{ title: "Done", note: "a" }])
  })

  it("keeps a missing value NULL in a source, a union, and nested rows with an offset", async () => {
    const notes = db.event.select(event => ({
      id: event.id,
      note: event.details.get("status").get("note"),
    }))
    const present = from(notes)
      .where(row => row.note.isNotNull())
      .pluck("id")
    const united = from(unionAll(notes.where({ id: 1 }), notes.where({ id: 2 })))
      .orderBy("id")
      .pluck(row => coalesce(row.note, "none"))
    const nested = db.event.find(1).select(() => ({
      notes: from(
        notes
          .orderBy(event => desc(event.id))
          .offset(3)
          .limit(2),
      ).select(row => ({
        note: row.note,
        isNull: row.note.isNull(),
      })),
    }))

    const results = await testTransaction(async () => ({
      source: await present,
      union: await united,
      nested: await nested,
    }))
    expect(results).toEqual({
      source: [1],
      union: ["a", "none"],
      nested: {
        notes: [
          { note: null, isNull: true },
          { note: "a", isNull: false },
        ],
      },
    })
  })

  it("continues after a record whose property is a JSON null value", async () => {
    const query = db.event
      .select(event => ({
        id: event.id,
        note: event.details.get("status").get("note"),
      }))
      .orderBy((event, selected) => [selected.note, event.id])

    expect(
      await testTransaction(async () => await query.after({ note: null, id: 2 }).pluck("id")),
    ).toEqual([3, 4, 5])
  })

  it("uses the indexes of properties in a generic plan", async () => {
    const queries = [
      db.event.where(e => e.details.getText("event").eq("status")),
      db.event.where(e => e.details.get("tags").contains(["a"])),
    ]
    const plans = await testTransaction(async () => {
      // The table is small, so PostgreSQL would scan it.
      await database.query`SET LOCAL enable_seqscan = off`
      const texts: string[] = []
      for (const query of queries) {
        const statement = db.$compile(query.select("id"))
        const { json } = await explainStatement(database, statement, { plan: "generic" })
        texts.push(JSON.stringify(json))
      }
      return texts
    })

    expect(plans[0]).toContain("event_kind")
    expect(plans[1]).toContain("event_tags")
  })
})
