import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { explainStatement } from "kern-db/testing"

import { describePostgres } from "../../../testing/postgres"
import { bindSchema } from "../../execution/db"
import { from } from "../../query/select"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { count } from "../aggregates"
import { not } from "../predicates"
import { sql } from "../sql"

const event = declareTable("event", {
  id: t.integer.primaryKey(),
  details: t.jsonb,
})

const jsonb = sql(t.jsonb)`j`

/** Returns the statement that selects `value`. */
function compile(value: ReturnType<typeof jsonb.hasKey>) {
  return from(event)
    .pluck(() => value)
    .toSQL()
}

describe("tests of keys", () => {
  it("compile to the operators with parameters", () => {
    const { text, parameters } = compile(jsonb.hasKey("it's"))
    expect(text).toStartWith("SELECT (j) ? $1")
    expect(parameters).toEqual(["it's"])
    expect(compile(jsonb.hasAnyKey(["a", "b,c"])).text).toStartWith("SELECT (j) ?| $1")
    expect(compile(jsonb.hasAllKeys(["a", "b,c"])).text).toStartWith("SELECT (j) ?& $1")
  })

  it("read a property without the text that turns a JSON null value into NULL", () => {
    expect(compile(jsonb.get("a").hasKey("b")).text).toStartWith("SELECT (j) -> 'a' ? $1")
  })

  it("bind the keys as they were when the query was built", () => {
    const keys = ["a"]
    const condition = jsonb.hasAnyKey(keys)
    const { parameters } = compile(condition)
    keys.push("b")
    expect(compile(condition).parameters).toEqual(parameters)
  })

  it("reject a key other than a string", () => {
    const error = new TypeError("A key of JSON to test must be a string")
    for (const key of [0, null, undefined, sql`'a'`, ["a"]]) {
      expect(getThrownError(() => jsonb.hasKey(key as never))).toEqual(error)
      expect(getThrownError(() => jsonb.hasAnyKey(["a", key as never]))).toEqual(error)
      expect(getThrownError(() => jsonb.hasAllKeys([key as never]))).toEqual(error)
    }
    const holed = ["a"]
    holed.length = 2
    expect(getThrownError(() => jsonb.hasAnyKey(holed))).toEqual(error)
    for (const keys of ["a", undefined, sql`'{}'`]) {
      expect(getThrownError(() => jsonb.hasAllKeys(keys as never))).toEqual(
        new TypeError("Keys of JSON to test must be an array of strings"),
      )
    }
  })
})

describePostgres("tests of keys in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const db = bindSchema(defineSchema({ event }), database)

  useTestFixture(async () => {
    await database.script(`
      CREATE TABLE event (id integer PRIMARY KEY, details jsonb);
      CREATE INDEX event_details ON event USING gin (details);
      INSERT INTO event VALUES
        (1, '{"a": 1, "b,c": {"a": 1}, "value": {"a": 1, "b": null}}'),
        (2, '{"a": null, "value": null}'),
        (3, '{"value": ["a", "b"]}'),
        (4, '{"value": "a"}'),
        (5, '{"value": 1}'),
        (6, '{}'),
        (7, NULL);
    `)
  })

  it("find the records whose object has a key, any key, or all keys", async () => {
    const ids = await testTransaction(async () => ({
      key: await db.event
        .where(e => e.details.hasKey("a"))
        .orderBy("id")
        .pluck("id"),
      any: await db.event
        .where(e => e.details.hasAnyKey(["b,c", "a"]))
        .orderBy("id")
        .pluck("id"),
      all: await db.event
        .where(e => e.details.hasAllKeys(["b,c", "a"]))
        .orderBy("id")
        .pluck("id"),
      without: await db.event
        .where(e => not(e.details.hasKey("a")))
        .orderBy("id")
        .pluck("id"),
    }))

    expect(ids).toEqual({ key: [1, 2], any: [1, 2], all: [1], without: [3, 4, 5, 6] })
  })

  it("give the results of PostgreSQL for a property of every kind", async () => {
    const query = db.event.orderBy("id").select(event => ({
      key: event.details.get("value").hasKey("a"),
      any: event.details.get("value").hasAnyKey(["a", "c"]),
      all: event.details.get("value").hasAllKeys(["a", "b"]),
      none: event.details.get("value").hasAnyKey([]),
      every: event.details.get("value").hasAllKeys([]),
    }))

    const nothing = { key: false, any: false, all: false, none: false, every: true }
    const missing = { key: null, any: null, all: null, none: null, every: null }
    expect(await testTransaction(async () => await query)).toEqual([
      // An object, also with a key of a JSON `null` value.
      { key: true, any: true, all: true, none: false, every: true },
      // A JSON `null` value.
      nothing,
      // An array of strings.
      { key: true, any: true, all: true, none: false, every: true },
      // A string.
      { key: true, any: true, all: false, none: false, every: true },
      // A number.
      nothing,
      missing,
      missing,
    ])
  })

  it("test a property that is a key of groups", async () => {
    const query = db.event
      .select(event => ({
        value: event.details.get("value"),
        count: count(),
      }))
      .groupBy((_event, selected) => selected.value)
      .having((_event, selected) => selected.value.hasAllKeys(["a", "b"]))
      .orderBy("value")

    expect(await testTransaction(async () => await query)).toEqual([
      { value: ["a", "b"], count: 1 },
      { value: { a: 1, b: null }, count: 1 },
    ])
  })

  it("use a GIN index of the column in a generic plan", async () => {
    const queries = [
      db.event.where(e => e.details.hasKey("a")),
      db.event.where(e => e.details.hasAnyKey(["a", "b"])),
      db.event.where(e => e.details.hasAllKeys(["a", "b"])),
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

    for (const plan of plans) expect(plan).toContain("event_details")
  })
})
