import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import type { DbOf } from "../execution/db"
import { bindSchema } from "../execution/db"
import { avg, count, every, max, min, some, stringAgg, sum } from "../expression/aggregates"
import type { AnyExpression, Expression, TypedExpression } from "../expression/expression"
import type { Operand } from "../expression/operators/comparison"
import { and } from "../expression/predicates"
import { param, sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import type { AnyDeclaredSource, Table } from "../table/table"
import { declareRows, declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import type { ColumnRefs } from "./column-refs"
import { cte } from "./cte"
import { fixed } from "./fixed"
import { defineHelper } from "./helper"
import { desc, orderBy } from "./order"
import type { QueryResult } from "./rows"
import type { AnySelectQuery, BoundSelectQuery, ResultOf, SelectQuery } from "./select"
import { from } from "./select"
import type { Selection } from "./selection"
import type {
  EmptyRecord,
  FoundKey,
  InitialQueryState,
  QueryStateOf,
  RecordListQueryState,
  SingletonQueryState,
  StateOf,
} from "./state"
import type { InsertValues, UpsertValues } from "./values"

declare const flag: boolean

const post = declareTable("post", {
  id: t.uuid,
  title: t.text,
  hint: t.text.nullable(),
})

const db = bindSchema(
  defineSchema({ post }),
  createDatabase({ driver: createRecordingDriver().driver }),
)

/** State of a query over posts of any result. */
interface AnyResultState extends InitialQueryState<typeof post> {
  // oxlint-disable-next-line typescript/no-explicit-any -- a query of any result
  readonly result: any
}

/** Result of executing query `Q`. */
type Executed<Q extends AnySelectQuery> = QueryResult<StateOf<Q>>

describe("from", () => {
  test("takes the declaration of a table or a view of a type parameter", () => {
    const list = <T extends AnyDeclaredSource<false>>(table: T) => from(table)
    const start = <T extends AnyDeclaredSource>(table: T) => from(table).table

    expectTypeOf(list(post)).toEqualTypeOf<SelectQuery<InitialQueryState<typeof post>>>()
    expectTypeOf(start(post)).toEqualTypeOf<typeof post>()
    // @ts-expect-error The rows of a query are no declaration.
    start(from(from(post).select("id")).table)
  })

  test("takes no rows of declareRows", () => {
    const rows = declareRows({
      id: t.uuid,
    })

    // @ts-expect-error Declared rows are not a table.
    from(rows)
  })
})

describe("none", () => {
  test("keeps the state of a query, also of a union of queries", () => {
    const query = flag ? db.post.select("id") : db.post.select("id").take()

    expectTypeOf(query.none()).toEqualTypeOf(query)
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<{ id: string } | { id: string }[]>()
  })
})

describe("select", () => {
  test("types fields by the values of the selected expressions", () => {
    const query = from(post).select(columns => ({
      heading: columns.title,
      hint: columns.hint,
      isDraft: columns.title.ilike("draft%"),
      hasHint: columns.hint.isNull(),
      upper: sql(t.text)`upper(${columns.title})`,
      length: sql(t.integer)`length(${columns.title})`,
      limit: param(t.integer, 10),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      heading: string
      hint: string | null
      isDraft: boolean
      hasHint: boolean
      upper: string
      length: number
      limit: number
    }>()
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<ResultOf<typeof query>[]>()
  })

  test("adds fields to the fields selected earlier", () => {
    const query = from(post)
      .select("id")
      .select(columns => ({
        heading: columns.title,
      }))
      .select("hint")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      id: string
      heading: string
      hint: string | null
    }>()

    const all = from(post)
      .select(columns => ({
        heading: columns.title,
      }))
      .select("*")
    expectTypeOf<ResultOf<typeof all>>().toEqualTypeOf<{
      heading: string
      id: string
      title: string
      hint: string | null
    }>()
  })

  test("adds no field without keys", () => {
    const query = from(post).select("id").select()

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string }>()
    expectTypeOf(db.post.select()).resolves.toEqualTypeOf<EmptyRecord[]>()
  })

  test("requires only column keys guaranteed by the arguments", () => {
    const key = flag ? "id" : "hint"
    const keys: (typeof key)[] = []
    const columns = ["id", "hint"] as const
    expectTypeOf(db.post.select(...columns)).resolves.toEqualTypeOf<
      { id: string; hint: string | null }[]
    >()
    expectTypeOf(db.post.select(key)).resolves.toEqualTypeOf<
      { id?: string; hint?: string | null }[]
    >()
    expectTypeOf(db.post.select(...keys)).resolves.toEqualTypeOf<
      { id?: string; hint?: string | null }[]
    >()
    expectTypeOf(db.post.select("id", key)).resolves.toEqualTypeOf<
      { id: string; hint?: string | null }[]
    >()
    expectTypeOf(db.post.select("id", ...keys)).resolves.toEqualTypeOf<
      { id: string; hint?: string | null }[]
    >()
    expectTypeOf(db.post.select(...keys, "id")).resolves.toEqualTypeOf<
      { id: string; hint?: string | null }[]
    >()

    const alternatives = flag ? (["id"] as const) : (["hint"] as const)
    expectTypeOf(db.post.select(...alternatives)).resolves.toEqualTypeOf<
      ({ id: string } | { hint: string | null })[]
    >()
  })

  test("takes column keys or * before a callback as calls of select one after another", () => {
    const key = flag ? "id" : "hint"
    const keys: readonly (typeof key)[] = []
    const listed = db.post.select("title").select("id", "hint", columns => ({
      title: columns.title.length(),
      posts: from(post).select("id", () => ({
        source: fixed("post"),
      })),
    }))
    expectTypeOf(listed).resolves.toEqualTypeOf<
      {
        title: number
        id: string
        hint: string | null
        posts: { id: string; source: "post" }[]
      }[]
    >()
    expectTypeOf(listed).toEqualTypeOf(
      db.post
        .select("title")
        .select("id", "hint")
        .select(columns => ({
          title: columns.title.length(),
          posts: from(post)
            .select("id")
            .select(() => ({
              source: fixed("post"),
            })),
        })),
    )
    expectTypeOf(
      db.post.select("*", columns => ({
        title: columns.title.length(),
      })),
    ).toEqualTypeOf(
      db.post.select("*").select(columns => ({
        title: columns.title.length(),
      })),
    )
    expectTypeOf(
      db.post.select(key, ...keys, "title", columns => ({
        heading: columns.title,
      })),
    ).toEqualTypeOf(
      db.post.select(key, ...keys, "title").select(columns => ({
        heading: columns.title,
      })),
    )
    expectTypeOf(
      db.post.select("title", columns => ({
        heading: columns.title,
        ...(flag ? { title: columns.title.length() } : {}),
      })),
    ).toEqualTypeOf(
      db.post.select("title").select(columns => ({
        heading: columns.title,
        ...(flag ? { title: columns.title.length() } : {}),
      })),
    )
  })

  test("types the fields of a generic callback after column keys or * by the columns of the table", () => {
    const hintAsId = <T>(columns: { hint: T }) => ({
      id: columns.hint,
    })
    const query = db.post.select("id", hintAsId)
    const all = db.post.select("*", hintAsId)

    expectTypeOf(query).toEqualTypeOf(db.post.select("id").select(hintAsId))
    expectTypeOf(all).toEqualTypeOf(db.post.select("*").select(hintAsId))
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string | null }>()
  })

  test("rejects alternatives of the arguments with a callback", () => {
    const lists = flag ? ([] as const) : (["id", "hint"] as const)
    const fixedTitle = () => ({
      title: fixed(1),
    })
    const fixedHint = () => ({
      hint: fixed(1),
    })
    const deletion = db.post.all().delete()

    // @ts-expect-error The last argument may be a key or a callback.
    db.post.select("id", flag ? "title" : fixedTitle)
    // @ts-expect-error The callback may be one of two.
    db.post.select("id", flag ? fixedHint : fixedTitle)
    // @ts-expect-error The keys may be one of two lists.
    db.post.select(...lists, fixedTitle)
    // @ts-expect-error The last argument may be a key or a callback.
    deletion.select("id", flag ? "title" : fixedTitle)
  })

  test("takes column keys before a callback in a query of groups", () => {
    const groups = db.post.groupBy("title").select("title", columns => ({
      total: count(),
      first: min(columns.hint),
    }))

    expectTypeOf(groups).toEqualTypeOf(
      db.post
        .groupBy("title")
        .select("title")
        .select(columns => ({
          total: count(),
          first: min(columns.hint),
        })),
    )
    groups.having((_columns, selected) => selected.total.gt(1))
  })

  test("rejects an unknown column key before a callback, and a callback before other arguments", () => {
    // @ts-expect-error The table has no such column.
    db.post.select("missing", columns => ({ heading: columns.title }))
    // @ts-expect-error A callback comes last.
    db.post.select((columns: ColumnRefs<typeof post>) => ({ heading: columns.title }), "id")
  })

  test("keeps a listed field readable beside a key of a type parameter", () => {
    const selectWith = <K extends "title" | "hint">(key: K) => {
      const query = db.post.select("id", key)
      return (row: StateOf<typeof query>["result"]) => row.id
    }

    expectTypeOf(selectWith("title")).returns.toEqualTypeOf<string | undefined>()
  })

  test("keeps a listed field readable over a table of a type parameter", () => {
    const selectFrom = <T extends typeof post>(table: T) => {
      const query = from(table).select("id")
      return (row: StateOf<typeof query>["result"]) => row.id
    }

    expectTypeOf(selectFrom(post)).returns.toEqualTypeOf<string>()
  })

  test("keeps a listed field readable after another selection in generic code", () => {
    const selectWith = <K extends "title" | "hint">(key: K) => {
      const query = db.post.select("id", key).select("title")
      return (row: StateOf<typeof query>["result"]) => row.id
    }
    const selectList = <Keys extends readonly ("title" | "hint")[]>(...keys: Keys) => {
      const query = db.post.select("id").select(...keys)
      return (row: StateOf<typeof query>["result"]) => row.id
    }
    const selectFrom = <T extends typeof post>(table: T) => {
      const query = from(table).select("id").select("title")
      return (row: StateOf<typeof query>["result"]) => row.id
    }

    expectTypeOf(selectWith("hint")).returns.toEqualTypeOf<string | undefined>()
    expectTypeOf(selectList("title", "hint")).returns.toEqualTypeOf<string>()
    expectTypeOf(selectFrom(post)).returns.toEqualTypeOf<string>()
  })

  test('takes "*" at any place among column keys, as calls one after another', () => {
    const length = (columns: ColumnRefs<typeof post>) => ({
      length: columns.title.length(),
    })

    expectTypeOf(db.post.select("*", "id")).toEqualTypeOf(db.post.select("*"))
    expectTypeOf(db.post.select("id", "*")).toEqualTypeOf(db.post.select("*"))
    expectTypeOf(db.post.select("*", "id", length)).toEqualTypeOf(db.post.select("*", length))
    expectTypeOf(db.post.select("id", "*", length)).toEqualTypeOf(db.post.select("*", length))
  })

  test('makes fields optional when only an argument that may be "*" selects them', () => {
    const allOrId = flag ? "*" : "id"
    const chosen = db.post.select(allOrId, "title")
    const withCallback = db.post.select("title", allOrId, () => ({
      one: sql(t.integer)`1`,
    }))
    const list = db.post.select(...([] as ("*" | "id")[]))

    expectTypeOf<Executed<typeof chosen>>().toEqualTypeOf<
      { id?: string; title: string; hint?: string | null }[]
    >()
    expectTypeOf<Executed<typeof withCallback>>().toEqualTypeOf<
      { id?: string; title: string; hint?: string | null; one: number }[]
    >()
    expectTypeOf<Executed<typeof list>>().toEqualTypeOf<
      { id?: string; title?: string; hint?: string | null }[]
    >()
  })

  test('takes "*" for all columns over a query with a field of this key', () => {
    const inner = from(post).select("id", "title", columns => ({
      "*": columns.title.length(),
    }))
    const replaced = () => ({
      title: sql(t.integer)`1`,
    })
    const rows = from(inner).select(replaced).select("id", "*")
    const ofCte = from(cte(inner)).select(replaced).select("id", "*")
    const beforeCallback = from(inner).select("id", "*", columns => ({
      length: columns["*"],
    }))

    expectTypeOf<ResultOf<typeof rows>>().toEqualTypeOf<{
      id: string
      title: string
      "*": number
    }>()
    expectTypeOf<ResultOf<typeof ofCte>>().toEqualTypeOf<ResultOf<typeof rows>>()
    expectTypeOf<ResultOf<typeof beforeCallback>>().toEqualTypeOf<{
      id: string
      title: string
      "*": number
      length: number
    }>()
  })

  test('rejects an unknown key beside "*", and a last argument that may be a key or a callback', () => {
    // @ts-expect-error The table has no such column.
    db.post.select("*", "missing")
    // @ts-expect-error The table has no such column.
    db.post.select("missing", "*")
    // @ts-expect-error The table has no such column.
    db.post.select("*", "missing", columns => ({ heading: columns.title }))
    // @ts-expect-error The last argument may be a key or a callback.
    db.post.select("*", flag ? "title" : () => ({ one: sql(t.integer)`1` }))
  })

  test("reports a wrong field of a callback alone at the field", () => {
    db.post.select(columns => ({
      heading: columns.title,
      // @ts-expect-error A field must be an expression, a query, or a fixed field.
      one: 1,
    }))
  })

  test("requires selected columns whose keys name Object methods", () => {
    const entries = from(
      declareTable("entry", {
        id: t.integer,
        toString: t.integer,
        valueOf: t.text,
      }),
    )
    const listed = entries.select("toString", "id")
    expectTypeOf<ResultOf<typeof listed>>().toEqualTypeOf<{ toString: number; id: number }>()
    const chained = entries.select("toString").select("valueOf")
    expectTypeOf<ResultOf<typeof chained>>().toEqualTypeOf<{ toString: number; valueOf: string }>()
    chained.orderBy((_columns, fields) => fields.toString)
    chained.groupBy("id").having((_columns, fields) => fields.valueOf.ilike("draft%"))
  })

  test("makes references to dynamically selected fields optional", () => {
    const keys: ("id" | "hint")[] = []
    const query = db.post.select(...keys)
    // @ts-expect-error The reference may be absent.
    query.orderBy((_columns, selected) => selected.id)
    // @ts-expect-error The reference may be absent.
    query.groupBy("id").having((_columns, selected) => selected.id.eq("id"))
    // @ts-expect-error The projection is an optional group key.
    query.groupBy((_columns, selected) => selected.id)
    // @ts-expect-error The projection is an optional distinct key.
    query.distinctOn((_columns, selected) => selected.id)
    query.orderBy((columns, selected) => selected.id ?? columns.title)
    query.groupBy("id").having((columns, selected) => (selected.id ?? columns.id).eq("id"))
  })

  test("accepts any selection on a query of any result", () => {
    const query: SelectQuery<AnyResultState> = from(post).select("id")
    query.select(() => ({
      id: sql(t.text)`'id'`,
    }))
    const chained = query.select("id").select("title")
    expectTypeOf<ResultOf<typeof chained>>().toBeAny()
  })

  test("replaces the types of selected fields and keeps the other fields", () => {
    const query = from(post).select("id", "id", "hint")
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; hint: string | null }>()

    const replaced = query.select(() => ({
      id: sql(t.integer)`1`,
    }))
    expectTypeOf<ResultOf<typeof replaced>>().toEqualTypeOf<{ id: number; hint: string | null }>()
    const column = replaced.select("id")
    expectTypeOf<ResultOf<typeof column>>().toEqualTypeOf<{ id: string; hint: string | null }>()
    const all = replaced.select("*")
    expectTypeOf<ResultOf<typeof all>>().toEqualTypeOf<{
      id: string
      title: string
      hint: string | null
    }>()
    const bound = db.post.select("id").select(() => ({
      id: sql(t.integer)`1`,
    }))
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<{ id: number }[]>()

    // @ts-expect-error A type argument cannot narrow the columns of `*`.
    from(post).select<"*", "id">("*")
  })

  // Orchid ORM typed a key that a relation value and a column share as their intersection: https://github.com/romeerez/orchid-orm/issues/790
  test("keeps filters and get on the column under the key of a field of a nested query", () => {
    const query = from(post).select(() => ({
      title: from(post).count(),
    }))
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ title: number }>()

    query.where({ title: "First" })
    // @ts-expect-error A filter takes the values of the column under the key of a selected field.
    query.where({ title: 1 })
    const title = query.get("title")
    expectTypeOf<Executed<typeof title>>().toEqualTypeOf<string>()
  })

  test("selects a field that a branch may have selected", () => {
    const pick = (withTitle: boolean) =>
      withTitle ? from(post).select("id", "title") : from(post).select("id")
    const query = pick(true).select("title")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; title: string }>()
  })

  test("replaces numeric and string spellings of the same field", () => {
    const query = from(post)
      .select(columns => ({
        0: columns.id,
      }))
      .select(() => ({
        "0": sql(t.integer)`1`,
      }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ "0": number }>()
  })

  test("keeps the previous value when a dynamic selection omits its key", () => {
    const keys: ("id" | "hint")[] = []
    const previous = db.post.select(() => ({
      id: sql(t.integer)`1`,
    }))
    expectTypeOf(previous.select(...keys)).resolves.toEqualTypeOf<
      {
        id: number | string | undefined
        hint?: string | null
      }[]
    >()
    expectTypeOf(previous.select(...keys).select("id")).resolves.toEqualTypeOf<
      { id: string; hint?: string | null }[]
    >()
  })

  test("keeps the previous field when an optional selection is absent", () => {
    const fields: { id?: TypedExpression<number> } = {}
    const query = from(post)
      .select("id")
      .select(() => fields)

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string | number | undefined }>()
  })

  test("keeps undefined returned by the decoder of an optional replacement", () => {
    const missing = t.text.transform({ decode: () => undefined })
    const fields: { id?: TypedExpression<undefined> } = { id: sql(missing)`1` }
    const query = from(post)
      .select("id")
      .select(() => fields)

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string | undefined }>()
  })

  test("accepts only expressions with types under string keys", () => {
    // The callbacks return a `Selection`, so that the errors are reported at the fields rather than at the calls.
    from(post).select((): Selection => ({
      // @ts-expect-error A selected field is an expression.
      id: "id",
    }))
    from(post).select((columns): Selection => ({
      // @ts-expect-error A selected expression has a type to decode its values.
      length: sql`length(${columns.title})`,
    }))
    const key = Symbol("id")
    from(post).select((columns): Selection => ({
      // @ts-expect-error A selected field has a string key.
      [key]: columns.id,
    }))
  })
})

