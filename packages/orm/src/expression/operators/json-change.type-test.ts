import { describe, expectTypeOf, test } from "bun:test"

import type { JsonNull } from "kern-db"
import { createDatabase, jsonNull } from "kern-db"

import { bindSchema } from "../../execution/db"
import type { ResultOf } from "../../query/select"
import { from } from "../../query/select"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import { defineType } from "../../type/type"
import * as t from "../../types"
import { coalesce } from "../functions"
import { param, sql } from "../sql"

import { jsonbOperators } from "./json"

type FieldConfig =
  | { kind: "text"; placeholder?: string | null }
  | {
      kind: "choice"
      choices: string[]
      settings: { multiple: boolean; limit: number; hint?: { text: string } | null }
    }

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

const field = declareTable("field", {
  id: t.integer.primaryKey(),
  config: t.jsonb.of<FieldConfig>(),
  optional: t.jsonb.of<FieldConfig>().nullable(),
  plain: t.json.of<FieldConfig>(),
  unknown: t.jsonb,
  any: t.jsonb.of<any>(),
  unmarked: t.jsonbWithJsonNull,
  marked: t.jsonbWithJsonNull.of<{ url?: string } | JsonNull>(),
  json: t.jsonb.of<Exclude<Json, null>>(),
  counts: t.jsonb.of<Record<string, number>>(),
  letters: t.jsonb.of<Record<"a" | "b", number>>(),
  positions: t.jsonb.of<Record<number, boolean>>(),
  open: t.jsonb.of<{ id: string; [key: string]: string }>(),
  loose: t.jsonb.of<Record<string, any>>(),
  tags: t.jsonb.of<readonly { id: string; weight?: number }[]>(),
  pair: t.jsonb.of<readonly [{ name: string }, number?]>(),
  spread: t.jsonb.of<[string, ...number[]]>(),
  mixed: t.jsonb.of<{ p: string }[] | { p: string }>(),
  value: t.jsonb.of<{ a: string | number } | { a: string | null } | "none">(),
  scalar: t.jsonb.of<number>(),
  sides: t.jsonb.of<{ left: { x: string }; right: { y: string; z: number } }>(),
  nested: t.jsonb.of<{ items: [{ x: number }, { x?: string }] }>(),
  variants: t.jsonb.of<
    { kind: "text"; settings: { limit: number } } | Record<string, { limit: string }>
  >(),
  signatures: t.jsonb.of<{ [key: string]: number | string; [key: number]: number }>(),
  narrower: t.jsonb.of<{
    [key: string]: { id?: string }
    [key: `field_${string}`]: { id: string }
  }>(),
  prefixed: t.jsonb.of<{ id: string; [key: `field_${string}`]: string }>(),
  field: t.jsonb.of<{ field_id: "text"; [key: string]: string }>(),
  brandedField: t.jsonb.of<{
    field_id: "text"
    [key: `field_${string & { readonly brand: "Key" }}`]: string
  }>(),
  child: t.jsonb.of<{ a: { x?: string; child: { limit: number } } }>(),
  partial: t.jsonb.of<
    { data: unknown; note: string } | { data: { limit: number }; note: { text: string } }
  >(),
})

const fields = from(field)
const db = bindSchema(defineSchema({ field }), createDatabase({ driver: undefined as never }))

