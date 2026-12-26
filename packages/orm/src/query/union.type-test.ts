import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, max } from "../expression/aggregates"
import { sql } from "../expression/sql"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import { fixed } from "./fixed"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import type { NotColumnFields, SourceQueryCheck } from "./query-source"
import type { AnySelectQuery, BindingOf } from "./select"
import { from } from "./select"
import type { StateOf } from "./state"
import type {
  NotColumnsOfUnion,
  NotOneBinding,
  NotRecordsInUnion,
  NotUnionKeys,
  UnionCheck,
} from "./union"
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
declare const otherFlag: boolean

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

describe("a union of queries with different fields", () => {
  const messages = db.message.select("id", "authorId", "content", "position", message => ({
    kind: fixed("message"),
    author: message.author.select("name"),
  }))
  const events = db.event.select("id", "authorId", "type", "position", () => ({
    kind: fixed("event"),
  }))
  const tagged = unionAll(messages, events)

  // Drizzle, Kysely, and Orchid ORM give all the records one type: contributing/comparison/queries.md#unions-of-queries.
  test("gives the records of each query, told apart by a fixed field", async () => {
    const rows = await tagged
    expectTypeOf(rows).toEqualTypeOf<
      (
        | {
            id: string
            authorId: string
            content: string
            position: number
            kind: "message"
            author: { name: string }
          }
        | {
            id: string
            authorId: string | null
            type: "created" | "closed"
            position: string
            kind: "event"
          }
      )[]
    >()
    const row = rows[0]!
    if (row.kind === "message") {
      expectTypeOf(row.author.name).toEqualTypeOf<string>()
    } else {
      expectTypeOf(row.type).toEqualTypeOf<"created" | "closed">()
      // @ts-expect-error A field of the other query.
      void row.author
    }
    expectTypeOf(
      await tagged.map(item => (item.kind === "message" ? item.position : item.type)),
    ).toEqualTypeOf<(number | "created" | "closed")[]>()
  })

  test("reads only the common columns", () => {
    tagged
      .where({ authorId: null })
      .where(row => row.id.gt("a"))
      .orderBy({ authorId: "desc" }, row => row.id)
      .after({ authorId: null, id: "a" })
      .limit(50)
    // @ts-expect-error A field of one query.
    tagged.where({ content: "a" })
    // @ts-expect-error A field of different types.
    tagged.where({ position: 1 })
    // @ts-expect-error A fixed field.
    tagged.where(row => row.kind.eq("event"))
    // @ts-expect-error Nested rows of one query.
    tagged.orderBy("author")
    // @ts-expect-error A fixed field.
    tagged.groupBy("kind")
    // @ts-expect-error A field of different types.
    tagged.orderBy("id").after({ id: "a", position: 1 })
    // @ts-expect-error A field of one query.
    tagged.clearSelect().select("content")
  })

  test("adds fields to the records of each query, and replaces and drops them", async () => {
    const [row] = await tagged.select(item => ({
      sender: db.user.where(user => user.id.eq(item.authorId)).select("name"),
      position: item.id,
    }))
    expectTypeOf(row!.sender).toEqualTypeOf<{ name: string }[]>()
    expectTypeOf(row!.position).toEqualTypeOf<string>()
    if (row!.kind === "event") {
      expectTypeOf(row!.type).toEqualTypeOf<"created" | "closed">()
    }
    expectTypeOf(await tagged.clearSelect().select("id", "authorId")).toEqualTypeOf<
      { id: string; authorId: string | null }[]
    >()
    expectTypeOf(await tagged.pluck("id")).toEqualTypeOf<string[]>()
    expectTypeOf(await tagged.count()).toEqualTypeOf<number>()
  })

  test("keeps the operators that the types of a common column share", async () => {
    const extended = t.integer.withOperators({
      isPositive: self => self.gt(0),
      isMultiple: (self, of: number) => self.mod(of).eq(0),
    })
    const other = t.integer.withOperators({
      isMultiple: (self, of: string) => self.mod(Number(of)).eq(0),
    })
    const positions = db.message.select("id", "position")
    const checked = db.message.select("id", () => ({
      position: sql(extended)`1`,
    }))
    for (const query of [unionAll(positions, checked), unionAll(checked, positions)]) {
      expectTypeOf((await query)[0]!.position).toEqualTypeOf<number>()
      query.where({ position: 1 }).orderBy("position").after({ position: 1 })
      query.where(row => row.position.gt(0))
      // @ts-expect-error An operator of only one of the types.
      query.where(row => row.position.isPositive())
    }

    const differing = unionAll(
      checked,
      db.message.select("id", () => ({
        position: sql(other)`1`,
      })),
    )
    differing.where(row => row.position.gt(0))
    // @ts-expect-error An operator whose operands differ.
    differing.where(row => row.position.isMultiple(2))
  })

  test("keeps a shared operator with a union type and one with a numeric name", () => {
    const { eq, ne } = t.integer.operators
    const compared = t.integer.withOperators({ compare: flag ? eq : ne, 0: ne })
    const extended = compared.withOperators({ isPositive: self => self.gt(0) })
    const query = unionAll(
      db.message.select("id", () => ({
        position: sql(compared)`1`,
      })),
      db.message.select("id", () => ({
        position: sql(extended)`1`,
      })),
    )
    query.where(row => row.position.compare(1))
    query.where(row => row.position[0](1))
  })

  test("rejects a value that the replaced eq of only one of the types does not take", () => {
    const mapped = t.text.nullable().transformWithNull({ decodeNull: () => "none" })
    const mappedEq = mapped.withOperators({
      eq: (self, value: string) => self.eq(value.toLowerCase()),
    })
    const query = unionAll(
      db.message.select("id", () => ({
        text: sql(mapped)`NULL`,
      })),
      db.message.select("id", () => ({
        text: sql(mappedEq)`NULL`,
      })),
    )
    query.orderBy("text")
    // @ts-expect-error The eq of one of the types does not take null.
    query.where({ text: null })
    // @ts-expect-error The eq of one of the types does not take null.
    query.where(row => matches(row, { text: null }))
  })

  test("takes a field for a column whose type of() narrows in one query", () => {
    const kinds = db.message.select("id", () => ({
      kind: sql(t.text.of<"a" | "b">())`'a'`,
    }))
    const contents = db.message.select("id", row => ({
      kind: row.content,
    }))
    for (const query of [unionAll(kinds, contents), unionAll(contents, kinds)]) {
      query.where({ kind: "c" }).orderBy("kind").after({ kind: "c" })
      query.where(row => row.kind.eq("c"))
      query.groupBy("id", "kind").having((_, row) => row.kind.eq("c"))
      from(query).where(row => row.kind.eq("c"))
    }
  })

  test("checks the boundary of a field that replaces another by a condition", () => {
    const query = tagged
      .select(row => ({
        ...(flag ? { kind: row.id } : undefined),
      }))
      .orderBy((row, selected) => (flag ? [selected.kind, row.id] : row.id))
    query.after({ kind: "a", id: "a" })
    // @ts-expect-error A value of another type.
    query.after({ kind: 1, id: "a" })
    // @ts-expect-error A value of another type.
    query.before({ kind: {}, id: "a" })
  })

  test("checks the boundary of a field that only one of two chosen queries replaces", () => {
    const replaced = tagged
      .select(row => ({
        kind: row.id,
      }))
      .orderBy("kind", "id")
    const query = flag ? replaced : tagged.orderBy("id")
    query.after({ kind: "a", id: "a" })
    query.before({ kind: "a", id: "a" })
    // @ts-expect-error A value of another type.
    query.after({ kind: 1, id: "a" })
    const values = { kind: 1, id: "a" }
    // @ts-expect-error A value of another type.
    query.before(values)
  })

  test("nests its rows in a field", async () => {
    const [row] = await db.user.select(user => ({
      feed: unionAll(
        messages.where({ authorId: user.id }),
        events.where({ authorId: user.id }),
      ).limit(3),
    }))
    expectTypeOf(row!.feed[0]!.kind).toEqualTypeOf<"message" | "event">()
  })

  test("accepts queries without a common column, and fields that only some records have", async () => {
    expectTypeOf(
      await unionAll(db.message.select("content"), db.event.select("type")),
    ).toEqualTypeOf<({ content: string } | { type: "created" | "closed" })[]>()
    expectTypeOf(
      await unionAll(db.message.select("id"), db.event.select("id", "sentAt")),
    ).toEqualTypeOf<({ id: string } | { id: string; sentAt: string })[]>()
    const chosen = unionAll(
      db.message.select("id", row => ({
        value: flag ? row.content : row.position,
      })),
    )
    expectTypeOf(await chosen).toEqualTypeOf<{ id: string; value: string | number }[]>()
    chosen.where({ id: "a" })
    // @ts-expect-error A string or a number.
    chosen.where({ value: "a" })
    const either = db.message.select(row => {
      const byId = { id: row.id }
      const byTime = { sentAt: row.sentAt }
      return flag ? byId : byTime
    })
    expectTypeOf(await unionAll(either)).toEqualTypeOf<({ id: string } | { sentAt: string })[]>()
    const optional = db.message.select("id", row => ({
      ...(flag ? { content: row.content } : undefined),
    }))
    expectTypeOf(await unionAll(optional, db.event.select("id"))).toEqualTypeOf<
      ({ id: string; content?: string } | { id: string })[]
    >()
  })
})