describe("select with open column keys", () => {
  const definitions: Record<string, typeof t.text> = { title: t.text, name: t.text }
  const posts = from(declareTable("post", definitions))
  const key: string = "title"
  const length = { title: sql(t.integer)`1` }

  test("requires only the explicit column name beside a string key", () => {
    const query = posts.select("name", key)
    type Row = ResultOf<typeof query>
    expectTypeOf<Row["name"]>().toEqualTypeOf<string>()
    expectTypeOf<Row[string]>().toEqualTypeOf<string | undefined>()
    query.orderBy((_columns, selected) => {
      expectTypeOf<(typeof selected)[string]>().toEqualTypeOf<
        AnyExpression<string | undefined> | undefined
      >()
      return selected.name
    })
    query.groupBy("name").having((_columns, selected) => {
      expectTypeOf<undefined>().toMatchTypeOf<(typeof selected)[string]>()
      return selected.name.eq("known")
    })
  })

  test('takes "*" for all columns, not for a column of this key', () => {
    const query = posts.select("name", "*")
    const withCallback = posts.select("name", "*", () => length)
    const besideKey = posts.select("name", "*", key)
    const besideKeys = posts.select("name", "*", key, () => length)
    const onlyBesideKey = posts.select(key, "*")
    type Row = ResultOf<typeof query>

    expectTypeOf<ResultOf<typeof besideKey>["name"]>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof besideKey>["*"]>().toEqualTypeOf<Row["label"] | undefined>()
    expectTypeOf<ResultOf<typeof besideKeys>["name"]>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof besideKeys>["*"]>().toEqualTypeOf<
      Row["label"] | number | undefined
    >()
    expectTypeOf<ResultOf<typeof onlyBesideKey>["*"]>().toEqualTypeOf<Row["label"] | undefined>()
    expectTypeOf<Row["name"]>().toEqualTypeOf<string>()
    expectTypeOf<Row["*"]>().toEqualTypeOf<Row["label"]>()
    expectTypeOf<ResultOf<typeof withCallback>["title"]>().toEqualTypeOf<number>()
    expectTypeOf<ResultOf<typeof withCallback>["name"]>().toEqualTypeOf<string>()
  })

  test('keeps an explicit key of a template index signature required beside "*"', () => {
    const definitions: Record<`field_${string}`, typeof t.text> = { field_name: t.text }
    const fields = from(declareTable("post", definitions))
    const query = fields.select("field_name", "*")
    const withCallback = fields.select("*", "field_name", () => length)

    expectTypeOf<ResultOf<typeof query>["field_name"]>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof query>["field_title"]>().toEqualTypeOf<string | undefined>()
    expectTypeOf<ResultOf<typeof withCallback>["field_name"]>().toEqualTypeOf<string>()
  })

  test("keeps the operators of an explicit column listed before a callback", () => {
    const definitions: Record<string, typeof t.integer | typeof t.text> & {
      title: typeof t.text
    } = { title: t.text }
    const query = from(declareTable("post", definitions))
      .groupBy("title")
      .select("title", () => ({
        total: count(),
      }))
    query.having((_columns, selected) => selected.title.ilike("draft%"))
  })

  test("includes an overlapping field in indexed reads in either selection order", () => {
    const dynamic = posts.select(() => length).select(key)
    type Row = ResultOf<typeof dynamic>
    expectTypeOf<Row>().toMatchTypeOf<{ title: string | number | undefined }>()
    expectTypeOf<Row[string]>().toEqualTypeOf<string | number | undefined>()
    const repeated = dynamic.select(key)
    expectTypeOf<ResultOf<typeof repeated>[string]>().toEqualTypeOf<Row[string]>()
    const explicit = dynamic.select("title")
    expectTypeOf<ResultOf<typeof explicit>["title"]>().toEqualTypeOf<string>()

    const reversed = posts.select(key).select(() => length)
    expectTypeOf<ResultOf<typeof reversed>["title"]>().toEqualTypeOf<number>()
    expectTypeOf<ResultOf<typeof reversed>[string]>().toEqualTypeOf<Row[string]>()
    reversed.groupBy("title").having((_columns, fields) => fields.title.gt(1))
    // @ts-expect-error The dynamic selection may have kept the numeric expression.
    dynamic.groupBy("title").having((_columns, fields) => fields.title.ilike("draft%"))
  })

  test("keeps an explicit Object method key when a string index may replace it", () => {
    const dynamic = posts
      .select(() => ({
        toString: sql(t.integer)`1`,
      }))
      .select(key)
    type Row = ResultOf<typeof dynamic>
    expectTypeOf<Row>().toMatchTypeOf<{ toString: number | string | undefined }>()
    expectTypeOf<Row["toString"]>().toEqualTypeOf<number | string | undefined>()
    expectTypeOf<Row[string]>().toEqualTypeOf<number | string | undefined>()
    dynamic.map(row => {
      // @ts-expect-error The selected value is a number or text.
      row.toString()
      return row
    })
    const repeated = dynamic.select(key)
    expectTypeOf<ResultOf<typeof repeated>["toString"]>().toEqualTypeOf<
      number | string | undefined
    >()
    const explicit = dynamic.select("toString")
    expectTypeOf<ResultOf<typeof explicit>["toString"]>().toEqualTypeOf<string>()
  })

  test("widens an indexed read only with fields whose keys it can name", () => {
    type Key = `col_${number}`
    const definitions: Record<Key, typeof t.text> = { col_1: t.text }
    const columns = from(declareTable("entry", definitions))
    const select = (key: Key) =>
      columns
        .select(() => ({
          col_1: sql(t.integer)`1`,
          label: sql(t.boolean)`true`,
        }))
        .select(key)
    type Row = ResultOf<ReturnType<typeof select>>
    expectTypeOf<Row["label"]>().toEqualTypeOf<boolean>()
    expectTypeOf<Row[Key]>().toEqualTypeOf<number | string | undefined>()
    const selected = (key: Key) => columns.select(key)
    expectTypeOf<ResultOf<ReturnType<typeof selected>>[Key]>().toEqualTypeOf<string | undefined>()
  })
})

