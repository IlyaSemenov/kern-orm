import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { JsonNull } from "kern-db"
import { jsonNull } from "kern-db"

import {
  connectToDatabase,
  describePostgres,
  startWaiting,
  whileHolding,
} from "../../../testing/postgres"
import { bindSchema } from "../../execution/db"
import { from } from "../../query/select"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { getType } from "../expression"
import { coalesce } from "../functions"
import { param, sql } from "../sql"

type Config = {
  title: string
  note?: string | null
  tags?: string[]
  settings?: { limit: number; hint?: string } | null
}

const field = declareTable("field", {
  id: t.integer.primaryKey(),
  config: t.jsonb.of<Config>().nullable(),
  marked: t.jsonbWithJsonNull.of<{ url?: string } | JsonNull>().nullable(),
  title: t.jsonb
    .of<{ title: string }>()
    .transform({ decode: value => value.title, encode: (title: string) => ({ title }) })
    .nullable(),
})

const createTable =
  "CREATE TABLE field (id integer PRIMARY KEY, config jsonb, marked jsonb, title jsonb)"

const jsonb = sql(t.jsonb)`j`

/** Returns the statement that selects `value`. */
function compile(value: typeof jsonb) {
  return from(field)
    .pluck(() => value)
    .toSQL()
}

describe("set", () => {
  it("compiles jsonb_set with parameters of the path and of the JSON text", () => {
    expect(compile(jsonb.set("a", { b: [1, null] }))).toEqual({
      text: `SELECT jsonb_set(j, $1, $2) AS "value" FROM "field" AS "field"`,
      parameters: ['{"a"}', '{"b":[1,null]}'],
    })
    expect(compile(jsonb.set(["a", 0, -1], null)).parameters).toEqual(['{"a","0","-1"}', "null"])
  })

  it("keeps the nullif of get", () => {
    expect(compile(jsonb.get("a").set("b", 1)).text).toBe(
      `SELECT jsonb_set(nullif(((j) -> 'a'), 'null'), $1, $2) AS "value" FROM "field" AS "field"`,
    )
  })

  it("gives an expression of the type it is called on", () => {
    expect(getType(jsonb.set("a", 1))).toBe(t.jsonb)
    const type = field.columns.title.type
    expect(getType(param(type, "a").set("title", "b"))).toBe(type)
  })

  it("quotes the keys of a path", () => {
    expect(compile(jsonb.set(['a"b', "c\\d", "e,f", "NULL", ""], 1)).parameters[0]).toBe(
      String.raw`{"a\"b","c\\d","e,f","NULL",""}`,
    )
  })

  it("leaves out a property of undefined, as a value of the column does", () => {
    const value = { b: undefined, "": undefined, c: [{ d: undefined }] }
    expect(compile(jsonb.set("a", value)).parameters[1]).toBe('{"c":[{}]}')
  })

  it("rejects a value that JSON would lose", () => {
    const advice = "for a SQL expression, call jsonb_set in sql"
    for (const value of [Number.NaN, () => 1, jsonNull, new Map([["b", 1]]), sql`1`, from(field)]) {
      expect(getThrownError(() => jsonb.set("a", value))).toEqual(
        new TypeError(`set of JSON takes only JSON values; ${advice}`),
      )
      expect(getThrownError(() => jsonb.set("a", { b: [{ c: value }] }))).toEqual(
        new TypeError(`set of JSON takes only JSON values, unlike the value of "c"; ${advice}`),
      )
    }
    for (const list of [[undefined], new Array(1)]) {
      expect(getThrownError(() => jsonb.set("a", { b: [list] }))).toEqual(
        new TypeError(`set of JSON takes only JSON values, unlike the value of "0"; ${advice}`),
      )
    }
    expect(getThrownError(() => jsonb.set("a", undefined as never))).toEqual(
      new TypeError("set of JSON takes a value other than undefined; call remove to delete a key"),
    )
    for (const value of [new Date(Number.NaN), { toJSON: () => undefined }]) {
      expect(getThrownError(() => jsonb.set("a", value))).toEqual(
        new TypeError(
          "set of JSON takes null rather than another value that JSON writes as null or leaves out",
        ),
      )
    }
  })
})

describe("remove", () => {
  it("compiles #- with a parameter of the path", () => {
    expect(compile(jsonb.remove("a").remove(["b", 0]))).toEqual({
      text: `SELECT (j) #- $1 #- $2 AS "value" FROM "field" AS "field"`,
      parameters: ['{"a"}', '{"b","0"}'],
    })
  })
})