describe("a union without a common column", () => {
  const query = unionAll(db.message.select("content"), db.event.select("type"))

  test("sorts and filters by a callback, and takes an empty object", () => {
    query
      .select(() => ({
        one: sql(t.integer)`1`,
      }))
      .orderBy("one", (_, row) => row.one)
      .where(() => sql(t.boolean)`TRUE`)
    query.orderBy({}).where({}).whereDefined({})
  })

  test("rejects any key and any other value", () => {
    const values = { content: "a" }
    const directions = { content: "desc" as const }
    // @ts-expect-error A field of one query.
    query.orderBy("content")
    // @ts-expect-error A field of one query.
    query.orderBy({ content: "desc" })
    // @ts-expect-error A field of one query.
    query.orderBy(directions)
    // @ts-expect-error Not a key.
    query.orderBy(1)
    // @ts-expect-error A field of one query.
    query.where({ content: "a" })
    // @ts-expect-error A field of one query.
    query.where(values)
    // @ts-expect-error Not a condition.
    query.where("content")
    // @ts-expect-error A field of one query.
    query.whereDefined({ content: "a" })
    // @ts-expect-error A field of one query.
    query.whereDefined(values)
  })
})

describe("unionAll rejects", () => {
  test("the fields of another union that are not its columns", () => {
    const fields = unionAll(db.message.select("id", "content"), db.event.select("id"))
    // @ts-expect-error A field that one query of the union lacks.
    unionAll(fields)
    // @ts-expect-error A field that one query of the union lacks.
    from(fields)
    unionAll(fields.clearSelect().select("id"), db.event.select("id"))
    const replaced = fields.select(row => ({
      content: row.id,
    }))
    unionAll(replaced)
    from(replaced)
  })

  test("the fields of another union that a condition may leave in place", () => {
    const kinds = unionAll(
      db.message.select("id", () => ({
        kind: fixed("message"),
      })),
      db.event.select("id", "type", () => ({
        kind: fixed("event"),
      })),
    )
    const replacedKind = kinds.clearSelect().select("id", row => ({
      ...(flag ? { kind: row.id } : undefined),
    }))
    unionAll(replacedKind)
    const maybeReplaced = kinds.select(row => ({
      type: row.id,
      ...(flag ? { kind: row.id } : undefined),
    }))
    // @ts-expect-error The field of the queries stays without the flag.
    unionAll(maybeReplaced)
    // @ts-expect-error The field of the queries stays without the flag.
    from(maybeReplaced)
    const maybeReplacedType = kinds.select(row => ({
      kind: row.id,
      ...(flag ? { type: row.id } : undefined),
    }))
    // @ts-expect-error The field of one of the queries stays without the flag.
    unionAll(maybeReplacedType)
    const maybeFixed = kinds.clearSelect().select("id")
    unionAll(maybeFixed)
    const maybeFixedKind = kinds.select(row => ({
      type: row.id,
      ...(flag ? { kind: fixed("other") } : undefined),
    }))
    // @ts-expect-error The field of the queries stays without the flag.
    unionAll(maybeFixedKind)
    const keys: "content"[] = otherFlag ? ["content"] : []
    const maybeSelected = unionAll(db.message.select("id", ...keys), db.event.select("id")).select(
      row => ({
        ...(flag ? { content: row.id } : undefined),
      }),
    )
    // @ts-expect-error The field that a query has with the other flag stays without this one.
    unionAll(maybeSelected)
  })

  test("keys that a source cannot have", () => {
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

  test("a query that selects no field by a condition", () => {
    // The annotation keeps both the empty and the other selection in the type.
    const maybeEmpty = db.message.select((row): { id: typeof row.id } | {} =>
      flag ? { id: row.id } : {},
    )
    // @ts-expect-error A query without fields.
    unionAll(maybeEmpty)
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
    const reserved = db.message.select(message => ({
      $id: message.id,
    }))
    const varying = unionAll(db.message.select("id", "content"), db.event.select("id"))
    const onlyVarying = unionAll(db.message.select("content"), db.event.select("type"))
    expectTypeOf<Check<typeof ids | typeof values>>().toEqualTypeOf<NotRecordsInUnion>()
    expectTypeOf<Check<typeof ids | typeof db.event>>().toEqualTypeOf<NotRecordsInUnion>()
    expectTypeOf<Check<typeof ids, QueryBinding>>().toEqualTypeOf<NotOneBinding>()
    expectTypeOf<Check<typeof ids | typeof reserved>>().toEqualTypeOf<NotUnionKeys<"$id">>()
    expectTypeOf<Check<typeof ids | typeof varying>>().toEqualTypeOf<NotColumnsOfUnion<"content">>()
    expectTypeOf<Check<typeof onlyVarying>>().toEqualTypeOf<NotColumnsOfUnion<"content" | "type">>()
    expectTypeOf<
      Check<ReturnType<typeof onlyVarying.clearSelect>>
    >().toEqualTypeOf<NotRecordsInUnion>()
    expectTypeOf<SourceQueryCheck<StateOf<typeof onlyVarying>>>().toEqualTypeOf<
      NotColumnFields<"content" | "type">
    >()
    expectTypeOf<Check<typeof ids>>().toEqualTypeOf<unknown>()
  })
})