describe("set", () => {
  test("takes a key that every member of a union has, or a path of keys", () => {
    fields.select(field => ({
      limit: field.config.set(["settings", "limit"], 5),
      hint: field.config.set(["settings", "hint", "text"], "Pick one"),
      choice: field.config.set(["choices", 0], "Yes"),
      settings: field.config.get("settings").set("limit", 5),
      single: field.letters.set(["a"], 5),
    }))

    // @ts-expect-error Text fields have no choices.
    fields.where(field => field.config.set("choices", ["Yes"]).isNull())
    // @ts-expect-error No member has the key.
    fields.where(field => field.config.set("kinds", "text").isNull())
    // @ts-expect-error The settings have no such key.
    fields.where(field => field.config.set(["settings", "limits"], 5).isNull())
    // @ts-expect-error A string has no keys.
    fields.where(field => field.config.set(["kind", "length"], 5).isNull())
    // @ts-expect-error A path has a key.
    fields.where(field => field.config.set([], 5).isNull())
    // @ts-expect-error An array has indexes alone.
    fields.where(field => field.config.set(["choices", "0"], "Yes").isNull())
    // @ts-expect-error A number has no keys.
    fields.where(field => field.scalar.set("a", 5).isNull())
    // @ts-expect-error `json` has no `jsonb_set`.
    fields.where(field => field.plain.set(["settings", "limit"], 5).isNull())
  })

  test("takes a value that fits every member that has the key", () => {
    fields.where(field => field.value.set("a", "b").isNull())
    // @ts-expect-error The second member takes no number.
    fields.where(field => field.value.set("a", 1).isNull())
    // @ts-expect-error The first member takes no null.
    fields.where(field => field.value.set("a", null).isNull())
    // @ts-expect-error No kind fits both members.
    fields.where(field => field.config.set("kind", "choice").isNull())
    // @ts-expect-error The limit is a number.
    fields.where(field => field.config.set(["settings", "limit"], "5").isNull())
    // @ts-expect-error The hint has no such key.
    fields.where(field => field.config.set(["settings", "hint"], { text: "a", size: 1 }).isNull())
  })

  test("takes null where the shape has it, and no undefined", () => {
    fields.where(field => field.config.set(["settings", "hint"], null).isNull())
    // @ts-expect-error The limit is never null.
    fields.where(field => field.config.set(["settings", "limit"], null).isNull())
    // @ts-expect-error `remove` deletes a key.
    fields.where(field => field.config.set(["settings", "hint"], undefined).isNull())
    // @ts-expect-error Only a whole value is `jsonNull`.
    fields.where(field => field.config.set(["settings", "hint"], jsonNull).isNull())
  })

  test("rejects a SQL expression as a value", () => {
    // @ts-expect-error A value is plain.
    fields.where(field => field.config.set(["settings", "limit"], field.id).isNull())
    // @ts-expect-error A value is plain.
    fields.where(field => field.config.set(["settings", "limit"], sql`5`).isNull())
  })

  test("fits a key or a path that is one of several", () => {
    const letter = "a" as "a" | "b"
    fields.where(field => field.letters.set(letter, 1).isNull())
    const key = "limit" as "limit" | "multiple"
    // @ts-expect-error No value is both a number and a Boolean value.
    fields.where(field => field.config.set(["settings", key], 5).isNull())

    const isLeft = Math.random() > 0.5
    const path = isLeft ? (["left", "x"] as const) : (["right", "y"] as const)
    fields.where(field => field.sides.set(path, "a").isNull())
    // @ts-expect-error One of the paths takes a string.
    fields.where(field => field.sides.set(isLeft ? ["left", "x"] : ["right", "z"], 1).isNull())
    const broken = isLeft ? (["left", "x"] as const) : (["left", "x", "y"] as const)
    // @ts-expect-error One of the paths leads into a string.
    fields.where(field => field.sides.set(broken, "a").isNull())
  })

  test("checks every key that a step of the path may have", () => {
    const index = "0" as "0" | 1
    // @ts-expect-error PostgreSQL would take the string for the index of the first element, whose property is a number.
    fields.where(field => field.nested.set(["items", index, "x"], "a").isNull())

    const key = "kind" as string
    // @ts-expect-error The key may be `settings`, whose limit is a number.
    fields.where(field => field.variants.set([key, "limit"], "a").isNull())
    const branded = "a" as string & { readonly brand: "Key" }
    fields.where(field => field.counts.set(branded, 1).isNull())
    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.open.set(branded, "b").isNull())
    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.field.set(`field_${branded}`, "b").isNull())
    // @ts-expect-error Types do not tell for every such key that it differs from the declared one.
    fields.where(field => field.prefixed.set(`field_${key}`, "b").isNull())
    fields.where(field => field.prefixed.set("field_1", "b").isNull())
    // @ts-expect-error The key may be a number, whose value is one too.
    fields.where(field => field.signatures.set(key, "a").isNull())
    fields.where(field => field.signatures.set("a", "b").isNull())
    fields.where(field => field.signatures.set("1", 2).isNull())
    const child = "child" as "child" | "typo"
    // @ts-expect-error One of the keys leads nowhere.
    fields.where(field => field.child.set(["a", child, "limit"], 1).isNull())
    // @ts-expect-error A path without a declared shape does not hide the limit that is a number.
    fields.where(field => field.partial.set(["data", "limit"], "a").isNull())
    fields.where(field => field.partial.set(["data", "limit"], 5).isNull())
    fields.where(field => field.partial.set(["note", "text"], "a").isNull())
  })

  test("takes any path and JSON value of a value without a shape", () => {
    const path: string[] = ["a", "b"]
    fields.select(field => ({
      unknown: field.unknown.set(["a", 0, "b"], { c: [null] }),
      dynamic: field.unknown.set(path, null),
      any: field.any.set("a", 1),
      unmarked: field.unmarked.set("a", null),
      loose: field.loose.set(["a", "b"], null),
    }))
    // @ts-expect-error `remove` deletes a key.
    fields.where(field => field.unknown.set("a", undefined).isNull())
    // @ts-expect-error Types cannot follow the path.
    fields.where(field => field.config.set(path, 5).isNull())
  })

  test("takes the keys of records and the indexes of arrays and tuples", () => {
    const key = "a" as string
    fields.select(field => ({
      count: field.counts.set(key, 1),
      letter: field.letters.set("a", 1),
      position: field.positions.set("42", true),
      declared: field.open.set("id", "b"),
      other: field.open.set("note", "b"),
      last: field.tags.set([-1, "weight"], 2),
      name: field.pair.set([0, "name"], "b"),
      first: field.pair.set(0, { name: "b" }),
      head: field.spread.set(0, "b"),
      marked: field.marked.set("url", "/"),
    }))

    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.open.set(key, "b").isNull())
    // @ts-expect-error The tuple may lack the element.
    fields.where(field => field.pair.set(1, 5).isNull())
    // @ts-expect-error An index from the end may add an element.
    fields.where(field => field.pair.set(-1, { name: "b" }).isNull())
    // @ts-expect-error An array rejects a name, and an object takes an index for one.
    fields.where(field => field.mixed.set("p", "b").isNull())
    // @ts-expect-error The value may be an array or an object.
    fields.where(field => field.json.set("a", 1).isNull())
  })
})