describe("clearSelect", () => {
  test("clears the selected fields", () => {
    const cleared = from(post).select("id", "title").clearSelect()
    expectTypeOf<ResultOf<typeof cleared>>().toEqualTypeOf<EmptyRecord>()

    const all = cleared.select("*")
    expectTypeOf<ResultOf<typeof all>>().toEqualTypeOf<{
      id: string
      title: string
      hint: string | null
    }>()

    const anyResult: SelectQuery<AnyResultState> = from(post)
    const clearedAny = anyResult.clearSelect()
    expectTypeOf<ResultOf<typeof clearedAny>>().toEqualTypeOf<EmptyRecord>()
    const bound = db.post.select("id").clearSelect()
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<EmptyRecord[]>()
  })
})

describe("take", () => {
  test("returns the record of one row", () => {
    const query = from(post).select("id").take()

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string }>()
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ id: string }>()
    const bound = db.post.select("id").take()
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<{ id: string }>()
  })

  test("keeps the selection open", () => {
    const query = from(post).take().select("id").take().select("title")

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ id: string; title: string }>()
  })

  test("keeps a query of one row as it is", () => {
    const query = from(post).select("id").take().optional().take()

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ id: string } | undefined>()
  })
})

describe("find and findBy", () => {
  const user = declareTable("user", {
    id: t.uuid.primaryKey(),
    email: t.text.nullable().unique(),
    name: t.text,
  })
  const membership = declareTable(
    "membership",
    {
      userId: t.uuid,
      groupId: t.uuid,
      role: t.text,
    },
    { primaryKey: ["userId", "groupId"] },
  )
  const session = declareTable("session", {
    token: t.text.unique(),
    userId: t.uuid,
  })
  const widenedUser: Table<"user", typeof user.columns> = user
  const usersDb = bindSchema(
    defineSchema({ user, membership }),
    createDatabase({ driver: createRecordingDriver().driver }),
  )

  test("find returns one row by the values of the primary key, as where followed by take, and keeps the columns of the key for upsert", () => {
    const query = from(user).select("name").find("user-id")
    const taken = from(user).select("name").where({ id: "user-id" }).take()
    expectTypeOf<Omit<StateOf<typeof query>, keyof FoundKey<string>>>().toEqualTypeOf<
      StateOf<typeof taken>
    >()
    expectTypeOf<StateOf<typeof query>["foundKey"]>().toEqualTypeOf<"id">()
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ name: string }>()

    const role = usersDb.membership.find("user-id", "group-id").get("role")
    expectTypeOf<Awaited<typeof role>>().toEqualTypeOf<string>()
    const email = usersDb.user.pluck("email").take().optional().find("user-id")
    expectTypeOf<Awaited<typeof email>>().toEqualTypeOf<string | null | undefined>()
  })

  test("find takes a value of each column of the primary key in their order, such as an expression", () => {
    const query = from(membership).select(columns => ({
      user: from(user).find(columns.userId).select("name"),
    }))
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ user: { name: string } }[]>()

    // @ts-expect-error A value of each column of the primary key.
    from(membership).find("user-id")
    // @ts-expect-error A value of each column of the primary key.
    from(membership).find("user-id", "group-id", "member")
    // @ts-expect-error A value of the type of its column.
    from(user).find(1)
    // @ts-expect-error An expression of the type of its column.
    from(user).find(sql(t.integer)`1`)
    // @ts-expect-error A value of a key is never null.
    from(user).find(null)
    // @ts-expect-error A value of a key is never undefined.
    from(user).find(undefined)
  })

  test("find rejects a table whose type tells no primary key", () => {
    // @ts-expect-error A table without a primary key.
    from(session).find("token")
    // @ts-expect-error A table whose type tells no keys.
    from(widenedUser).find("user-id")
  })

  test("findBy returns one row by the values of the columns of one key, primary or unique, in any order, and keeps the columns of the key for upsert", () => {
    const query = from(user).select("name").findBy({ email: "ann@example.com" })
    const taken = from(user).select("name").where({ email: "ann@example.com" }).take()
    expectTypeOf<Omit<StateOf<typeof query>, keyof FoundKey<string>>>().toEqualTypeOf<
      StateOf<typeof taken>
    >()
    expectTypeOf<StateOf<typeof query>["foundKey"]>().toEqualTypeOf<"email">()
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ name: string }>()

    const role = usersDb.membership.findBy({ groupId: "group-id", userId: "user-id" }).get("role")
    expectTypeOf<Awaited<typeof role>>().toEqualTypeOf<string>()
    from(user).findBy({ id: "user-id" })
    from(session).findBy({ token: "token" })
    from(membership).select(columns => ({
      user: from(user).findBy({ id: columns.userId }),
    }))
  })

  test("find and findBy of different keys give queries of different states, whose union rejects the methods that change the state", () => {
    const query =
      Math.random() > 0.5
        ? from(user).find("user-id")
        : from(user).findBy({ email: "ann@example.com" })
    expectTypeOf(query.where({ name: "Ann" })).toEqualTypeOf(query)
    // @ts-expect-error No single state describes both queries.
    query.select("name")
    // @ts-expect-error No single state describes both queries.
    query.get("name")
  })

  test("findBy rejects columns that are not exactly one key", () => {
    // @ts-expect-error The columns of two keys.
    from(user).findBy({ id: "user-id", email: "ann@example.com" })
    // @ts-expect-error A part of a key.
    from(membership).findBy({ userId: "user-id" })
    // @ts-expect-error A column outside the keys.
    from(user).findBy({ name: "Ann" })
    // @ts-expect-error A column outside the table.
    from(user).findBy({ id: "user-id", nmae: "Ann" })
    // @ts-expect-error No columns.
    from(user).findBy({})
    // @ts-expect-error A table whose type tells no keys.
    from(widenedUser).findBy({ id: "user-id" })
  })

  test("findBy rejects null and undefined", () => {
    // @ts-expect-error A value of a key is never null, even of a nullable column.
    from(user).findBy({ email: null })
    // @ts-expect-error A value of a key is never undefined.
    from(user).findBy({ id: undefined })
  })

  test("find and findBy reject null and undefined that eq of a column takes", () => {
    const tagName = t.text.withOperators({
      eq: (self, value: string | null | undefined) =>
        sql(t.boolean)`${self} IS NOT DISTINCT FROM ${value ?? null}`,
    })
    const tag = declareTable("tag", {
      name: tagName.primaryKey(),
    })
    from(tag).where({ name: undefined })
    from(tag).find("tag")

    // @ts-expect-error A value of a key is never null.
    from(tag).find(null)
    // @ts-expect-error A value of a key is never undefined.
    from(tag).findBy({ name: undefined })
  })
})

describe("queries of a singleton table", () => {
  const license = declareTable(
    "license",
    {
      id: t.uuid.primaryKey(),
      token: t.text,
    },
    { singleton: true },
  )
  const licenseSchema = defineSchema({ license })
  const licenses = bindSchema(
    licenseSchema,
    createDatabase({ driver: createRecordingDriver().driver }),
  )

  test("start as a query of its one row, which resolves to undefined without it", () => {
    expectTypeOf(licenses.license).toEqualTypeOf<
      BoundSelectQuery<SingletonQueryState<typeof license>>
    >()
    expectTypeOf(licenseSchema.license).toEqualTypeOf<
      SelectQuery<SingletonQueryState<typeof license>>
    >()
    expectTypeOf(from(license)).toEqualTypeOf<SelectQuery<SingletonQueryState<typeof license>>>()
    expectTypeOf(licenses.license).resolves.toEqualTypeOf<EmptyRecord | undefined>()
    expectTypeOf(licenses.license.get("token")).resolves.toEqualTypeOf<string | undefined>()
    expectTypeOf(licenses.license.select("token")).resolves.toEqualTypeOf<
      { token: string } | undefined
    >()
    const shared: DbOf<typeof licenseSchema> = licenses
    void shared
  })

  test("take the methods of a query of one row, and take keeps its row", () => {
    expectTypeOf(licenses.license.take()).resolves.toEqualTypeOf<EmptyRecord | undefined>()
    expectTypeOf(licenses.license.required().get("token")).resolves.toEqualTypeOf<string>()
    expectTypeOf(licenses.license.nullable().select("token")).resolves.toEqualTypeOf<{
      token: string
    } | null>()
    expectTypeOf(licenses.license.find("license-id").get("token")).resolves.toEqualTypeOf<
      string | undefined
    >()
    expectTypeOf(licenses.license.count()).resolves.toEqualTypeOf<number>()
    expectTypeOf(licenses.license.exists()).resolves.toEqualTypeOf<boolean>()
  })

  test("apply a helper of the table in the rows mode of the query", () => {
    const withToken = defineHelper(licenseSchema.license, query => query.select("token"))

    expectTypeOf(licenses.license.use(withToken)).resolves.toEqualTypeOf<
      { token: string } | undefined
    >()
  })

  test("reject the methods of a query of many rows", () => {
    // @ts-expect-error A query of one row.
    licenses.license.all()
    // @ts-expect-error A query of one row.
    licenses.license.limit(1)
    // @ts-expect-error A query of one row.
    licenses.license.offset(1)
    // @ts-expect-error A query of one row.
    licenses.license.distinct()
  })

  test("start as a query of either where the type of the table does not tell whether it is a singleton", () => {
    const widened: Table<"license", typeof license.columns> = license
    const query = from(widened)

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<EmptyRecord[] | EmptyRecord | undefined>()
  })

  test("start a query of a table of a generic type by the constraint of its type", () => {
    const tokenOf = <T extends typeof license>(table: T, values: UpsertValues<T, never>) => {
      void from(table).upsert(values)
      return from(table).required().get("token")
    }
    const titlesOf = <T extends typeof post>(table: T, values: InsertValues<T>) => {
      void from(table).insert(values)
      return from(table).limit(10).pluck("title")
    }

    expectTypeOf<Executed<ReturnType<typeof tokenOf<typeof license>>>>().toEqualTypeOf<string>()
    expectTypeOf<Executed<ReturnType<typeof titlesOf<typeof post>>>>().toEqualTypeOf<string[]>()
  })
})