describe("a path", () => {
  it("has keys that are strings or integers", () => {
    for (const key of [1.5, Number.NaN, null, undefined, sql`'a'`]) {
      const error = new TypeError(
        "A path of JSON must be a key, or an array of keys: strings, or integers as indexes of arrays",
      )
      expect(getThrownError(() => jsonb.set(key as never, 1))).toEqual(error)
      expect(getThrownError(() => jsonb.remove(["a", key as never]))).toEqual(error)
    }
    expect(getThrownError(() => jsonb.remove([]))).toEqual(
      new TypeError("A path of JSON must have a key"),
    )
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const db = bindSchema(defineSchema({ field }), database)

  useTestFixture(async () => {
    await database.script(createTable)
    await db.field.insertMany([
      { id: 1, config: { title: "a", note: "n", tags: ["x", "y"], settings: { limit: 1 } } },
      { id: 2, config: { title: "b", settings: null }, marked: jsonNull },
      { id: 3, config: { title: "c" }, marked: { url: "/" }, title: "t" },
      { id: 4, config: null },
    ])
  })

  it("changes a property of a column in an update", async () => {
    const configs = await testTransaction(async () => {
      await db.field.find(1).update(field => ({
        config: field.config.set(["settings", "limit"], 5).set("note", null).remove(["tags", 0]),
      }))
      return await db.field.find(1).get("config")
    })

    expect(configs).toEqual({ title: "a", note: null, tags: ["y"], settings: { limit: 5 } })
  })

  it("adds a missing key, and changes nothing without the object that has the key", async () => {
    const query = db.field.orderBy("id").select(field => ({
      note: field.config.set("note", "new"),
      limit: field.config.set(["settings", "limit"], 5),
      hint: field.config.remove(["settings", "hint"]),
      settings: field.config.get("settings").set("limit", 5),
      withoutSettings: field.config.get("settings").remove("hint"),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      {
        note: { title: "a", note: "new", tags: ["x", "y"], settings: { limit: 1 } },
        limit: { title: "a", note: "n", tags: ["x", "y"], settings: { limit: 5 } },
        hint: { title: "a", note: "n", tags: ["x", "y"], settings: { limit: 1 } },
        settings: { limit: 5 },
        withoutSettings: { limit: 1 },
      },
      {
        note: { title: "b", note: "new", settings: null },
        limit: { title: "b", settings: null },
        hint: { title: "b", settings: null },
        settings: null,
        withoutSettings: null,
      },
      {
        note: { title: "c", note: "new" },
        limit: { title: "c" },
        hint: { title: "c" },
        settings: null,
        withoutSettings: null,
      },
      { note: null, limit: null, hint: null, settings: null, withoutSettings: null },
    ])
  })

  it("starts from a fallback of coalesce", async () => {
    const query = db.field
      .find(4)
      .get(field => coalesce(field.config, { title: "new" }).set("note", "n"))

    expect(await testTransaction(async () => await query)).toEqual({ title: "new", note: "n" })
  })

  it("adds an element for an index out of the range of an array", async () => {
    const query = db.field.find(1).select(field => ({
      replaced: field.config.set(["tags", -1], "z").get("tags"),
      appended: field.config.set(["tags", 9], "z").get("tags"),
      prepended: field.config.set(["tags", -9], "z").get("tags"),
      kept: field.config.remove(["tags", 9]).get("tags"),
    }))

    expect(await testTransaction(async () => await query)).toEqual({
      replaced: ["x", "z"],
      appended: ["x", "y", "z"],
      prepended: ["z", "x", "y"],
      kept: ["x", "y"],
    })
  })

  it("gives the value that the type of the expression reads", async () => {
    const query = db.field.find(3).select(field => ({
      title: field.title.set("title", "new"),
      marked: field.marked.remove("url"),
    }))

    expect(await testTransaction(async () => await query)).toEqual({ title: "new", marked: {} })
  })

  it("fails for a whole value that is a JSON null value", async () => {
    const marked = db.field.find(2)

    await expect(
      testTransaction(async () => await marked.get(field => field.marked.set("url", "/"))),
    ).rejects.toThrow("cannot set path in scalar")
    await expect(
      testTransaction(async () => await marked.get(field => field.marked.remove("url"))),
    ).rejects.toThrow("cannot delete path in scalar")
  })
})

describePostgres("a concurrent change in PostgreSQL", ({ database, wrapTestWithCommits }) => {
  const db = bindSchema(defineSchema({ field }), database)
  const testWithCommits = wrapTestWithCommits(it, {
    connect: connectToDatabase,
    prepare: async () => {
      await database.script(createTable)
      await db.field.insert({ id: 1, config: { title: "a", note: "n" } })
    },
  })

  testWithCommits("of another key stays", async () => {
    await whileHolding(
      db,
      () => db.field.find(1).update(field => ({ config: field.config.set("title", "b") })),
      async (_, commit) => {
        const { result } = await startWaiting(db, () =>
          db.field.find(1).update(field => ({ config: field.config.remove("note") })),
        )
        await commit()
        await result
      },
    )
    expect(await db.field.find(1).get("config")).toEqual({ title: "b" })
  })
})