describe("remove", () => {
  test("takes an optional key, a key of a record, and an index of an array", () => {
    const key = "a" as string
    fields.select(field => ({
      placeholder: field.config.remove("placeholder"),
      hint: field.config.remove(["settings", "hint"]),
      choice: field.config.remove(["choices", -1]),
      weight: field.tags.remove([0, "weight"]),
      count: field.counts.remove(key),
      url: field.marked.remove("url"),
      unknown: field.unknown.remove(["a", 0]),
      loose: field.loose.remove(["a", "b"]),
    }))

    // @ts-expect-error The key is required.
    fields.where(field => field.config.remove("kind").isNull())
    // @ts-expect-error The key is required.
    fields.where(field => field.config.remove(["settings", "limit"]).isNull())
    // @ts-expect-error The keys are required.
    fields.where(field => field.letters.remove("a").isNull())
    // @ts-expect-error No member has the key.
    fields.where(field => field.config.remove("placeholders").isNull())
    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.open.remove(key).isNull())
    const branded = "a" as string & { readonly brand: "Key" }
    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.open.remove(branded).isNull())
    // @ts-expect-error The key may be a declared one at runtime.
    fields.where(field => field.field.remove(`field_${branded}`).isNull())
    const required = "field_id" as "field_id" & { readonly brand: "Key" }
    // @ts-expect-error The key is a required one.
    fields.where(field => field.field.remove(required).isNull())
    // @ts-expect-error The key may be a declared one at runtime, although the signature is branded too.
    fields.where(field => field.brandedField.remove(`field_${branded}`).isNull())
    enum Key {
      Id = "id",
      Note = "note",
    }
    // @ts-expect-error The key is a required one.
    fields.where(field => field.open.remove(Key.Id).isNull())
    fields.where(field => field.open.remove(Key.Note).isNull())
    // @ts-expect-error The key may be a required one of the other member.
    fields.where(field => field.variants.remove(key).isNull())
    const index = "0" as "0" | 1
    // @ts-expect-error PostgreSQL would take the string for the index of the first element, whose property is required.
    fields.where(field => field.nested.remove(["items", index, "x"]).isNull())
    // @ts-expect-error The key may start with `field_`, whose property is required.
    fields.where(field => field.narrower.remove([key, "id"]).isNull())
    fields.where(field => field.narrower.remove(["a", "id"]).isNull())
    const letter = "x" as "x" | "typo"
    // @ts-expect-error One of the keys leads nowhere.
    fields.where(field => field.child.remove(["a", letter]).isNull())
    // @ts-expect-error A tuple keeps its elements.
    fields.where(field => field.pair.remove(1).isNull())
    // @ts-expect-error `json` has no `#-`.
    fields.where(field => field.plain.remove("placeholder").isNull())
  })
})

