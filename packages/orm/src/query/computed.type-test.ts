import { describe, expectTypeOf, test } from "bun:test"

import type { Expression } from "../expression/expression"
import { coalesce } from "../expression/functions"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import type { AnyRowSource, AnyTable, Selectable } from "../table/table"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { ColumnRefs } from "./column-refs"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import type { QueryResult } from "./rows"
import type { SelectQuery } from "./select"
import { from } from "./select"
import type { SelectQueryState, StateOf } from "./state"

declare const flag: boolean

const delivery = declareTable("delivery", {
  id: t.integer.primaryKey(),
  city: t.text,
})
const event = declareTable(
  "event",
  {
    id: t.integer.primaryKey(),
    deliveryId: t.integer,
    details: t.jsonb.of<{ kind?: string }>(),
  },
  {
    computed: {
      kind: event =>
        sql(t.enum("event_kind", ["created", "sent"]).nullable())`${event.details} ->> 'kind'`,
      weight: event => sql(t.integer)`(${event.details} ->> 'weight')::integer`,
      note: event =>
        sql(
          t.text.nullable().transformWithNull({ decodeNull: () => 0 }),
        )`${event.details} ->> 'note'`,
      city: event => from(delivery).find(event.deliveryId).get("city"),
      deliveryCount: event => from(delivery).where({ id: event.deliveryId }).count(),
    },
  },
)
const schema = defineSchema({ delivery, event }).$relations({
  delivery: {
    events: many(event, { from: "id", to: "deliveryId" }),
  },
  event: {
    delivery: one(delivery, { from: "deliveryId", to: "id" }),
  },
})
const events = schema.event
const columns: Record<string, typeof t.text> = { name: t.text, toString: t.text }
const item = declareTable("item", columns, {
  computed: {
    count: () => sql(t.integer)`1`,
  },
})
const items = from(item)

type Kind = "created" | "sent"

type ResultOf<Q extends { readonly toSQL: unknown }> =
  Q extends SelectQuery<infer S> ? QueryResult<S> : never