describe("get", () => {
  test("returns the value of a column or an expression", () => {
    const hint = from(post).get("hint")
    expectTypeOf<ResultOf<typeof hint>>().toEqualTypeOf<string | null>()
    expectTypeOf<Executed<typeof hint>>().toEqualTypeOf<string | null>()

    const isDraft = from(post).get(columns => columns.title.ilike("draft%"))
    expectTypeOf<Executed<typeof isDraft>>().toEqualTypeOf<boolean>()
    const length = from(post).get(columns => sql(t.integer)`length(${columns.title})`)
    expectTypeOf<Executed<typeof length>>().toEqualTypeOf<number>()

    const bound = db.post.get("title")
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<string>()
  })

  test("replaces the selected fields and an earlier value", () => {
    const query = from(post).select("id", "hint").get("hint").get("title")

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<string>()
  })

  test("rejects a change of the selection", () => {
    const query = from(post).get("title")

    // @ts-expect-error A query of values cannot select fields.
    query.select("id")
    // @ts-expect-error A query of values cannot select fields.
    query.select(columns => ({
      id: columns.id,
    }))
    // @ts-expect-error A query of values cannot clear its selection.
    query.clearSelect()
  })

  test("is pluck followed by take", () => {
    const get = from(post).get("hint")
    const pluck = from(post).pluck("hint").take()

    expectTypeOf<Executed<typeof get>>().toEqualTypeOf<Executed<typeof pluck>>()
  })

  test("resolves to undefined without a row after nullable", () => {
    const title = from(post).take().nullable().get("title")
    expectTypeOf<Executed<typeof title>>().toEqualTypeOf<string | undefined>()
    const hint = from(post).take().nullable().get("hint")
    expectTypeOf<Executed<typeof hint>>().toEqualTypeOf<string | null | undefined>()
  })

  test("accepts only a column or an expression with a type", () => {
    // @ts-expect-error A value is a column of the table.
    from(post).get("missing")
    // @ts-expect-error A value is an expression.
    from(post).get(() => "id")
    // @ts-expect-error An expression has a type to decode its value.
    from(post).get(columns => sql`length(${columns.title})`)

    const widened: AnyExpression<number> = sql(t.integer)`1`
    // @ts-expect-error An expression widened to AnyExpression may have no type.
    from(post).get(() => widened)
    const getParameter = (value: Operand<string>) =>
      // @ts-expect-error A parameter of an operand may be an expression without a type.
      from(post).get(columns => param(columns.title, value))
    void getParameter
  })
})

describe("pluck", () => {
  test("returns the values of a column or an expression", () => {
    const hints = from(post).select("id").pluck("hint")
    expectTypeOf<ResultOf<typeof hints>>().toEqualTypeOf<string | null>()
    expectTypeOf<Executed<typeof hints>>().toEqualTypeOf<(string | null)[]>()

    const lengths = from(post).pluck(columns => sql(t.integer)`length(${columns.title})`)
    expectTypeOf<Executed<typeof lengths>>().toEqualTypeOf<number[]>()

    const bound = db.post.pluck("title")
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<string[]>()
  })

  test("keeps the rows mode of a query of one row", () => {
    const title = from(post).take().pluck("title")
    expectTypeOf<Executed<typeof title>>().toEqualTypeOf<string>()

    const optional = from(post).take().optional().pluck("title")
    expectTypeOf<Executed<typeof optional>>().toEqualTypeOf<string | undefined>()
  })

  test("resolves to undefined without a row after nullable", () => {
    const title = from(post).take().nullable().pluck("title")
    expectTypeOf<Executed<typeof title>>().toEqualTypeOf<string | undefined>()
    const hint = from(post).take().nullable().pluck("hint")
    expectTypeOf<Executed<typeof hint>>().toEqualTypeOf<string | null | undefined>()
  })

  test("rejects a change of the selection", () => {
    const query = from(post).pluck("title")

    // @ts-expect-error A query of values cannot select fields.
    query.select("id")
    // @ts-expect-error A query of values cannot select fields.
    query.select(columns => ({
      id: columns.id,
    }))
    // @ts-expect-error A query of values cannot clear its selection.
    query.clearSelect()
  })

  test("accepts only a column or an expression with a type", () => {
    // @ts-expect-error A value is a column of the table.
    from(post).pluck("missing")
    // @ts-expect-error A value is an expression.
    from(post).pluck(() => "id")
    // @ts-expect-error An expression has a type to decode its values.
    from(post).pluck(columns => sql`length(${columns.title})`)
  })
})

describe("count", () => {
  test("returns the number of rows of a query of any rows and value", () => {
    const count = from(post).select("id").where({ title: "First" }).count()
    expectTypeOf<Executed<typeof count>>().toEqualTypeOf<number>()

    const nullable = from(post).take().nullable().count()
    expectTypeOf<Executed<typeof nullable>>().toEqualTypeOf<number>()

    const optional = from(post).get("hint").optional().count()
    expectTypeOf<Executed<typeof optional>>().toEqualTypeOf<number>()

    const page = db.post.limit(20).offset(40).pluck("title").count()
    expectTypeOf<Awaited<typeof page>>().toEqualTypeOf<number>()
  })

  test("keeps the number after a filter", () => {
    const count = from(post).count().where({ title: "First" }).take()
    expectTypeOf<Executed<typeof count>>().toEqualTypeOf<number>()
  })

  test("rejects a change of the selection and pagination", () => {
    const count = from(post).count()

    // @ts-expect-error A query of the number of rows cannot select fields.
    count.select("id")
    // @ts-expect-error A query of the number of rows has no pagination.
    count.limit(10)
    // @ts-expect-error A query of the number of rows has no pagination.
    count.offset(10)
  })
})

describe("aggregates", () => {
  const stat = declareTable("stat", {
    page: t.text,
    views: t.integer,
    bytes: t.bigint,
    exact: t.numeric.nullable(),
    truncated: t.numeric.transform({
      decode: text => BigInt(Math.trunc(Number(text))),
      encode: (value: bigint | number) => value,
    }),
    smallBigint: t.integer.transform({
      decode: value => BigInt(value),
      encode: (value: bigint) => Number(value),
    }),
    bounced: t.boolean,
  })

  test("return the values of the column or the expression, or null without values", () => {
    const query = from(stat).where({ page: "/" })

    const min = query.min("page")
    expectTypeOf<Executed<typeof min>>().toEqualTypeOf<string | null>()
    const max = query.max(columns => sql(t.integer)`${columns.views} * 2`)
    expectTypeOf<Executed<typeof max>>().toEqualTypeOf<number | null>()
    const sum = query.sum("exact")
    expectTypeOf<Executed<typeof sum>>().toEqualTypeOf<string | null>()
    const bytes = query.sum("bytes")
    expectTypeOf<Executed<typeof bytes>>().toEqualTypeOf<bigint | null>()
    const every = query.every("bounced")
    expectTypeOf<Executed<typeof every>>().toEqualTypeOf<boolean | null>()
    const some = query.some(columns => columns.views.gt(10))
    expectTypeOf<Executed<typeof some>>().toEqualTypeOf<boolean | null>()
    const pages = query.stringAgg("page", ", ")
    expectTypeOf<Executed<typeof pages>>().toEqualTypeOf<string | null>()
  })

  test("return the average as the values of the type of the column or the expression", () => {
    const views = from(stat).avg("views")
    expectTypeOf<Executed<typeof views>>().toEqualTypeOf<number | null>()
    const bytes = from(stat).avg(columns => sql(t.doublePrecision)`${columns.bytes}`)
    expectTypeOf<Executed<typeof bytes>>().toEqualTypeOf<number | null>()
    const exact = from(stat).avg(columns => columns.exact)
    expectTypeOf<Executed<typeof exact>>().toEqualTypeOf<string | null>()
    const truncated = from(stat).avg("truncated")
    expectTypeOf<Executed<typeof truncated>>().toEqualTypeOf<bigint | null>()
    const truncatedExpression = from(stat).avg(columns => columns.truncated)
    expectTypeOf<Executed<typeof truncatedExpression>>().toEqualTypeOf<bigint | null>()
    const smallBigint = from(stat).avg("smallBigint").coalesce(0n)
    expectTypeOf<Executed<typeof smallBigint>>().toEqualTypeOf<bigint>()
    // @ts-expect-error A fallback of an average is a value of the type of the values.
    from(stat).avg("smallBigint").coalesce(0)
  })

  test("widen literals for sum, avg, and stringAgg but preserve them for max", () => {
    const task = declareTable("task", {
      level: t.integer.of<1 | 2>(),
      state: t.text.of<"open" | "closed">(),
      weight: t.integer.of<1 | 2>().transformWithNull({ decodeNull: () => "none" as const }),
    })

    const sum = from(task).sum("level")
    expectTypeOf<Executed<typeof sum>>().toEqualTypeOf<number | null>()
    const average = from(task).avg(columns => columns.level)
    expectTypeOf<Executed<typeof average>>().toEqualTypeOf<number | null>()
    const states = from(task).stringAgg("state", ", ")
    expectTypeOf<Executed<typeof states>>().toEqualTypeOf<string | null>()
    const total = from(task).sum("level").coalesce(0)
    expectTypeOf<Executed<typeof total>>().toEqualTypeOf<number>()
    const weight = from(task).sum("weight")
    expectTypeOf<Executed<typeof weight>>().toEqualTypeOf<number | "none">()
    const totalWeight = from(task)
      .sum(columns => columns.weight)
      .coalesce(0)
    expectTypeOf<Executed<typeof totalWeight>>().toEqualTypeOf<number>()

    const max = from(task).max("level")
    expectTypeOf<Executed<typeof max>>().toEqualTypeOf<1 | 2 | null>()
  })

  test("widen a literal that also stands for NULL", () => {
    const task = declareTable("task", {
      weight: t.integer.of<1>().transformWithNull({ decodeNull: () => 1 as const }),
    })

    const byKey = from(task).sum("weight")
    expectTypeOf<Executed<typeof byKey>>().toEqualTypeOf<number>()
    const byCallback = from(task).sum(columns => columns.weight)
    expectTypeOf<Executed<typeof byCallback>>().toEqualTypeOf<number>()
  })

  test("keep the value of NULL of each column that a condition chooses", () => {
    const task = declareTable("task", {
      level: t.integer.of<1 | 2>(),
      weight: t.integer
        .nullable()
        .of<1 | 2>()
        .transformWithNull({ decodeNull: () => "none" as const }),
    })

    const byKey = from(task).sum(flag ? "level" : "weight")
    expectTypeOf<Executed<typeof byKey>>().toEqualTypeOf<number | "none" | null>()
    const byCallback = from(task).sum(columns => (flag ? columns.level : columns.weight))
    expectTypeOf<Executed<typeof byCallback>>().toEqualTypeOf<number | "none" | null>()
    byKey.coalesce(0)
    byCallback.coalesce(0)
  })

  test("take only the values that the encoder of the type takes", () => {
    const task = declareTable("task", {
      priority: t.integer.transformWithNull({
        encode: (value: "high" | "low") => (value === "high" ? 2 : 1),
      }),
      rank: t.integer.transformWithNull({
        decode: (value): "high" | "low" => (value === 2 ? "high" : "low"),
        encode: (value: "high" | "low") => (value === "high" ? 2 : 1),
      }),
      duration: t.integer
        .transform({
          encode: (value: `${number} min`) => Number(value.slice(0, -4)),
          decode: Number,
        })
        .nullable()
        .transformWithNull({ decodeNull: () => undefined }),
      points: t.integer,
      pointsFromText: t.integer.transformWithNull({
        encode: (value: string) => Number(value.trim()),
      }),
    })

    from(task).sum("priority").coalesce("low")
    // @ts-expect-error The encoder takes only "high" and "low".
    from(task).sum("priority").coalesce("medium")
    const byCallback = from(task).sum(columns => columns.priority)
    // @ts-expect-error The encoder takes only "high" and "low".
    byCallback.coalesce("medium")
    // @ts-expect-error The encoder takes only "high" and "low", also when the decoder returns them.
    from(task).sum("rank").coalesce("medium")
    from(task).sum("duration").coalesce("60 min")
    // @ts-expect-error The encoder takes only minutes, also after a conversion of NULL alone.
    from(task).sum("duration").coalesce("60 sec")

    const either = from(task).sum(flag ? "points" : "pointsFromText")
    // @ts-expect-error The other column accepts strings only.
    either.expr().gt(1)
    const eitherExpression = from(task).sum(task => (flag ? task.points : task.pointsFromText))
    // @ts-expect-error The other column accepts strings only.
    eitherExpression.coalesce(1)
  })

  test("accept a fallback for a generic table", () => {
    const totals = <T extends typeof stat>(table: T) => ({
      views: from(table).sum("views").coalesce(0),
      pages: from(table).stringAgg("page", ", ").coalesce(""),
    })

    const views = totals(stat).views
    expectTypeOf<Executed<typeof views>>().toEqualTypeOf<number>()
  })

  test("count the values other than NULL", () => {
    const count = from(stat).count("exact")
    expectTypeOf<Executed<typeof count>>().toEqualTypeOf<number>()
    const distinct = from(stat).countDistinct(columns => columns.page)
    expectTypeOf<Executed<typeof distinct>>().toEqualTypeOf<number>()
  })

  test("accept a column or an expression with a type, and reject a change of the selection or the value, another aggregate, and pagination", () => {
    // @ts-expect-error A value is a column of the table.
    from(stat).max("missing")
    // @ts-expect-error An expression has a type to decode its values.
    from(stat).max(columns => sql`${columns.views}`)
    // @ts-expect-error stringAgg takes a delimiter.
    from(stat).stringAgg("page")

    const max = db.post.max("title")
    expectTypeOf<Awaited<typeof max>>().toEqualTypeOf<string | null>()
    // @ts-expect-error A query of an aggregate cannot select fields.
    max.select("id")
    // @ts-expect-error A query of an aggregate cannot replace it with a value of the rows.
    max.get("title")
    // @ts-expect-error A query of an aggregate cannot replace it with a value of the rows.
    max.pluck(columns => columns.title)
    // @ts-expect-error A query of an aggregate cannot be aggregated again, also after the methods that keep its value.
    max.where({ title: "First" }).coalesce("Untitled").count()
    // @ts-expect-error A query of an aggregate cannot be aggregated again.
    max.sum("title")
    // @ts-expect-error A query of an aggregate has no pagination.
    max.limit(10)
  })

  test("apply to a state that is not of an aggregate query, and reject one that may be", () => {
    function replaceValue<S extends QueryStateOf<typeof post>, Binding extends QueryBinding>(
      query: SelectQuery<S, Binding>,
    ) {
      // @ts-expect-error The query may be a query of an aggregate.
      void query.get("title")
      // @ts-expect-error The query may be a query of an aggregate.
      void query.pluck("title")
      // @ts-expect-error The query may be a query of an aggregate.
      void query.count()
    }
    void replaceValue

    function count<
      S extends QueryStateOf<typeof post> & { readonly aggregate: false },
      Binding extends QueryBinding,
    >(query: SelectQuery<S, Binding>) {
      return query.count()
    }
    const titleCount = count(db.post.pluck("title"))
    expectTypeOf<Awaited<typeof titleCount>>().toEqualTypeOf<number>()
  })
})