describe("the result", () => {
  test("has the type of the expression, and is NULL when it can be", () => {
    const query = fields.select(field => ({
      config: field.config.set(["settings", "limit"], 5),
      optional: field.optional.remove("placeholder"),
      settings: field.config.get("settings").set("limit", 5),
      fallback: coalesce(field.optional, { kind: "text" }).remove("placeholder"),
      kind: field.config.remove("placeholder").getText("kind"),
      param: param(t.jsonb.of<{ a: number }>(), { a: 1 }).set("a", 2),
      isNull: field.config.remove("placeholder").isNull(),
      equal: field.optional.remove("placeholder").eq({ kind: "text" }),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      config: FieldConfig
      optional: FieldConfig | null
      settings: { multiple: boolean; limit: number; hint?: { text: string } | null } | null
      fallback: FieldConfig
      kind: "text" | "choice" | null
      param: { a: number }
      isNull: boolean
      equal: boolean | null
    }>()
  })

  test("is the value of the column of an update", () => {
    db.field.find(1).update(field => ({
      config: field.config.set(["settings", "limit"], 5).remove("placeholder"),
      optional: field.optional.set(["settings", "limit"], 5),
      unknown: field.unknown.set("a", 1),
      marked: field.marked.remove("url"),
    }))
    // @ts-expect-error The value of the other column can be NULL.
    db.field.find(1).update(field => ({ config: field.optional.remove("placeholder") }))
  })
})

describe("a converted type", () => {
  const stored = t.jsonb.of<{ id: string; note?: string }>()
  const decode = (value: { id: string }) => ({ id: Number(value.id) })
  const encode = (value: { id: number }) => ({ id: String(value.id) })

  const converted = declareTable("converted", {
    id: t.integer.primaryKey(),
    once: stored.transform({ decode, encode }).nullable(),
    withNull: stored.nullable().transformWithNull({ decode, decodeNull: () => undefined }),
    added: defineType(stored)
      .withOperators({ set: jsonbOperators.set })
      .transform({ decode, encode }),
  })
  const convertedDb = bindSchema(
    defineSchema({ converted }),
    createDatabase({ driver: undefined as never }),
  )

  test("changes the stored JSON, and gives the converted value", () => {
    const query = from(converted).select(row => ({
      once: row.once.set("id", "1").remove("note"),
      withNull: row.withNull.set("note", "a"),
      added: row.added.set("id", "1"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      once: { id: number } | null
      withNull: { id: number } | undefined
      added: { id: number }
    }>()

    convertedDb.converted.find(1).update(row => ({
      once: row.once.set("id", "1"),
      withNull: row.withNull.remove("note"),
    }))
    // @ts-expect-error The stored property is a string.
    from(converted).where(row => row.once.set("id", 1).isNull())
    // @ts-expect-error The stored property is a string.
    from(converted).where(row => row.added.set("id", 1).isNull())
  })
})