describe("selections of computed columns", () => {
  test("have the values of their expressions, and those of a query without its row", () => {
    const query = events.select("id", "kind", "weight", "note", "city", "deliveryCount")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<
      {
        id: number
        kind: Kind | null
        weight: number
        note: string | number
        city: string | null
        deliveryCount: number
      }[]
    >()
    // @ts-expect-error An unknown key.
    events.select("kinds")
  })

  test('are left out by "*" and selected by a spread', () => {
    const all = events.select("*")
    const spread = from(event).select(event => ({ ...event }))

    expectTypeOf<ResultOf<typeof all>>().toEqualTypeOf<
      { id: number; deliveryId: number; details: { kind?: string } }[]
    >()
    expectTypeOf<keyof Selectable<typeof event>>().toEqualTypeOf<"id" | "deliveryId" | "details">()
    expectTypeOf<keyof ResultOf<typeof spread>[number]>().toEqualTypeOf<
      "id" | "deliveryId" | "details" | "kind" | "weight" | "note" | "city" | "deliveryCount"
    >()
  })

  test('are selected by keys beside "*"', () => {
    const query = events.select("*", "kind")
    const keyFirst = events.select("kind", "*")
    const withCallback = events.select("*", "kind", "weight", event => ({
      kind: event.weight,
    }))
    const chosen = events.select("*", ...(["kind"] as ("kind" | "weight")[]))
    const deleted = events.find(1).delete().select("*", "kind")
    const inserted = events
      .insert({ id: 1, deliveryId: 1, details: {} })
      .select("*", "kind", event => ({
        weight: event.weight,
      }))
    const rows = from(events.select("*", "weight")).where(event => event.weight.gt(1))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<
      { id: number; deliveryId: number; details: { kind?: string }; kind: Kind | null }[]
    >()
    expectTypeOf(keyFirst).toEqualTypeOf(query)
    expectTypeOf<ResultOf<typeof withCallback>>().toEqualTypeOf<
      { id: number; deliveryId: number; details: { kind?: string }; kind: number; weight: number }[]
    >()
    expectTypeOf<ResultOf<typeof chosen>>().toEqualTypeOf<
      {
        id: number
        deliveryId: number
        details: { kind?: string }
        kind?: Kind | null
        weight?: number
      }[]
    >()
    expectTypeOf<StateOf<typeof deleted>["result"]>().toEqualTypeOf<{
      id: number
      deliveryId: number
      details: { kind?: string }
      kind: Kind | null
    }>()
    expectTypeOf<StateOf<typeof inserted>["result"]>().toEqualTypeOf<{
      id: number
      deliveryId: number
      details: { kind?: string }
      kind: Kind | null
      weight: number
    }>()
    rows.select("details", "weight")
    events
      .groupBy("id")
      .select("*", "weight")
      .having((_event, selected) => selected.weight.gt(1))
    // @ts-expect-error An unknown key.
    events.select("*", "kinds")
  })

  test("keep their values and operators beside a string index signature", () => {
    const listed = items.select("name", "toString", "count")
    const all = items.select("*", "count")
    const key: string = "name"
    const dynamic = items.select(key)
    const deleted = items.all().delete().select("count", key)

    expectTypeOf<ResultOf<typeof listed>>().toEqualTypeOf<
      { name: string; toString: string; count: number }[]
    >()
    expectTypeOf<ResultOf<typeof all>[number]["count"]>().toEqualTypeOf<number>()
    expectTypeOf<ResultOf<typeof all>[number][string]>().toEqualTypeOf<
      string | number | undefined
    >()
    expectTypeOf<ResultOf<typeof dynamic>[number][string]>().toEqualTypeOf<
      string | number | undefined
    >()
    expectTypeOf<StateOf<typeof deleted>["result"]["count"]>().toEqualTypeOf<number>()
    items
      .groupBy("name", "toString", "count")
      .select("*", "count")
      .having((_item, selected) => selected.count.gt(0))
    from(listed).where(item => item.count.gt(0))
  })

  test("contribute their values to a single column read by a string key", () => {
    const key: string = "name"
    const value = items.get(key)
    const values = items.pluck(key)
    const smallest = items.min(key)
    const inserted = items.insert({ name: "x" }).get(key)
    const deleted = items.all().delete().pluck(key)

    expectTypeOf<StateOf<typeof value>["result"]>().toEqualTypeOf<string | number>()
    expectTypeOf<ResultOf<typeof values>>().toEqualTypeOf<(string | number)[]>()
    expectTypeOf<ResultOf<typeof smallest>>().toEqualTypeOf<string | number | null>()
    expectTypeOf<StateOf<typeof inserted>["result"]>().toEqualTypeOf<string | number>()
    expectTypeOf<StateOf<typeof deleted>["result"]>().toEqualTypeOf<string | number>()
    items.get("name").expr().ilike("a%")
    items.get("toString").expr().ilike("a%")
    items.get("count").expr().gt(1)
    // @ts-expect-error The key can name a number.
    value.expr().ilike("a%")
  })

  test("add only matching computed columns to a lookup by a template key", () => {
    type Key = `field_${string}`
    const columns: Record<Key, typeof t.text> = { field_name: t.text }
    const items = from(
      declareTable("item", columns, {
        computed: {
          field_count: () => sql(t.integer)`1`,
          active: () => sql(t.boolean)`true`,
        },
      }),
    )
    const key: Key = "field_name"
    const query = items.select("field_count", key)
    const values = items.pluck(key)
    type Row = ResultOf<typeof query>[number]

    expectTypeOf<Row["field_count"]>().toEqualTypeOf<number>()
    expectTypeOf<Row[Key]>().toEqualTypeOf<string | number | undefined>()
    expectTypeOf<ResultOf<typeof values>>().toEqualTypeOf<(string | number)[]>()
    items.get("field_name").expr().ilike("a%")
    query
      .groupBy("field_name", "field_count")
      .having((_item, selected) => selected.field_count.gt(0))
  })

  test('leave the columns of the database required in "*" beside a key chosen at runtime', () => {
    const storedKey = flag ? "id" : "deliveryId"
    const anyKey = flag ? "id" : "weight"
    const stored = events.select("*", storedKey)
    const mixed = events.select("*", anyKey)
    const withCallback = events.select("*", anyKey, event => ({
      kind: event.kind,
    }))
    const deleted = events.find(1).delete().select("*", anyKey)

    expectTypeOf(stored).toEqualTypeOf(events.select("*"))
    from(stored).select("id", "deliveryId")
    expectTypeOf<ResultOf<typeof mixed>>().toEqualTypeOf<
      { id: number; deliveryId: number; details: { kind?: string }; weight?: number }[]
    >()
    expectTypeOf<ResultOf<typeof withCallback>>().toEqualTypeOf<
      {
        id: number
        deliveryId: number
        details: { kind?: string }
        weight?: number
        kind: Kind | null
      }[]
    >()
    expectTypeOf<StateOf<typeof deleted>["result"]>().toEqualTypeOf<{
      id: number
      deliveryId: number
      details: { kind?: string }
      weight?: number
    }>()
  })

  test("are selected by keys before a callback, and replaced after them", () => {
    const query = events.select("id", "kind", event => ({
      weight: event.weight,
    }))
    const replaced = events.select("*", () => ({
      details: sql(t.text)`'x'`,
    }))
    const inserted = events.insert({ id: 1, deliveryId: 1, details: {} }).select("kind", event => ({
      kind: event.weight,
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<
      { id: number; kind: Kind | null; weight: number }[]
    >()
    expectTypeOf<ResultOf<typeof replaced>>().toEqualTypeOf<
      { id: number; deliveryId: number; details: string }[]
    >()
    expectTypeOf<StateOf<typeof inserted>["result"]>().toEqualTypeOf<{ kind: number }>()
  })

  test("are values of get, pluck, and the aggregate methods", () => {
    const kind = events.find(1).get("kind")
    const weights = events.pluck("weight")
    const largest = events.max("weight")

    expectTypeOf<StateOf<typeof kind>["result"]>().toEqualTypeOf<Kind | null>()
    expectTypeOf<ResultOf<typeof weights>>().toEqualTypeOf<number[]>()
    expectTypeOf<ResultOf<typeof largest>>().toEqualTypeOf<number | null>()
    events.sum("weight")
    events.countDistinct("kind")
  })

  test("are returned by mutations", () => {
    const deleted = events.find(1).delete().get("weight")
    const updated = events.where({ kind: "sent" }).update({ details: {} }).pluck("city")

    expectTypeOf<StateOf<typeof deleted>["result"]>().toEqualTypeOf<number>()
    expectTypeOf<StateOf<typeof updated>["result"]>().toEqualTypeOf<string | null>()
    // @ts-expect-error A mutation does not write a computed column.
    events.find(1).update({ kind: "sent" })
  })
})

describe("references to computed columns", () => {
  test("have the operators of their types", () => {
    events.where(event => event.kind.in(["created"])).orderBy(event => event.weight.add(1))
    // @ts-expect-error A value that the type does not have.
    events.where(event => event.kind.eq("lost"))
  })

  test("are given by relations, joins, and helpers", () => {
    const query = schema.delivery.select(delivery => ({
      weights: delivery.events.pluck("weight"),
    }))
    const withKind = defineHelper(event, query => query.select("kind"))
    const helped = events.use(withKind)
    const joined = from(delivery)
      .leftJoin({ event: from(event) }, delivery =>
        delivery.$joined.event.deliveryId.eq(delivery.id),
      )
      .select(({ $joined: { event } }) => ({
        weight: event.weight,
        note: event.note,
      }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ weights: number[] }[]>()
    expectTypeOf<ResultOf<typeof helped>>().toEqualTypeOf<{ kind: Kind | null }[]>()
    // A row without a match gives what the type reads `NULL` as.
    expectTypeOf<ResultOf<typeof joined>>().toEqualTypeOf<
      { weight: number | null; note: string | number }[]
    >()
  })
})

describe("conditions and keys of computed columns", () => {
  test("take the values of their types", () => {
    events.where({ kind: "sent", weight: 1, city: null }).whereDefined({ kind: undefined })
    events.where(event => matches(event, { kind: "sent" }))
    schema.delivery.where({ events: { kind: "sent" } })
    // @ts-expect-error A value that the type does not have.
    events.where({ kind: "lost" })
    // @ts-expect-error `null` of a column that is never `NULL`.
    events.where({ weight: null })
    // @ts-expect-error A value that the type of a column of the related table does not have.
    schema.delivery.where({ events: { kind: "lost" } })
  })

  test("sort, group, and choose distinct rows", () => {
    const sorted = events.select("id", "kind").orderBy("kind", { weight: "desc" })

    sorted.after({ kind: "sent" })
    events.groupBy("kind").having({ kind: "sent" }).select("kind")
    events.select("id", "kind").distinctOn("kind").orderBy("kind")
    // @ts-expect-error An unknown key.
    events.orderBy("kinds")
  })

  test("are no columns of a key or of a conflict", () => {
    // @ts-expect-error `findBy` takes a key of the table.
    events.findBy({ kind: "sent" })
    // @ts-expect-error `onConflict` takes a key of the table.
    events.insert({ id: 1, deliveryId: 1, details: {} }).onConflict("kind")
  })
})

describe("a choice of tables", () => {
  const draft = declareTable(
    "draft",
    {
      id: t.integer,
      kind: t.text,
      weight: t.text,
      title: t.text,
    },
    {
      computed: {
        titleLength: draft => sql(t.integer)`length(${draft.title})`,
      },
    },
  )
  const chosen = from(flag ? event : draft)

  test("has the keys of both, as columns or computed columns, with values that fit both", () => {
    const query = chosen.where({ id: 1, kind: "sent" }).select("id", "kind").orderBy("weight")

    expectTypeOf<ResultOf<typeof query>[number]["kind"]>().toEqualTypeOf<string | null>()
    // @ts-expect-error A value of a type of only one table.
    chosen.where({ weight: 1 })
    // @ts-expect-error A computed column of only one table.
    chosen.select("titleLength")
  })

  test("reads the named columns of each table under a shared string index", () => {
    const other = declareTable("other", columns, {
      computed: {
        active: () => sql(t.boolean)`true`,
      },
    })
    const query = from(flag ? item : other)
    const key: string = "count"
    const values = query.pluck(key)
    const counts = query.pluck("count")

    expectTypeOf<ResultOf<typeof values>>().toEqualTypeOf<(string | number | boolean)[]>()
    expectTypeOf<ResultOf<typeof counts>>().toEqualTypeOf<(string | number)[]>()
  })

  test("keeps the columns of each table in the references", () => {
    type Refs = ColumnRefs<typeof event | typeof draft>
    type KeysOf<R> = R extends unknown ? (keyof R)[] : never

    expectTypeOf<KeysOf<Refs>>().toEqualTypeOf<
      (keyof ColumnRefs<typeof event>)[] | (keyof ColumnRefs<typeof draft>)[]
    >()

    from(delivery)
      .join({ source: chosen }, () => sql(t.boolean)`true`)
      .select(({ $joined: { source } }) => ({ ...source }))
  })
})

test("a relation cannot have the name of a computed column", () => {
  defineSchema({ delivery, event }).$relations({
    event: {
      // @ts-expect-error The name of a computed column.
      kind: one(delivery, { from: "deliveryId", to: "id" }),
    },
  })
})

test("code that is generic over the table takes the keys of its columns", () => {
  function selectBy<T extends AnyTable, K extends keyof T["columns"] & string>(table: T, key: K) {
    return from(table).select(key)
  }

  function sortBy<T extends AnyRowSource, K extends keyof T["columns"] & string>(
    query: SelectQuery<SelectQueryState & { readonly table: T; readonly value: false }>,
    key: K,
  ) {
    return query.orderBy(key)
  }

  const query = selectBy(event, "id")
  expectTypeOf<StateOf<typeof query>["result"]>().toEqualTypeOf<{ id: number }>()
  sortBy(from(event), "id")
})

test("code that is generic over the table reads the columns that its constraint tells", () => {
  const base = {
    id: t.integer,
    city: t.text,
  }
  const table = declareTable("table", base)

  function whereId<T extends AnyTable & { readonly columns: typeof table.columns }>(source: T) {
    return from(source)
      .where(row => row.id.eq(42))
      .where(row => row.city.ilike("o%"))
  }

  whereId(table)
  whereId(
    declareTable("computed", base, {
      computed: {
        upperCity: row => sql(t.text)`upper(${row.city})`,
      },
    }),
  )
})

test("computed columns take any expression of the columns", () => {
  const table = declareTable(
    "item",
    {
      name: t.text.nullable(),
    },
    {
      computed: {
        nameOrNone: item => coalesce(item.name, "none"),
        hasName: item => item.name.isNotNull(),
        annotated: (item): Expression<string> => sql(t.text)`upper(${item.name})`,
      },
    },
  )
  const query = from(table).select("nameOrNone", "hasName", "annotated")

  expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<
    { nameOrNone: string; hasName: boolean; annotated: string }[]
  >()
})