describe("exists", () => {
  test("returns whether a query of any rows and value has a row", () => {
    const exists = from(post).select("id").where({ title: "First" }).exists()
    expectTypeOf<Executed<typeof exists>>().toEqualTypeOf<boolean>()

    const optional = from(post).get("hint").optional().exists()
    expectTypeOf<Executed<typeof optional>>().toEqualTypeOf<boolean>()

    const page = db.post.limit(20).offset(40).pluck("title").exists()
    expectTypeOf<Awaited<typeof page>>().toEqualTypeOf<boolean>()

    const filtered = from(post).exists().where({ title: "First" }).coalesce(false)
    expectTypeOf<Executed<typeof filtered>>().toEqualTypeOf<boolean>()
  })

  test("rejects a change of the selection or the value, an aggregate, exists, and pagination, and applies to no aggregate query", () => {
    const exists = from(post).exists()

    // @ts-expect-error A query of exists cannot select fields.
    exists.select("id")
    // @ts-expect-error A query of exists cannot replace its value with a value of the rows.
    exists.get("title")
    // @ts-expect-error A query of exists cannot be aggregated.
    exists.count()
    // @ts-expect-error A query of exists cannot be checked again.
    exists.exists()
    // @ts-expect-error A query of exists has no pagination.
    exists.limit(1)
    // @ts-expect-error An aggregate query does not accept exists.
    from(post).count().exists()
  })
})

describe("coalesce", () => {
  const stat = declareTable("stat", {
    page: t.text,
    bytes: t.bigint,
    exact: t.numeric.nullable(),
  })

  test("takes a value that the type of the value accepts and removes null", () => {
    const sum = from(stat).sum("exact").coalesce(0)
    expectTypeOf<Executed<typeof sum>>().toEqualTypeOf<string>()
    const bytes = from(stat).sum("bytes").coalesce(0)
    expectTypeOf<Executed<typeof bytes>>().toEqualTypeOf<bigint>()
    const exacts = from(stat).pluck("exact").coalesce(1n)
    expectTypeOf<Executed<typeof exacts>>().toEqualTypeOf<string[]>()
    const exactAverage = from(stat).avg("exact").coalesce(1n)
    expectTypeOf<Executed<typeof exactAverage>>().toEqualTypeOf<string>()
    const count = from(stat).count().coalesce(0)
    expectTypeOf<Executed<typeof count>>().toEqualTypeOf<number>()
  })

  test("keeps a missing row and the null of an expression that can be NULL", () => {
    const optional = from(stat).get("exact").optional().coalesce("0")
    expectTypeOf<Executed<typeof optional>>().toEqualTypeOf<string | undefined>()
    const rawFallback = from(stat)
      .get("exact")
      .optional()
      .coalesce(sql`0`.assumeNotNull())
    expectTypeOf<Executed<typeof rawFallback>>().toEqualTypeOf<string | undefined>()
    const nullable = from(stat)
      .max("exact")
      .coalesce(sql(t.numeric.nullable())`NULL`)
    expectTypeOf<Executed<typeof nullable>>().toEqualTypeOf<string | null>()
    const expression = from(stat)
      .max("exact")
      .coalesce(sql(t.numeric)`0`)
    expectTypeOf<Executed<typeof expression>>().toEqualTypeOf<string>()
  })

  test("takes a query of one value, keeping null when its value can be NULL", () => {
    const named = from(stat).max("page").coalesce(from(stat).min("page").coalesce("none"))
    expectTypeOf<Executed<typeof named>>().toEqualTypeOf<string>()
    const nullable = from(stat).max("page").coalesce(from(stat).min("page"))
    expectTypeOf<Executed<typeof nullable>>().toEqualTypeOf<string | null>()
    const missing = from(stat).max("page").coalesce(from(stat).get("page"))
    expectTypeOf<Executed<typeof missing>>().toEqualTypeOf<string | null>()

    // @ts-expect-error The value of the query is of another type.
    from(stat).max("page").coalesce(from(stat).count())
    // @ts-expect-error A query of an array of values has no value to take.
    from(stat).max("page").coalesce(from(stat).pluck("page"))
  })

  test("removes only null, keeping undefined that a decoder returns and JSON values", () => {
    const item = declareTable("item", {
      label: t.text.transform({ decode: text => (text === "" ? undefined : text) }).nullable(),
      data: t.jsonb.nullable(),
    })

    const label = from(item).get("label").coalesce("none")
    expectTypeOf<Executed<typeof label>>().toEqualTypeOf<string | undefined>()
    // A JSON `null` value stays `null`.
    const data = from(item).get("data").coalesce({})
    expectTypeOf<Executed<typeof data>>().toEqualTypeOf<unknown>()
  })

  test("rejects a query of records, null, and values of another type", () => {
    // @ts-expect-error A query of records has no value to replace.
    from(stat).coalesce("0")
    // @ts-expect-error A fallback is not null.
    from(stat).max("exact").coalesce(null)
    // @ts-expect-error A fallback is a value of the type of the value.
    from(stat).max("page").coalesce(1)
  })

  test("takes a value that fits every column chosen by a condition", () => {
    from(stat)
      .get(columns => (flag ? columns.page : columns.page.lower()))
      .coalesce("none")
    from(stat)
      .get(columns => (flag ? columns.page : columns.bytes))
      // @ts-expect-error A value of only the text column.
      .coalesce("none")
    from(stat)
      .max(columns => (flag ? columns.page : columns.bytes))
      // @ts-expect-error A value of only the text column.
      .coalesce("none")
  })
})

describe("expr", () => {
  const stat = declareTable("stat", {
    page: t.text,
    hits: t.integer,
    total: t.bigint,
    opened: t.timestamptz,
    tag: t.uuid.nullable(),
    near: t.integer.withOperators({
      near: (self, value: number) => sql(t.boolean)`${self} - ${value} < 10`,
    }),
    size: t.jsonb,
  })

  test("gives an expression of the value with the operators of its type", () => {
    const text = from(stat).get("page").expr()
    expectTypeOf(text.ilike("x%")).toEqualTypeOf<Expression<boolean | null>>()
    const count = from(stat).count().expr()
    expectTypeOf(count.gt(3)).toEqualTypeOf<Expression<boolean>>()
    const custom = from(stat).max("near").expr()
    expectTypeOf(custom.near(1)).toEqualTypeOf<Expression<boolean>>()
    const callback = from(stat)
      .take()
      .pluck(columns => columns.page)
      .expr()
    expectTypeOf(callback.like("x%")).toEqualTypeOf<Expression<boolean | null>>()
    const summed = from(stat)
      .sum(columns => columns.hits)
      .expr()
    expectTypeOf(summed.lte(1)).toEqualTypeOf<Expression<boolean | null>>()
    const existing = from(stat).exists().expr()
    expectTypeOf(existing.eq(true)).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(from(stat).count().expr().isNull()).toEqualTypeOf<Expression<boolean>>()
  })

  test("types the value by the query in an expression, keeping the values that its type accepts", () => {
    expectTypeOf(from(stat).get("hits").expr()).toExtend<AnyExpression<number | null, number>>()
    expectTypeOf(from(stat).get("opened").expr().gt(new Date())).toEqualTypeOf<
      Expression<boolean | null>
    >()
    expectTypeOf(from(stat).count().expr()).toExtend<AnyExpression<number, number>>()
    expectTypeOf(from(stat).max("hits").expr()).toExtend<AnyExpression<number | null, number>>()
    expectTypeOf(from(stat).max("hits").coalesce(0).expr()).toExtend<
      AnyExpression<number, number>
    >()
    expectTypeOf(from(stat).exists().expr()).toExtend<AnyExpression<boolean, boolean>>()
  })

  test("gives an expression with a type, which selects and takes the place of an operand", () => {
    const selected = from(stat).select(() => ({
      total: from(stat).count().expr(),
      missing: from(stat).get("tag").expr(),
      several: from(stat).count().expr().gt(1),
    }))
    expectTypeOf<Executed<typeof selected>>().toEqualTypeOf<
      { total: number; missing: string | null; several: boolean }[]
    >()

    from(stat).where(columns => columns.hits.lt(from(stat).count().expr()))
    from(stat).where(() => from(stat).get("hits").expr().gt(1))
    from(stat).orderBy(() => desc(from(stat).count().expr()))
  })

  test("applies to a union of queries of one value", () => {
    const flag = Math.random() > 0.5
    const value = (flag ? from(stat).max("hits") : from(stat).count()).expr()
    expectTypeOf(value.gt(1)).toEqualTypeOf<Expression<boolean | null>>()
  })

  test("rejects a query of records, of an array of values, and an operand of another type", () => {
    // @ts-expect-error A query of records has no value.
    from(stat).take().expr()
    // @ts-expect-error A query of an array of values has no value.
    from(stat).pluck("hits").expr()
    // @ts-expect-error The operand is of another type.
    from(stat).count().expr().gt("3")
    // @ts-expect-error A type of JSON values has no operators of ordering.
    from(stat).get("size").expr().gt(1)
    // @ts-expect-error A count has no operators of text.
    from(stat).count().expr().ilike("x%")
  })

  test("compares a value chosen by a condition with the values that both types take", () => {
    const number = from(stat).get(columns => (flag ? columns.hits : columns.total))
    number.expr().eq(1)
    // @ts-expect-error A value of only the `bigint` column.
    number.expr().eq(1n)
    const mixed = from(stat).get(columns => (flag ? columns.page : columns.hits))
    // @ts-expect-error A value of only the text column.
    mixed.expr().eq("home")
    const query = flag ? from(stat).get("page") : from(stat).get("hits")
    // @ts-expect-error A value of only the text column, also of a choice between queries.
    query.expr().eq("home")
  })
})

describe("groupBy", () => {
  test("allows conditional grouping to assign back to the original variable", () => {
    const base = from(post).select("title")
    expectTypeOf(base.groupBy("title")).toExtend<typeof base>()
    expectTypeOf(base.groupBy(columns => [columns.title, columns.hint])).toExtend<typeof base>()

    let query = base
    query = query.groupBy("title")
    expectTypeOf(query.take()).toEqualTypeOf(base.take())
  })

  test("rejects a union of distinct query states, as other state-changing methods do", () => {
    const query = flag ? from(post).take() : from(post).limit(20)
    // @ts-expect-error No single state describes both queries.
    query.groupBy("title")
  })

  test("takes columns, and an expression or a query of one value of a callback, or an array of them", () => {
    from(post).groupBy("title", "hint")
    from(post).groupBy(columns => columns.title)
    from(post).groupBy(columns => [columns.title, sql`lower(${columns.hint})`])
    from(post).groupBy(() => from(post).max("title"))

    // @ts-expect-error A key is a column of the table.
    from(post).groupBy("unknown")
    // @ts-expect-error An object of directions gives no key.
    from(post).groupBy({ title: "asc" })
    // @ts-expect-error A plain value is no key.
    from(post).groupBy(() => "title")
    // @ts-expect-error A key has no direction.
    from(post).groupBy(columns => desc(columns.title))
    // @ts-expect-error A query of many rows has no value.
    from(post).groupBy(() => from(post).pluck("title"))
    // @ts-expect-error A query of records has no value.
    from(post).groupBy(() => from(post).select("title").take())
  })

  test("gives the callback the selected fields of a query of records and the value of a query of values, as orderBy does", () => {
    from(post)
      .select(columns => ({
        bucket: sql(t.integer)`length(${columns.title})`,
        total: count(),
      }))
      .groupBy((_columns, selected) => {
        expectTypeOf(selected.bucket).toEqualTypeOf<AnyExpression<number>>()
        return selected.bucket
      })
    from(post)
      .pluck("title")
      .groupBy((_columns, value) => {
        expectTypeOf(value).toEqualTypeOf<AnyExpression<string>>()
        return value
      })
    from(post)
      .select("title")
      // @ts-expect-error The field is not selected.
      .groupBy((_columns, selected) => selected.hint)
  })

  test("does not check the fields beside the keys, which PostgreSQL rejects", () => {
    const query = from(post).groupBy("title").select("hint", "id")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ hint: string | null; id: string }>()
  })

  test("removes null introduced by aggregates of nonempty groups", () => {
    const query = from(post)
      .groupBy("title")
      .select(columns => ({
        title: columns.title,
        total: count(),
        length: sum(columns.title.length()),
      }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      title: string
      total: number
      length: number
    }>()
  })

  test("narrows every unfiltered aggregate before or after grouping, preserving nullable arguments and filters", () => {
    const selected = from(post).select(columns => ({
      minimum: min(columns.title.length()),
      maximum: max(columns.title),
      average: avg(columns.title.length()),
      all: every(columns.title.eq("x")),
      any: some(columns.title.eq("x")),
      joined: stringAgg(columns.title, ",", { orderBy: columns.title }),
      nullable: max(columns.hint),
      filtered: sum(columns.title.length(), { filter: columns.title.eq("x") }),
      maybeFiltered: sum(columns.title.length(), {} as { filter?: Expression<boolean> }),
      emptyOptions: sum(columns.title.length(), {}),
      undefinedFilter: sum(columns.title.length(), { filter: undefined }),
      // Functions of aggregates keep their standalone nullability.
      positive: sum(columns.title.length()).gt(0),
    }))
    const grouped = selected.groupBy("title")
    expectTypeOf<ResultOf<typeof grouped>>().toEqualTypeOf<{
      minimum: number
      maximum: string
      average: number
      all: boolean
      any: boolean
      joined: string
      nullable: string | null
      filtered: number | null
      maybeFiltered: number | null
      emptyOptions: number
      undefinedFilter: number
      positive: boolean | null
    }>()
    const repeated = grouped.groupBy("hint")
    expectTypeOf<ResultOf<typeof repeated>>().toEqualTypeOf<ResultOf<typeof grouped>>()
    const cleared = grouped.clearSelect().select(columns => ({
      total: sum(columns.title.length()),
    }))
    expectTypeOf<ResultOf<typeof cleared>>().toEqualTypeOf<{ total: number }>()
  })

  test("narrows get and pluck in either order without changing missing-row behavior", () => {
    const grouped = from(post).groupBy("title")
    const after = grouped.pluck(columns => sum(columns.title.length()))
    const before = from(post)
      .pluck(columns => sum(columns.title.length()))
      .groupBy("title")
    const one = grouped.get(columns => max(columns.title)).optional()
    const oneBefore = from(post)
      .get(columns => max(columns.title))
      .optional()
      .groupBy("title")
    expectTypeOf<Executed<typeof after>>().toEqualTypeOf<number[]>()
    expectTypeOf<Executed<typeof before>>().toEqualTypeOf<number[]>()
    expectTypeOf<Executed<typeof one>>().toEqualTypeOf<string | undefined>()
    expectTypeOf<Executed<typeof oneBefore>>().toEqualTypeOf<string | undefined>()
    const fallback = from(post)
      .pluck(columns => sum(columns.hint.length()))
      .coalesce(0)
      .groupBy("title")
    expectTypeOf<Executed<typeof fallback>>().toEqualTypeOf<number[]>()
    const nullableFallback = from(post)
      .pluck(columns => sum(columns.title.length()))
      .coalesce(sql(t.integer.nullable())`NULL`)
      .groupBy("title")
    expectTypeOf<Executed<typeof nullableFallback>>().toEqualTypeOf<(number | null)[]>()
  })

  test("keeps null from a replacement, a union, an optional field, or a fixed field", () => {
    const nullable: { total?: Expression<number | null> } = {}
    const query = from(post)
      .select(columns => ({
        total: sum(columns.title.length()),
        fixed: fixed(null),
        union: flag ? sum(columns.title.length()) : sql(t.integer.nullable())`NULL`,
      }))
      .select(() => nullable)
      .groupBy("title")
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
      total: number | null | undefined
      fixed: null
      union: number | null
    }>()
    const optional: { total?: ReturnType<typeof sum<ColumnRefs<typeof post>["title"]>> } = {}
    const optionalQuery = from(post)
      .select(() => optional)
      .groupBy("title")
    expectTypeOf<ResultOf<typeof optionalQuery>>().toEqualTypeOf<{ total?: string | null }>()
    const selectTotal = (columns: ColumnRefs<typeof post>) => ({
      total: sum(columns.title.length()),
    })
    const optionalAggregate: Partial<ReturnType<typeof selectTotal>> = {}
    const optionalGrouped = from(post)
      .select(() => optionalAggregate)
      .groupBy("title")
    expectTypeOf<ResultOf<typeof optionalGrouped>>().toEqualTypeOf<{ total?: number }>()
    const replaced = from(post)
      .select(columns => ({
        total: sum(columns.title.length()),
      }))
      .select(() => ({
        total: sql(t.integer.nullable())`NULL`,
      }))
      .groupBy("title")
    expectTypeOf<ResultOf<typeof replaced>>().toEqualTypeOf<{ total: number | null }>()
  })

  test("keeps selected aggregate references nullable when reused outside their grouped query", () => {
    const base = from(post)
    base
      .select(columns => ({
        total: sum(columns.title.length()),
      }))
      .groupBy("title")
      .having((_columns, selected) => {
        const ungrouped = base.select(() => ({
          total: selected.total,
        }))
        const grouped = ungrouped.groupBy("title")
        expectTypeOf<ResultOf<typeof ungrouped>>().toEqualTypeOf<{ total: number | null }>()
        expectTypeOf<ResultOf<typeof grouped>>().toEqualTypeOf<{ total: number }>()
        return selected.total.gt(0)
      })
    base
      .groupBy("title")
      .pluck(columns => sum(columns.title.length()))
      .having((_columns, value) => {
        const ungrouped = base.pluck(() => value)
        expectTypeOf<Executed<typeof ungrouped>>().toEqualTypeOf<(number | null)[]>()
        return value.gt(0)
      })
  })

  test("applies the methods that choose rows and read values, and an aggregate method gives one value of the groups", () => {
    const groups = from(post).groupBy("title")
    const number = groups.count()
    const largest = groups.max(columns => columns.title.length())
    const taken = groups.select("title").take()
    const values = groups.pluck("title")
    const exists = groups.exists()

    expectTypeOf<Executed<typeof number>>().toEqualTypeOf<number>()
    expectTypeOf<Executed<typeof largest>>().toEqualTypeOf<number | null>()
    expectTypeOf<Executed<typeof taken>>().toEqualTypeOf<{ title: string }>()
    expectTypeOf<Executed<typeof values>>().toEqualTypeOf<string[]>()
    expectTypeOf<Executed<typeof exists>>().toEqualTypeOf<boolean>()
  })

  test("rejects a query made by an aggregate method, exists, or map", () => {
    const aggregate = from(post).max("title")
    const exists = from(post).exists()
    const mapped = from(post)
      .select("title")
      .map(row => row.title)

    // @ts-expect-error An aggregate query has one row of its aggregate.
    aggregate.groupBy("title")
    // @ts-expect-error An aggregate query has one row of its aggregate.
    aggregate.groupBy(columns => columns.title)
    // @ts-expect-error A query of exists has one row of whether a row exists.
    exists.groupBy("title")
    // @ts-expect-error A query that map converts reads its fields in code.
    mapped.groupBy("title")
  })
})

describe("having", () => {
  const groups = from(post).groupBy("title").select("title")

  test("keeps the state of a query whose row no relation guarantees", () => {
    expectTypeOf(groups.having(() => count().gt(1))).toEqualTypeOf<typeof groups>()
    expectTypeOf(groups.having({ title: "Hello" })).toEqualTypeOf<typeof groups>()
  })

  test("takes what where takes, and types a literal by its column", () => {
    groups.having(columns => sum(columns.title.length()).gt(0))
    groups.having(columns => columns.title.eq("Hello"))
    groups.having(() => count().gt(1))
    groups.having(from(post).exists())

    // @ts-expect-error A count takes a number.
    groups.having(() => count().gt("1"))
    // @ts-expect-error A column of the table.
    groups.having({ unknown: "Hello" })
    // @ts-expect-error A plain Boolean value is no condition.
    groups.having(true)
  })

  test("gives the callback the selected fields with the operators and the values of their types", () => {
    const withTotal = defineHelper(post, posts =>
      posts.select(() => ({
        total: count(),
      })),
    )
    from(post)
      .select(columns => ({
        title: columns.title,
        stamp: sql(t.timestamptz)`now()`,
        others: from(post).count(),
      }))
      .groupBy("title")
      .use(withTotal)
      .having((_columns, selected) =>
        and(
          selected.title.ilike("a%"),
          selected.stamp.gt(new Date()),
          selected.others.lt(10),
          selected.total.gt(1),
        ),
      )
    from(post)
      .select(() => ({
        total: count(),
      }))
      .groupBy("title")
      // @ts-expect-error A count takes a number.
      .having((_columns, selected) => selected.total.gt("1"))
    from(post)
      .select("*")
      .groupBy("id")
      .having((_columns, selected) => selected.title.ilike("a%"))
  })

  test("keeps the operators of a selected column in a function generic over the table", () => {
    function byTitle<T extends typeof post>(table: T) {
      return from(table)
        .groupBy("title")
        .select("title")
        .having((_columns, selected) => selected.title.eq("Hello"))
        .having((_columns, selected) => selected.title.ilike("h%"))
    }

    byTitle(post)
  })

  test("keeps the operators of a column named after an Object method in generic code", () => {
    const entry = declareTable("entry", {
      toString: t.text,
    })

    function byText<T extends typeof entry>(table: T) {
      return from(table)
        .groupBy("toString")
        .select("toString")
        .having((_columns, selected) => selected.toString.ilike("h%"))
    }

    byText(entry)
  })

  test("gives the callback the value of a query of values, and nothing after an aggregate method, exists, or map", () => {
    const groups = from(post).groupBy("title")
    groups.pluck(() => count()).having((_columns, value) => value.gt(1))
    // @ts-expect-error A count takes a number.
    groups.pluck(() => count()).having((_columns, value) => value.gt("1"))

    groups.count().having((_columns, selected) => {
      expectTypeOf(selected).toEqualTypeOf<undefined>()
      return count().gt(1)
    })
    groups.exists().having((_columns, selected) => {
      expectTypeOf(selected).toEqualTypeOf<undefined>()
      return count().gt(1)
    })
    groups
      .select("title")
      .map(row => row.title)
      .having((_columns, selected) => {
        expectTypeOf(selected).toEqualTypeOf<undefined>()
        return count().gt(1)
      })
  })

  test("keeps the operators of a value selected by a generic key", () => {
    function byKey<K extends "id" | "title">(key: K) {
      return from(post)
        .groupBy(key)
        .pluck(key)
        .having((_columns, value) => value.isNotNull())
        .having((_columns, value) => value.eq("Hello"))
    }

    function byTitle<T extends typeof post, K extends "title">(table: T, key: K) {
      return from(table)
        .groupBy(key)
        .pluck(key)
        .having((_columns, value) => value.ilike("h%"))
    }

    byKey("title")
    byTitle(post, "title")
  })

  test("types a field by its latest selection, as the result does", () => {
    const total: { total?: ReturnType<typeof count> } = {}
    from(post)
      .select(columns => ({
        "0": columns.title,
        total: count(),
      }))
      .select(() => ({
        0: count(),
      }))
      .select(() => total)
      .groupBy("title")
      .having((_columns, selected) => and(selected["0"].gt(1), selected.total.gt(1)))
    from(post)
      .select(columns => ({
        "0": columns.title,
      }))
      .select(() => ({
        0: count(),
      }))
      .groupBy("title")
      // @ts-expect-error The count replaced the text field.
      .having((_columns, selected) => selected["0"].eq("x"))
    const label: { total?: ColumnRefs<typeof post>["title"] } = {}
    from(post)
      .select(() => ({
        total: count(),
      }))
      .select(() => label)
      .groupBy("title")
      // @ts-expect-error The count stays without the optional replacement, and it takes no text.
      .having((_columns, selected) => selected.total.eq("x"))
  })

  test("takes for a field of several types only what each of them takes", () => {
    const pick = (flag: boolean) =>
      from(post)
        .select(() => ({
          value: flag ? sql(t.integer)`1` : sql(t.text)`'x'`,
        }))
        .groupBy("title")
    // @ts-expect-error The integer branch takes no text.
    pick(true).having((_columns, selected) => selected.value.eq("x"))

    const select = (flag: boolean) =>
      flag
        ? from(post).select("title")
        : from(post).select(columns => ({
            title: columns.title,
          }))
    select(true)
      .groupBy("title")
      .having((_columns, selected) => selected.title.eq("x"))

    // Each branch selects a further field, so that TypeScript compares the types of the earlier fields when it reduces their union.
    const expression = from(post)
      .select(() => ({
        value: sql(t.integer)`1`,
      }))
      .select("title")
    const code = from(post)
      .select(() => ({
        value: fixed(1 as number),
      }))
      .select("title")
    const either = (flag: boolean) => (flag ? expression : code)
    // @ts-expect-error A fixed field has no operators.
    either(true).having((_columns, selected) => selected.value.gt(1))
  })
})

describe("orderBy", () => {
  test("keeps the state of the query", () => {
    const base = from(post).select("id").take()
    const sorted = base
      .orderBy("title", { hint: "desc nulls last" })
      .orderBy(columns => [desc(columns.title), columns.id])

    expectTypeOf(sorted).toEqualTypeOf<typeof base>()
  })

  test("accepts columns with directions, also from variables", () => {
    const by = "title" as "title" | "hint"
    const direction = "desc" as "asc" | "desc"
    from(post).orderBy({ [by]: direction }, "id")

    // @ts-expect-error A key names a column.
    from(post).orderBy("heading")
    // @ts-expect-error A direction is lowercase.
    from(post).orderBy({ title: "DESC" })
  })

  test("accepts the keys of the selected fields among columns and callbacks", () => {
    const records = from(post).select("id", columns => ({
      heading: columns.title.lower(),
    }))
    const sorted = records.orderBy(
      "heading",
      { heading: "desc", title: "asc nulls last" },
      columns => columns.id,
      "hint",
    )
    expectTypeOf(sorted).toEqualTypeOf<typeof records>()

    // @ts-expect-error No column or selected field has the key.
    records.orderBy("headin")
    // @ts-expect-error A direction is lowercase.
    records.orderBy({ heading: "DESC" })
    // @ts-expect-error After pluck, a key names only a column.
    records.pluck("title").orderBy("heading")
    // @ts-expect-error After map, a key names only a column.
    records.map(row => row.heading).orderBy("heading")

    const either = flag ? records : from(post).select("id")
    either.orderBy("id")
    // @ts-expect-error Only one of the queries selects the field.
    either.orderBy("heading")
  })

  test("rejects the keys of fields that the query may lack", () => {
    const optional = from(post).select(columns => ({
      ...(flag ? { heading: columns.title } : {}),
      upper: columns.title.upper(),
    }))
    optional.orderBy("title", { upper: "desc" })
    // @ts-expect-error The query may lack the field.
    optional.orderBy("heading")
    // @ts-expect-error The query may lack the field.
    optional.orderBy({ heading: "asc" })

    const inherited = from(post).select(columns => ({
      ...(flag ? { toString: columns.title } : {}),
      other: columns.id,
    }))
    // @ts-expect-error The query may lack the field.
    inherited.orderBy("toString")

    const open = from(post).select(columns => {
      const fields: Record<string, typeof columns.title> = {}
      return fields
    })
    open.orderBy("title")
    // @ts-expect-error The type does not tell the keys of the fields.
    open.orderBy("heading")

    const patterned = from(post).select(columns => {
      const fields: Record<`alias_${string}`, typeof columns.title> = {}
      return fields
    })
    // @ts-expect-error The query may lack the field.
    patterned.orderBy("alias_heading")
  })

  test("types the callback when the queries of a union share a selected field but no columns", () => {
    const stat = declareTable("stat", {
      label: t.text,
    })
    const posts = from(post).select(columns => ({
      sort: columns.title,
    }))
    const stats = from(stat).select(columns => ({
      sort: columns.label,
    }))
    const either = flag ? posts : stats
    either.orderBy("sort", { sort: "desc" }, (_columns, selected) => selected.sort)
  })

  test("lets the callback read a field that a generic function selects", () => {
    function sortByHeading<
      S extends RecordListQueryState<typeof post>,
      Binding extends QueryBinding,
    >(query: SelectQuery<S, Binding>) {
      const named = query.select(columns => ({
        heading: columns.title.lower(),
      }))
      named.orderBy((_columns, selected) => desc(selected.heading), "id")
    }
    sortByHeading(from(post).select("id"))
  })

  test("takes fields named as members of Object", () => {
    const records = from(post).select(columns => ({
      toString: columns.title,
      constructor: columns.id,
      heading: columns.title,
    }))
    records.orderBy({ title: "desc" }, (_columns, selected) => selected.heading)
    records.orderBy("toString", { constructor: "desc", heading: "asc" })
    // @ts-expect-error A direction is lowercase.
    records.orderBy({ toString: "DESC" })
  })

  test("mixes columns and callbacks with the references of each result mode", () => {
    const records = from(post).select("id")
    const values = records.pluck("hint")
    const mapped = records.map(row => row.id)

    const sorted = records.orderBy(
      "title",
      (columns, selected) => [columns.hint, selected.id],
      { hint: "desc" },
      columns => columns.id,
    )
    expectTypeOf(sorted).toEqualTypeOf<typeof records>()
    values.orderBy("id", (_columns, value) => {
      expectTypeOf(value).toEqualTypeOf<AnyExpression<string | null>>()
      return desc(value)
    })
    mapped.orderBy(columns => columns.title, "id")

    const either = flag ? records : values
    expectTypeOf(either.orderBy(columns => columns.hint, "id")).toEqualTypeOf<typeof either>()

    // @ts-expect-error A key after a callback must name a column.
    records.orderBy(columns => columns.id, "heading")
    // @ts-expect-error A callback after a column must return sort keys.
    records.orderBy("title", () => "id")
    // @ts-expect-error Only selected fields are available.
    records.orderBy("title", (_columns, selected) => selected.hint)
    // @ts-expect-error A mapped query has no selected fields.
    mapped.orderBy("title", (_columns, selected) => selected.id)
  })

  test("passes the columns and the expressions of the selected fields to the callback", () => {
    from(post)
      .select("id")
      .select(columns => ({
        heading: columns.title,
        others: from(post).select("id"),
        otherCount: from(post).count(),
      }))
      .orderBy((columns, selected) => {
        expectTypeOf(columns).toEqualTypeOf<ColumnRefs<typeof post>>()
        expectTypeOf(selected).toEqualTypeOf<{
          readonly id: AnyExpression<string>
          readonly heading: AnyExpression<string>
          readonly others: AnyExpression<{ id: string }[]>
          readonly otherCount: AnyExpression<number>
        }>()
        return [
          desc(selected.heading),
          orderBy(columns.hint, "asc nulls first"),
          selected.otherCount,
          sql`random()`,
        ]
      })
  })

  test("passes the expression of the value of a query of values to the callback", () => {
    from(post)
      .pluck("hint")
      .orderBy((_columns, value) => {
        expectTypeOf(value).toEqualTypeOf<AnyExpression<string | null>>()
        return desc(value)
      })
  })

  test("accepts only expressions, queries of one value, and sort keys from the callback", () => {
    from(post).orderBy(columns => [
      from(post).count(),
      desc(from(post).where({ id: columns.id }).get("title")),
      orderBy(from(post).exists(), "desc nulls last"),
    ])

    // @ts-expect-error A sort key is an expression or a query of one value, not a column key.
    from(post).orderBy(() => "title")
    // @ts-expect-error A sort key is an expression or a query of one value, not of an array.
    from(post).orderBy(() => [from(post).pluck("title")])
    // @ts-expect-error A sort key is a query of one value, not of a record.
    from(post).orderBy(() => desc(from(post).select("id").take()))
  })
})

describe("limit and offset", () => {
  test("keep the state of a query of many rows", () => {
    const base = from(post).select("id")
    expectTypeOf(base.limit(10).offset(20)).toEqualTypeOf<typeof base>()

    const second = base.offset(1).take()
    expectTypeOf<Executed<typeof second>>().toEqualTypeOf<{ id: string }>()
  })

  test("reject a query of one row", () => {
    // @ts-expect-error A query of one row has no pagination.
    from(post).take().limit(1)
    // @ts-expect-error A query of one row has no pagination.
    from(post).get("title").offset(1)
  })
})

describe("distinct", () => {
  test("keeps the state of a query of many rows, so that a conditional call assigns back to its variable", () => {
    const base = from(post).select("id")
    expectTypeOf(base.distinct()).toEqualTypeOf<typeof base>()

    let query = base
    query = query.distinct()
    expectTypeOf(query.select("title").take()).toEqualTypeOf(base.select("title").take())
    expectTypeOf(from(post).distinct().pluck("title").distinct().get("id")).toEqualTypeOf(
      from(post).pluck("title").get("id"),
    )
  })

  test("applies to a union of queries", () => {
    const query = Math.random() > 0.5 ? from(post).select("id") : from(post).select("title")
    expectTypeOf(query.distinct()).toEqualTypeOf(query)
  })

  test("rejects a query of one row", () => {
    // @ts-expect-error A query of one row must find a second row to reject it.
    from(post).take().distinct()
    // @ts-expect-error A query of one row must find a second row to reject it.
    from(post).get("title").distinct()
    // @ts-expect-error An aggregate query has one row.
    from(post).count().distinct()
    // @ts-expect-error A query of exists has one row.
    from(post).exists().distinct()
  })
})

describe("distinctOn", () => {
  test("keeps the state of a query of many rows, so that a conditional call assigns back to its variable", () => {
    const base = from(post).select("id")
    expectTypeOf(base.distinctOn("title")).toEqualTypeOf<typeof base>()

    let query = base
    query = query.distinctOn("title", "hint")
    expectTypeOf(query.select("title").take()).toEqualTypeOf(base.select("title").take())
  })

  test("passes the columns and the selected fields to the callback of a query of records, the value to that of pluck, and only the columns to that of map", () => {
    const selected = from(post)
      .select("id")
      .distinctOn((columns, fields) => {
        expectTypeOf(fields.id).toEqualTypeOf<AnyExpression<string>>()
        return [columns.title, fields.id]
      })
    expectTypeOf<Executed<typeof selected>>().toEqualTypeOf<{ id: string }[]>()

    const titles = from(post)
      .pluck("hint")
      .distinctOn((columns, value) => {
        expectTypeOf(value).toEqualTypeOf<AnyExpression<string | null>>()
        return [value, columns.title]
      })
    expectTypeOf<Executed<typeof titles>>().toEqualTypeOf<(string | null)[]>()

    const mapped = from(post)
      .select("title")
      .map(row => row.title.length)
      .distinctOn((...args) => {
        expectTypeOf(args).toEqualTypeOf<[ColumnRefs<typeof post>]>()
        return args[0].title
      })
    expectTypeOf<Executed<typeof mapped>>().toEqualTypeOf<number[]>()
  })

  test("rejects a query of one row and a key that is no column", () => {
    // @ts-expect-error A query of one row must find a second row to reject it.
    from(post).take().distinctOn("title")
    // @ts-expect-error A query of one row must find a second row to reject it.
    from(post).get("title").distinctOn("title")
    // @ts-expect-error An aggregate query has one row.
    from(post).count().distinctOn("title")
    from(post)
      .select(columns => ({
        heading: columns.title,
      }))
      // @ts-expect-error A selected field is no column.
      .distinctOn("heading")
    // @ts-expect-error A key is an expression or a query of one value.
    from(post).distinctOn(() => "title")
  })
})

describe("row locks", () => {
  test("keep the state of a query of any rows, so that a conditional call assigns back to its variable", () => {
    const base = from(post).select("id")
    expectTypeOf(base.forUpdate()).toEqualTypeOf<typeof base>()
    expectTypeOf(base.forNoKeyUpdate()).toEqualTypeOf<typeof base>()
    expectTypeOf(base.forShare()).toEqualTypeOf<typeof base>()
    expectTypeOf(base.forKeyShare()).toEqualTypeOf<typeof base>()

    let query = base
    query = query.forUpdate()
    expectTypeOf(query.select("title").take()).toEqualTypeOf(base.select("title").take())

    const values = from(post).get("title")
    expectTypeOf(values.forUpdate()).toEqualTypeOf<typeof values>()
    const mapped = from(post)
      .select("id")
      .map(({ id }) => id)
    expectTypeOf(mapped.forUpdate()).toEqualTypeOf<typeof mapped>()
  })

  test("apply to a union of queries", () => {
    const query = Math.random() > 0.5 ? from(post).select("id") : from(post).select("title")
    expectTypeOf(query.forUpdate()).toEqualTypeOf(query)
  })

  test("apply to a bound query and to a query in an expression", async () => {
    const id = await db.$transaction(async () => await db.post.take().forUpdate().get("id"))
    expectTypeOf(id).toEqualTypeOf<string>()

    const titled = db.post.where(columns =>
      columns.title.eq(db.post.take().get("title").forShare()),
    )
    expectTypeOf(titled).toEqualTypeOf(db.post)
  })

  test("take either noWait or skipLocked", () => {
    from(post).forUpdate({ noWait: true })
    from(post).forUpdate({ skipLocked: true })
    from(post).forUpdate({ noWait: false, skipLocked: true })
    from(post).forUpdate({ noWait: Math.random() > 0.5 })
    // @ts-expect-error A query either rejects or skips a locked row.
    from(post).forUpdate({ noWait: true, skipLocked: true })
    // @ts-expect-error Not an option.
    from(post).forUpdate({ wait: false })
  })

  test("reject a query that returns no rows of its table", () => {
    // @ts-expect-error An aggregate query returns no rows of its table.
    from(post).count().forUpdate()
    // @ts-expect-error An aggregate query returns no rows of its table.
    from(post).max("title").forShare()
    // @ts-expect-error A query of exists returns no rows of its table.
    from(post).exists().forUpdate()
    // @ts-expect-error An aggregate query that map converts returns no rows of its table.
    from(post).count().map(String).forUpdate()
  })
})

describe("optional", () => {
  test("resolves to undefined without a row", () => {
    const record = from(post).select("id").take().optional()
    expectTypeOf<ResultOf<typeof record>>().toEqualTypeOf<{ id: string }>()
    expectTypeOf<Executed<typeof record>>().toEqualTypeOf<{ id: string } | undefined>()

    const hint = from(post).get("hint").optional()
    expectTypeOf<Executed<typeof hint>>().toEqualTypeOf<string | null | undefined>()

    const bound = db.post.get("title").optional()
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<string | undefined>()
  })

  test("keeps applying when the query changes", () => {
    const before = from(post).take().optional().get("title")
    const after = from(post).take().get("title").optional()

    expectTypeOf<Executed<typeof before>>().toEqualTypeOf<string | undefined>()
    expectTypeOf<Executed<typeof after>>().toEqualTypeOf<string | undefined>()
  })

  test("rejects a query of many rows", () => {
    // @ts-expect-error Only a query of one row is optional.
    from(post).optional()
  })
})

describe("nullable", () => {
  test("resolves to null without a row", () => {
    const record = from(post).select("id").take().nullable()
    expectTypeOf<Executed<typeof record>>().toEqualTypeOf<{ id: string } | null>()

    const bound = db.post.select("title").take().optional().nullable()
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<{ title: string } | null>()
  })

  test("keeps applying when the query selects fields", () => {
    const query = from(post).take().nullable().select("id")
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ id: string } | null>()
  })

  test("rejects a query of many rows and a query of values", () => {
    // @ts-expect-error Only a query of one row resolves to null.
    from(post).nullable()
    // @ts-expect-error The value of a missing row is never null.
    from(post).get("title").nullable()
  })
})

describe("required", () => {
  test("rejects without a row", () => {
    const optional = from(post).select("id").take().optional().required()
    expectTypeOf<Executed<typeof optional>>().toEqualTypeOf<{ id: string }>()

    const nullable = db.post.take().nullable().get("title").required()
    expectTypeOf<Awaited<typeof nullable>>().toEqualTypeOf<string>()
  })

  test("rejects a query of many rows", () => {
    // @ts-expect-error Only a query of one row is required.
    from(post).required()
  })
})

describe("use", () => {
  test("passes the query to the callback and returns the query of the callback", () => {
    const unbound = from(post).use(posts => {
      expectTypeOf(posts).toEqualTypeOf<SelectQuery<InitialQueryState<typeof post>>>()
      return posts.select("id")
    })
    expectTypeOf<Executed<typeof unbound>>().toEqualTypeOf<{ id: string }[]>()
    expectTypeOf<Awaited<typeof unbound>>().toEqualTypeOf<typeof unbound>()

    const bound = db.post.use(posts => posts.select("id")).take()
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<{ id: string }>()
  })

  test("continues the chain after branches that leave the same state", () => {
    const pick = (published: boolean) =>
      db.post.use(posts => (published ? posts.where({ title: "First" }) : posts)).select("id")

    expectTypeOf<Awaited<ReturnType<typeof pick>>>().toEqualTypeOf<{ id: string }[]>()
  })

  test("selects a field after a branch that may have selected it", () => {
    const pick = (withTitle: boolean) =>
      db.post.use(posts => (withTitle ? posts.select("title") : posts)).select("title")

    expectTypeOf<Awaited<ReturnType<typeof pick>>>().toEqualTypeOf<{ title: string }[]>()
  })

  test("keeps only methods that keep the state after branches that leave different states", () => {
    const pick = (single: boolean) =>
      db.post.use(posts => (single ? posts.select("id").take() : posts.select("title")))

    const query = pick(true).where({ title: "First" }).orderBy("id")
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<{ id: string } | { title: string }[]>()
    // @ts-expect-error A method that changes the state takes a query of one state.
    query.select("hint")
    // @ts-expect-error A method that changes the state takes a query of one state.
    query.take()
  })

  test("passes a query with either binding, which may execute", () => {
    const posts: SelectQuery<InitialQueryState<typeof post>, QueryBinding> = db.post

    const titles = posts.use(either => either.pluck("title"))
    expectTypeOf<Executed<typeof titles>>().toEqualTypeOf<string[]>()
    posts.use(either => {
      // @ts-expect-error A query with either binding may execute when awaited.
      void (async () => await either)()
      return either
    })
  })

  test("rejects a result other than a query with the same binding", () => {
    // @ts-expect-error The callback returns a query, not a Promise.
    db.post.use(async posts => posts.select("id"))
    // @ts-expect-error The callback returns a query.
    from(post).use(() => 1)
    // @ts-expect-error A query of a Db cannot become unbound.
    db.post.use(() => from(post))
    // @ts-expect-error An unbound query cannot become bound to a Db.
    from(post).use(() => db.post)
  })
})
