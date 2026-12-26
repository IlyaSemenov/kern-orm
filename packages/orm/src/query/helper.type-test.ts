import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { count, sum } from "../expression/aggregates"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import { defineHelper } from "./helper"
import { desc } from "./order"
import type { QueryResult } from "./rows"
import type { AnySelectQuery, ResultOf, SelectQuery } from "./select"
import { from } from "./select"
import type { NestedQuery } from "./selection"
import type { EmptyRecord, InitialQueryState, QueryStateOf, StateOf } from "./state"

declare const flag: boolean

const form = declareTable("form", {
  id: t.uuid,
  name: t.text,
  ownerId: t.uuid,
  published: t.boolean,
})
const field = declareTable("field", {
  id: t.uuid,
})

const schema = defineSchema({ form, field })
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

/** Result of executing query `Q`. */
type Executed<Q extends AnySelectQuery> = QueryResult<StateOf<Q>>

const withName = defineHelper(schema.form, form => form.where({ published: true }).select("name"))
const first = defineHelper(schema.form, form => form.where({ published: true }).take())

describe("defineHelper", () => {
  test("defines a helper for bound and unbound queries, applied with use or by a call", () => {
    const bound = db.form.select("id").use(withName)
    expectTypeOf<Awaited<typeof bound>>().toEqualTypeOf<{ id: string; name: string }[]>()

    const unbound = schema.form.select("id").use(withName)
    expectTypeOf<Executed<typeof unbound>>().toEqualTypeOf<{ id: string; name: string }[]>()
    expectTypeOf<Awaited<typeof unbound>>().toEqualTypeOf<typeof unbound>()

    const called = withName(db.form.select("id"))
    expectTypeOf<Awaited<typeof called>>().toEqualTypeOf<{ id: string; name: string }[]>()
  })

  test("defines a helper of a table, a table of a schema, or a table of a Db", () => {
    const ofTable = defineHelper(form, form => form.where({ published: true }))
    const ofDb = defineHelper(db.form, form =>
      form.select(columns => ({
        upper: sql(t.text)`upper(${columns.name})`,
      })),
    )

    const query = schema.form.select("id").use(ofTable).use(ofDb)
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ id: string; upper: string }[]>()
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<typeof query>()
  })

  test("replaces field types through repeated selections and helpers", () => {
    const withNameLength = defineHelper(schema.form, form =>
      form.select("name").select(columns => ({
        name: sql(t.integer)`length(${columns.name})`,
      })),
    )
    const query = db.form.select("id", "name").use(withNameLength)
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<{ id: string; name: number }[]>()

    const named = query.use(withName).use(withName)
    expectTypeOf<Awaited<typeof named>>().toEqualTypeOf<{ id: string; name: string }[]>()
    const called = withNameLength(schema.form.select("name"))
    expectTypeOf<Executed<typeof called>>().toEqualTypeOf<{ name: number }[]>()
  })

  test("replaces selected fields with values and keeps their type through further clauses", () => {
    const names = defineHelper(db.form, query => query.orderBy("id").pluck("name"))
    const name = defineHelper(form, query => query.get("name"))
    const nested = defineHelper(form, query => query.use(withName).use(names))
    const selected = db.form.select("id").use(nested)

    expectTypeOf<Awaited<typeof selected>>().toEqualTypeOf<string[]>()
    expectTypeOf<ResultOf<typeof names>>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof name>>().toEqualTypeOf<string>()
    expectTypeOf(selected.use(first)).resolves.toEqualTypeOf<string>()
    expectTypeOf(selected.map(value => value.length)).resolves.toEqualTypeOf<number[]>()
    expectTypeOf(selected.get("published")).resolves.toEqualTypeOf<boolean>()
    expectTypeOf(name(db.form)).resolves.toEqualTypeOf<string>()
    expectTypeOf(db.form.take().nullable().use(names)).resolves.toEqualTypeOf<string | undefined>()
    expectTypeOf(db.form.take().optional().use(name)).resolves.toEqualTypeOf<string | undefined>()
    db.form.use(name).expr().ilike("a%")
    // @ts-expect-error A text value needs a text fallback.
    selected.coalesce(1)
    // @ts-expect-error A helper of values leaves no record to select fields of.
    selected.select("id")
    // @ts-expect-error The callback receives a string.
    selected.map(row => row.name)
    // @ts-expect-error A helper cannot select fields on a query of values.
    selected.use(withName)
    // @ts-expect-error A helper of map needs records.
    selected.use(defineHelper(form, query => query.map(String)))
    // @ts-expect-error A helper of values needs records.
    selected.use(names)
    // @ts-expect-error A helper cannot replace an aggregate.
    db.form.count().use(name)
    // @ts-expect-error A helper cannot replace converted rows.
    selected.map(String).use(names)
  })

  test("keeps a branch returning values apart from a branch that keeps the selected fields", () => {
    const maybeNames = defineHelper(form, (query, values: boolean) =>
      values ? query.pluck("name") : query,
    )
    const result = db.form.select("id").use(maybeNames, flag)
    expectTypeOf<Awaited<typeof result>>().toEqualTypeOf<{ id: string }[] | string[]>()
    // @ts-expect-error Every branch must accept the query.
    db.form.pluck("id").use(maybeNames, flag)
    // @ts-expect-error A branch returns an aggregate query.
    defineHelper(form, query => (flag ? query.get("name") : query.count()))
  })

  test("applies take, optional, and nullable to the rows of the query", () => {
    const one = db.form.select("id").use(first)
    expectTypeOf<Awaited<typeof one>>().toEqualTypeOf<{ id: string }>()

    const optional = defineHelper(schema.form, form => form.take().optional())
    const record = db.form.select("id").use(optional)
    expectTypeOf<Awaited<typeof record>>().toEqualTypeOf<{ id: string } | undefined>()

    const value = db.form.get("name").optional().use(first)
    expectTypeOf<Awaited<typeof value>>().toEqualTypeOf<string | undefined>()

    const nullable = defineHelper(schema.form, form => form.take().nullable())
    const nullableRecord = db.form.select("id").take().optional().use(nullable)
    expectTypeOf<Awaited<typeof nullableRecord>>().toEqualTypeOf<{ id: string } | null>()
  })

  test("keeps the rows mode of a query of one row through a filter before or after take", () => {
    const takenFirst = defineHelper(schema.form, form => form.take().where({ published: true }))

    const many = db.form.select("id").use(first)
    expectTypeOf<Awaited<typeof many>>().toEqualTypeOf<{ id: string }>()
    const takenMany = db.form.select("id").use(takenFirst)
    expectTypeOf<Awaited<typeof takenMany>>().toEqualTypeOf<{ id: string }>()
    const record = db.form.select("id").take().optional().use(first)
    expectTypeOf<Awaited<typeof record>>().toEqualTypeOf<{ id: string } | undefined>()
    const takenRecord = db.form.select("id").take().optional().use(takenFirst)
    expectTypeOf<Awaited<typeof takenRecord>>().toEqualTypeOf<{ id: string } | undefined>()
    const value = db.form.get("name").optional().use(first)
    expectTypeOf<Awaited<typeof value>>().toEqualTypeOf<string | undefined>()
    const takenValue = db.form.get("name").optional().use(takenFirst)
    expectTypeOf<Awaited<typeof takenValue>>().toEqualTypeOf<string | undefined>()
  })

  test("keeps the rows mode of a query of one row through a filter after map", () => {
    const published = defineHelper(schema.form, (form, all: boolean) =>
      all ? form : form.where({ published: true }),
    )
    const nameLength = defineHelper(schema.form, form =>
      form
        .select("name")
        .map(row => row.name.length)
        .take()
        .where({ published: true }),
    )
    const maybeNameLength = defineHelper(schema.form, (form, all: boolean) =>
      form
        .select("name")
        .map(row => row.name.length)
        .take()
        .use(published, all)
        .where({ name: "Survey" }),
    )

    const many = db.form.use(nameLength)
    expectTypeOf<Awaited<typeof many>>().toEqualTypeOf<number>()
    const optional = db.form.take().optional().use(nameLength)
    expectTypeOf<Awaited<typeof optional>>().toEqualTypeOf<number | undefined>()
    const maybeFiltered = db.form.take().optional().use(maybeNameLength, flag)
    expectTypeOf<Awaited<typeof maybeFiltered>>().toEqualTypeOf<number | undefined>()
  })

  test("types required like take, keeping the rows mode of a query of one row", () => {
    const required = defineHelper(schema.form, form => form.take().optional().required())

    const many = db.form.select("id").use(required)
    expectTypeOf<Awaited<typeof many>>().toEqualTypeOf<{ id: string }>()
    // The helper rejects without a row, but its result type still includes undefined.
    const optional = db.form.select("id").take().optional().use(required)
    expectTypeOf<Awaited<typeof optional>>().toEqualTypeOf<{ id: string } | undefined>()
  })

  test("sorts and paginates the rows of the query", () => {
    const page = defineHelper(schema.form, (form, size: number) =>
      form
        .select("name")
        .orderBy((_columns, selected) => desc(selected.name))
        .limit(size),
    )

    const forms = db.form.select("id").use(page, 10)
    expectTypeOf<Awaited<typeof forms>>().toEqualTypeOf<{ id: string; name: string }[]>()
  })

  test("removes the duplicates of the rows of the query", () => {
    const unique = defineHelper(schema.form, form => form.select("name").distinct())

    const forms = db.form.use(unique)
    expectTypeOf<Awaited<typeof forms>>().toEqualTypeOf<{ name: string }[]>()
  })

  test("groups the rows and rejects aggregate or mapped queries", () => {
    const grouped = defineHelper(schema.form, form => form.groupBy("name"))
    const filtered = defineHelper(schema.form, form =>
      form.groupBy("name").having(() => count().gt(1)),
    )

    const forms = db.form.select("name").use(grouped)
    const filteredForms = db.form.select("name").use(filtered)
    expectTypeOf<Awaited<typeof forms>>().toEqualTypeOf<{ name: string }[]>()
    expectTypeOf<Awaited<typeof filteredForms>>().toEqualTypeOf<{ name: string }[]>()

    // @ts-expect-error groupBy rejects an aggregate query.
    db.form.count().use(grouped)
    // @ts-expect-error groupBy rejects a query of exists.
    db.form.exists().use(grouped)
    const mapped = db.form.select("name").map(row => row.name)
    // @ts-expect-error groupBy rejects a converted query.
    mapped.use(grouped)
    db.form.forUpdate().use(grouped)
  })

  test("carries grouping and aggregate fields through helpers in either order", () => {
    const grouped = defineHelper(form, query => query.groupBy("name"))
    const totals = defineHelper(form, query =>
      query.select(columns => ({
        total: sum(columns.name.length()),
      })),
    )
    const before = from(form).use(totals).use(grouped)
    const after = from(form).use(grouped).use(totals)
    const direct = from(form).groupBy("name").use(totals)
    const later = from(form).use(totals).groupBy("name")
    expectTypeOf<ResultOf<typeof before>>().toEqualTypeOf<{ total: number }>()
    expectTypeOf<ResultOf<typeof after>>().toEqualTypeOf<{ total: number }>()
    expectTypeOf<ResultOf<typeof direct>>().toEqualTypeOf<{ total: number }>()
    expectTypeOf<ResultOf<typeof later>>().toEqualTypeOf<{ total: number }>()
    const mapped = defineHelper(form, query =>
      query.groupBy("name").map(row => ({ ...row, isMapped: true })),
    )
    const converted = from(form).use(totals).use(mapped)
    expectTypeOf<ResultOf<typeof converted>>().toEqualTypeOf<{ total: number; isMapped: boolean }>()
    const conditional = defineHelper(form, (query, group: boolean) =>
      group ? query.groupBy("name") : query,
    )
    const maybe = from(form).use(conditional, true).use(totals)
    expectTypeOf<ResultOf<typeof maybe>>().toEqualTypeOf<{ total: number | null }>()
  })

  test("narrows the selected value of a helper grouped before or after it", () => {
    const total = defineHelper(form, query => query.pluck(columns => sum(columns.name.length())))
    const before = db.form.groupBy("name").use(total)
    const after = db.form.use(total).groupBy("name")
    expectTypeOf<ResultOf<typeof total>>().toEqualTypeOf<number | null>()
    expectTypeOf<ResultOf<typeof before>>().toEqualTypeOf<number>()
    expectTypeOf<ResultOf<typeof after>>().toEqualTypeOf<number>()
  })

  test("tells the value of an aggregate that a group may lack from one that it always has", () => {
    const pluckTotal = defineHelper(form, query => query.pluck(row => sum(row.name.length())))
    const pluckPartial = defineHelper(form, query =>
      query.pluck(row => sum(row.name.length(), { filter: row.published })),
    )
    const getTotal = defineHelper(form, query => query.get(row => sum(row.name.length())))
    const getPartial = defineHelper(form, query =>
      query.get(row => sum(row.name.length(), { filter: row.published })),
    )
    const groups = db.form.groupBy("name")

    // @ts-expect-error A group without rows that pass the filter has no value.
    const plucking: typeof pluckTotal = pluckPartial
    // @ts-expect-error A group without rows that pass the filter has no value.
    const getting: typeof getTotal = getPartial
    void [plucking, getting]

    const chosen = groups.use(query => (flag ? query.use(pluckTotal) : query.use(pluckPartial)))
    expectTypeOf<ResultOf<typeof chosen>>().toEqualTypeOf<number | null>()
    const chosenOne = groups.use(query => (flag ? query.use(getTotal) : query.use(getPartial)))
    expectTypeOf<ResultOf<typeof chosenOne>>().toEqualTypeOf<number | null>()
  })

  test("locks the rows of the query", () => {
    const locked = defineHelper(schema.form, form => form.select("name").forUpdate())

    const forms = db.form.select("id").use(locked)
    expectTypeOf<Awaited<typeof forms>>().toEqualTypeOf<{ id: string; name: string }[]>()
  })

  test("applies a helper that adds fields to a query of any result", () => {
    /** State of a query over forms of any result. */
    interface AnyResultState extends InitialQueryState<typeof form> {
      // oxlint-disable-next-line typescript/no-explicit-any -- a query of any result
      readonly result: any
    }
    const query: SelectQuery<AnyResultState> = schema.form.select("id")

    const named = query.use(withName)
    expectTypeOf<ResultOf<typeof named>>().toBeAny()
  })

  test("applies helpers in a function generic over a state that accepts them", () => {
    const nullable = defineHelper(schema.form, form => form.take().nullable())
    function applyHelpers<
      S extends QueryStateOf<typeof form> & { readonly value: false },
      Binding extends QueryBinding,
    >(query: SelectQuery<S, Binding>) {
      return {
        used: query.use(withName),
        called: withName(query),
        nullable: query.use(nullable),
      }
    }
    const applied = applyHelpers(db.form.select("id"))
    expectTypeOf<Awaited<typeof applied.used>>().toEqualTypeOf<{ id: string; name: string }[]>()
    expectTypeOf<Awaited<typeof applied.called>>().toEqualTypeOf<{ id: string; name: string }[]>()
    expectTypeOf<Awaited<typeof applied.nullable>>().toEqualTypeOf<{ id: string } | null>()

    function applyToValues<S extends QueryStateOf<typeof form>, Binding extends QueryBinding>(
      query: SelectQuery<S, Binding>,
    ) {
      // @ts-expect-error The query may be a query of values.
      void query.use(withName)
      return query.use(first)
    }
    const value = applyToValues(db.form.pluck("name"))
    expectTypeOf<Awaited<typeof value>>().toEqualTypeOf<string>()
  })

  test("applies a helper that adds no fields to a query of values", () => {
    const names = db.form.pluck("name").use(first)
    expectTypeOf<Awaited<typeof names>>().toEqualTypeOf<string>()
  })

  test("keeps an aggregate query through a helper, and aggregates a query of values after one", () => {
    const published = defineHelper(schema.form, form => form.where({ published: true }))

    const count = db.form.pluck("name").use(published).count()
    expectTypeOf<Awaited<typeof count>>().toEqualTypeOf<number>()
    const publishedCount = db.form.count().use(published)
    // @ts-expect-error A query of an aggregate cannot replace it with a value of the rows.
    void publishedCount.get("name")
  })

  test("applies helpers in a chain", () => {
    const chained = db.form.use(withName).use(first).select("id")
    expectTypeOf<Awaited<typeof chained>>().toEqualTypeOf<{ name: string; id: string }>()
  })

  test("applies a helper inside another helper", () => {
    const withNameAndId = defineHelper(schema.form, form => form.use(withName).select("id"))
    const fields = db.form.select("ownerId").use(withNameAndId)
    expectTypeOf<Awaited<typeof fields>>().toEqualTypeOf<
      { ownerId: string; name: string; id: string }[]
    >()

    const firstWithId = defineHelper(schema.form, form => withName(form).use(first).select("id"))
    const record = db.form.select("ownerId").use(firstWithId)
    expectTypeOf<Awaited<typeof record>>().toEqualTypeOf<{
      ownerId: string
      name: string
      id: string
    }>()

    const ownedBy = defineHelper(schema.form, (form, ownerId: string) => form.where({ ownerId }))
    const ownedNames = defineHelper(schema.form, (form, ownerId: string) =>
      form.use(ownedBy, ownerId).use(withName),
    )
    const names = db.form.select("id").use(ownedNames, "owner-id")
    expectTypeOf<Awaited<typeof names>>().toEqualTypeOf<{ id: string; name: string }[]>()

    // @ts-expect-error A helper cannot clear the fields that an inner helper added.
    defineHelper(schema.form, form => form.use(withName).clearSelect())
  })

  test("gives the union of the queries of branches that leave different rows", () => {
    const pick = (single: boolean) =>
      defineHelper(schema.form, form => (single ? form.select("name").take() : form.select("name")))

    const query = db.form.select("id").use(pick(true))
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<
      { id: string; name: string } | { id: string; name: string }[]
    >()
  })

  test("keeps a branch that may replace an input field, including through another helper", () => {
    const maybeWithName = defineHelper(schema.form, (form, withName: boolean) =>
      withName ? form.select("name") : form,
    )
    const nested = defineHelper(schema.form, (form, withName: boolean) =>
      form.use(maybeWithName, withName),
    )
    const query = db.form.select(() => ({
      name: sql(t.integer)`1`,
    }))
    const used = query.use(maybeWithName, true)
    const called = maybeWithName(query, true)
    const composed = query.use(nested, true)

    expectTypeOf<Awaited<typeof used>>().toEqualTypeOf<{ name: string }[] | { name: number }[]>()
    expectTypeOf<Awaited<typeof called>>().toEqualTypeOf<Awaited<typeof used>>()
    expectTypeOf<Awaited<typeof composed>>().toEqualTypeOf<Awaited<typeof used>>()

    // @ts-expect-error A branch selects fields on a query of values.
    db.form.get("id").use(maybeWithName, true)
  })

  test("keeps branches selecting a field and a superset of those fields", () => {
    const withIdentity = defineHelper(schema.form, (form, withName: boolean) =>
      withName ? form.select("id", "name") : form.select("id"),
    )
    const query = db.form
      .select(columns => ({
        name: sql(t.integer)`1`,
        ownerId: columns.ownerId,
      }))
      .use(withIdentity, true)

    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<
      | { id: string; name: number; ownerId: string }[]
      | { id: string; name: string; ownerId: string }[]
    >()
  })

  test("gives the type of a record of the fields that the helper selects with ResultOf", () => {
    expectTypeOf<ResultOf<typeof withName>>().toEqualTypeOf<{ name: string }>()
    expectTypeOf<ResultOf<typeof first>>().toEqualTypeOf<EmptyRecord>()

    const one = defineHelper(schema.form, form => form.select("id", "name").take().optional())
    expectTypeOf<ResultOf<typeof one>>().toEqualTypeOf<{ id: string; name: string }>()

    const slug = defineHelper(schema.form, form =>
      form.select("id", "name").map(row => ({ id: row.id, slug: row.name.toLowerCase() })),
    )
    expectTypeOf<ResultOf<typeof slug>>().toEqualTypeOf<{ id: string; slug: string }>()

    const pick = defineHelper(schema.form, (form, named: boolean) =>
      named ? form.select("name") : form.select("ownerId"),
    )
    expectTypeOf<ResultOf<typeof pick>>().toEqualTypeOf<{ name: string } | { ownerId: string }>()
    const length = defineHelper(schema.form, (form, mapped: boolean) =>
      mapped ? form.select("name").map(row => row.name.length) : form.select("name"),
    )
    expectTypeOf<ResultOf<typeof length>>().toEqualTypeOf<number | { name: string }>()

    // @ts-expect-error ResultOf takes a query or a helper.
    expectTypeOf<ResultOf<(query: number) => number>>().toBeNever()
  })

  test("passes further arguments of the helper", () => {
    const ownedBy = defineHelper(schema.form, (form, ownerId: string) => form.where({ ownerId }))

    const used = db.form.select("id").use(ownedBy, "owner-id")
    expectTypeOf<Awaited<typeof used>>().toEqualTypeOf<{ id: string }[]>()
    const called = ownedBy(db.form.select("id"), "owner-id")
    expectTypeOf<Awaited<typeof called>>().toEqualTypeOf<{ id: string }[]>()

    // @ts-expect-error The argument is a string.
    db.form.use(ownedBy, 1)
    // @ts-expect-error The helper takes an argument.
    db.form.use(ownedBy)
    // @ts-expect-error The helper takes an argument.
    ownedBy(db.form)
  })

  test("passes a query with either binding to the helper", () => {
    defineHelper(schema.form, form => {
      // @ts-expect-error A query with either binding may execute when awaited.
      void (async () => await form)()
      return form
    })
  })

  test("rejects a query that does not accept the effect of the helper", () => {
    // @ts-expect-error A helper cannot select fields on a query of values.
    db.form.pluck("id").use(withName)
    // @ts-expect-error The helper applies to queries over forms.
    db.field.use(withName)

    const pick = (single: boolean) =>
      defineHelper(schema.form, form => (single ? form.take() : form.select("name")))
    // @ts-expect-error A branch selects fields on a query of values.
    db.form.get("name").use(pick(true))
    // @ts-expect-error A branch selects fields on a query of values.
    pick(true)(db.form.get("name"))

    const nullable = defineHelper(schema.form, form => form.take().nullable())
    // @ts-expect-error The value of a missing row is never null.
    db.form.get("name").use(nullable)
  })

  test("rejects a helper with a different effect in place of a helper", () => {
    const all = defineHelper(schema.form, form => form)
    const published = defineHelper(schema.form, form => form.where({ published: true }))
    const select = defineHelper(schema.form, form => form.select("name"))
    const take = defineHelper(schema.form, form => form.take())

    // @ts-expect-error The helper selects no field.
    const selecting: typeof select = all
    // @ts-expect-error The helper selects a field, so an insert returns a record with it.
    const same: typeof all = select
    // @ts-expect-error The helper gives a list.
    const taking: typeof take = all
    // @ts-expect-error The helper filters, so the record of a required relation may be missing.
    const keeping: typeof all = published
    // @ts-expect-error The helpers give different rows.
    db.form.use(flag ? take : all)
    void [selecting, same, taking, keeping]
  })

  test("rejects a helper that may select or add a field in place of one that does not", () => {
    const all = defineHelper(schema.form, form => form)
    const maybeSelect = defineHelper(schema.form, form => (flag ? form.select("name") : form))
    const selectId = defineHelper(schema.form, form => form.select("id"))
    const selectIdMaybeName = defineHelper(schema.form, form =>
      form.select(columns => ({
        id: columns.id,
        ...(flag ? { name: columns.name } : undefined),
      })),
    )
    const copy = defineHelper(schema.form, form => form.map(record => ({ ...record })))
    const maybeAdd = defineHelper(schema.form, form =>
      form.map(record => ({ ...record, ...(flag ? { name: "Survey" } : undefined) })),
    )

    // @ts-expect-error A branch of the helper selects a field.
    const branch: typeof all = maybeSelect
    // @ts-expect-error The helper may select another field.
    const optional: typeof selectId = selectIdMaybeName
    // @ts-expect-error The helper may add a field.
    const added: typeof copy = maybeAdd
    void [branch, optional, added]
  })

  test("accepts a helper that selects a column in a callback where one that selects it by its key is expected", () => {
    const selectName = defineHelper(schema.form, form => form.select("name"))
    const selectColumn = defineHelper(schema.form, form =>
      form.select(columns => ({
        name: columns.name,
      })),
    )
    const pluckName = defineHelper(schema.form, form => form.pluck("name"))
    const pluckColumn = defineHelper(schema.form, form => form.pluck(columns => columns.name))

    const helpers: (typeof selectName)[] = [selectName, selectColumn]
    const values: (typeof pluckName)[] = [pluckName, pluckColumn]
    void [helpers, values]
    db.form.use(flag ? selectName : selectColumn).select("id")
  })

  test("applies a choice between helpers in a callback, or as the argument where one type fits both", async () => {
    const all = defineHelper(schema.form, form => form)
    const published = defineHelper(schema.form, form => form.where({ published: true }))
    const sorted = defineHelper(schema.form, form => form.orderBy("name"))
    const selectName = defineHelper(schema.form, form => form.select("name"))
    const selectId = defineHelper(schema.form, form => form.select("id"))
    const take = defineHelper(schema.form, form => form.take().select("name"))

    expectTypeOf(
      await db.form.use(form => (flag ? form.use(selectName) : form.use(selectId))),
    ).toEqualTypeOf<{ name: string }[] | { id: string }[]>()
    expectTypeOf(
      await db.form.use(form => (flag ? form.use(take) : form.use(selectName))),
    ).toEqualTypeOf<{ name: string } | { name: string }[]>()
    expectTypeOf(await db.form.use(flag ? published : all).select("id")).toEqualTypeOf<
      { id: string }[]
    >()
    expectTypeOf(await db.form.use(flag ? sorted : all).select("id")).toEqualTypeOf<
      { id: string }[]
    >()
  })

  test("rejects a helper that clears the selection or returns an aggregate or another query", () => {
    // @ts-expect-error A helper cannot clear the selection.
    defineHelper(schema.form, form => form.clearSelect().select("name"))
    // @ts-expect-error A helper cannot return a query of exists.
    defineHelper(schema.form, form => form.exists())
    // @ts-expect-error A helper cannot return a query of the number of rows.
    defineHelper(schema.form, form => form.count())
    // @ts-expect-error A helper cannot return a query of an aggregate.
    defineHelper(schema.form, form => form.max("name"))
    // @ts-expect-error A helper cannot return a query it did not receive.
    defineHelper(schema.form, () => schema.form.select("name"))
    // @ts-expect-error A value must also come from the query the helper receives.
    defineHelper(schema.form, () => db.form.pluck("name"))
    const pick = (clear: boolean) =>
      // @ts-expect-error Every branch keeps the selection.
      defineHelper(schema.form, form => (clear ? form.take().clearSelect() : form))
    void pick
  })

  test("keeps the query of a value of any type distinct from a query of records", () => {
    const document = declareTable("document", {
      // oxlint-disable-next-line typescript/no-explicit-any -- a column of values of any type
      payload: t.json.of<any>(),
    })
    const payloads = defineHelper(document, query => query.pluck("payload"))
    const query = from(document).use(payloads)
    expectTypeOf<ResultOf<typeof query>>().toBeAny()
    // @ts-expect-error Even a value of any type is not a record.
    query.select("payload")
  })

  test("rejects a callback that does not return a query", () => {
    // @ts-expect-error The callback returns a query, not a Promise.
    defineHelper(schema.form, async form => form)
  })
})

describe("queries of relations", () => {
  const keyedForm = declareTable("form", {
    id: t.uuid.primaryKey(),
    name: t.text,
    published: t.boolean,
    parentId: t.uuid.nullable(),
  })
  const formField = declareTable("form_field", {
    id: t.uuid,
    formId: t.uuid,
  })
  const forms = defineSchema({ form: keyedForm, field: formField }).$relations({
    form: {
      parent: one(keyedForm, { from: "parentId", to: "id" }),
      fields: many(formField, { from: "id", to: "formId" }),
    },
    field: {
      form: one(keyedForm, { from: "formId", to: "id", required: true }),
    },
  })
  const published = defineHelper(forms.form, form => form.where({ published: true }))

  test("keeps one value for a required relation and makes a missing row optional", () => {
    const names = defineHelper(forms.form, query => query.pluck("name"))
    const publishedName = defineHelper(forms.form, query => query.use(published).get("name"))
    const fields = forms.field.select(field => ({
      name: field.form.use(names),
      published: field.form.use(publishedName),
      filtered: field.form.use(names).use(published),
    }))
    const parents = forms.form.select(form => ({
      name: form.parent.use(names),
    }))
    expectTypeOf<Executed<typeof fields>>().toEqualTypeOf<
      { name: string; published: string | undefined; filtered: string | undefined }[]
    >()
    expectTypeOf<Executed<typeof parents>>().toEqualTypeOf<{ name: string | undefined }[]>()
  })

  test("keeps the record of a required relation unless the helper filters", () => {
    const withName = defineHelper(forms.form, form => form.select("name"))
    const withPublished = defineHelper(forms.form, form => form.use(published))
    const firstPublished = defineHelper(forms.form, form => form.where({ published: true }).take())
    const takenPublished = defineHelper(forms.form, form => form.take().where({ published: true }))
    const takenWithPublished = defineHelper(forms.form, form => form.take().use(published))
    const query = forms.field.select(field => ({
      form: field.form.use(withName),
      published: field.form.use(published).select("name"),
      publishedName: field.form.get("name").use(published),
      inner: field.form.use(withPublished).select("name"),
      firstPublished: field.form.use(firstPublished).select("name"),
      takenPublished: field.form.use(takenPublished).select("name"),
      takenInner: field.form.use(takenWithPublished).select("name"),
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      {
        form: { name: string }
        published: { name: string } | null
        publishedName: string | undefined
        inner: { name: string } | null
        firstPublished: { name: string } | null
        takenPublished: { name: string } | null
        takenInner: { name: string } | null
      }[]
    >()
  })

  test("gives one query of a required relation after a helper that filters in some branches", () => {
    const maybePublished = defineHelper(forms.form, (form, all: boolean) =>
      all ? form : form.where({ published: true }),
    )
    const nested = defineHelper(forms.form, (form, all: boolean) => form.use(maybePublished, all))
    const taken = defineHelper(forms.form, (form, all: boolean) =>
      all ? form.take() : form.where({ published: true }),
    )
    const withName = defineHelper(forms.form, (form, all: boolean) =>
      all ? form.select("name") : form.where({ published: true }).select("name"),
    )
    const query = forms.field
      .where(field => field.form.use(maybePublished, flag).exists())
      .select(field => ({
        form: field.form.use(maybePublished, flag).select("name"),
        called: maybePublished(field.form, flag).where({ name: "Survey" }).select("name"),
        nested: field.form.use(nested, flag).select("name"),
        taken: field.form.use(taken, flag).select("name"),
        withName: field.form.use(withName, flag).select("id"),
        name: field.form.use(maybePublished, flag).get("name"),
        // A filter after map gives null without a row of a query that the helper did not filter.
        mapped: field.form
          .get("name")
          .use(maybePublished, flag)
          .map(name => name.length)
          .none(),
      }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      {
        form: { name: string } | null
        called: { name: string } | null
        nested: { name: string } | null
        taken: { name: string } | null
        withName: { name: string; id: string } | null
        name: string | undefined
        mapped: number | null | undefined
      }[]
    >()
  })

  test("gives one query of a relation many or an optional relation one after a helper that filters in some branches", () => {
    const maybePublished = defineHelper(forms.form, (form, all: boolean) =>
      all ? form : form.where({ published: true }),
    )
    const maybeOfForm = defineHelper(forms.field, (field, formId: string | undefined) =>
      formId === undefined ? field : field.where({ formId }),
    )
    const query = forms.form.select(form => ({
      parent: form.parent.use(maybePublished, flag).select("name"),
      fieldIds: form.fields.use(maybeOfForm, "form-id").pluck("id"),
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<
      { parent: { name: string } | null; fieldIds: string[] }[]
    >()
  })

  test("keeps the rows of a branch beside one that returns undefined without a row", () => {
    const maybeOptional = defineHelper(forms.form, (form, optional: boolean) =>
      optional ? form.select("name").take().optional() : form.select("name"),
    )
    const query = forms.field.select(field => ({
      form: field.form.use(maybeOptional, flag),
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ form: { name: string } | undefined }[]>()
  })

  test("makes a value of type never of a required relation optional when the helper filters", () => {
    const failing = t.text.transform({
      decode: (): never => {
        throw new Error("Not decodable")
      },
    })
    const query = forms.field.select(field => ({
      value: field.form.get(() => sql(failing)`'x'`).use(published),
    }))

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ value: undefined }[]>()
  })

  test("makes a value of a query of any result of a required relation optional when the helper filters", () => {
    const query = forms.field.select(field => {
      // oxlint-disable-next-line typescript/no-explicit-any -- a query of any result
      const form: SelectQuery<
        Omit<StateOf<typeof field.form>, "result"> & { readonly result: any }
      > = field.form
      return {
        name: form.use(published).get("name"),
      }
    })

    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ name: string | undefined }[]>()
  })

  test("types required like a filter, making the record of a required relation nullable", () => {
    const required = defineHelper(forms.form, form => form.take().required())
    const query = forms.field.select(field => ({
      form: field.form.use(required).select("name"),
    }))

    // The helper rejects without a record, but its result type includes null.
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ form: { name: string } | null }[]>()
  })
})

describe("relations", () => {
  const formField = declareTable("form_field", {
    id: t.uuid,
    formId: t.uuid,
  })
  const forms = defineSchema({ form, field: formField }).$relations({
    form: {
      fields: many(formField, { from: "id", to: "formId" }),
    },
  })
  const answer = declareTable("answer", {
    fieldId: t.uuid,
    value: t.text,
  })
  const tenant = defineSchema(forms, { answer }).$relations({
    field: {
      answers: many(answer, { from: "id", to: "fieldId" }),
    },
  })
  const tenantDb = bindSchema(tenant, createDatabase({ driver: createRecordingDriver().driver }))
  const withFields = defineHelper(forms.form, form =>
    form.select(columns => ({
      fields: columns.fields.select("id"),
    })),
  )

  test("selects the relations of the schema of the query it is defined with", () => {
    const query = tenantDb.form.select("name").use(withFields)
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<
      { name: string; fields: { id: string }[] }[]
    >()

    const nested = defineHelper(tenant.field, field =>
      field.select(columns => ({
        answers: columns.answers.pluck("value"),
      })),
    )
    const answers = tenantDb.form.select(form => ({
      fields: form.fields.use(nested),
    }))
    expectTypeOf<Awaited<typeof answers>>().toEqualTypeOf<{ fields: { answers: string[] }[] }[]>()

    defineHelper(form, query =>
      query.select(columns => ({
        // @ts-expect-error A helper of a table has no relations.
        fields: columns.fields,
      })),
    )
  })

  test("accepts helpers without relations for each other, defined with a table and with a schema", () => {
    const ofTable = defineHelper(form, query => query.select("name"))
    const ofSchema = defineHelper(forms.form, query => query.orderBy("name").select("name"))
    const helpers: (typeof ofTable)[] = [ofTable, ofSchema]
    const either: typeof ofSchema = flag ? ofTable : ofSchema

    forms.form.use(either).select("id")
    expectTypeOf(helpers).items.toEqualTypeOf(ofSchema)
    // @ts-expect-error The helper selects a relation of the schema.
    const reading: typeof ofTable = withFields
    void reading
  })

  test("requires the relations that a helper reads in the value of pluck", () => {
    const counts = defineHelper(tenant.field, query => query.pluck(field => field.answers.count()))
    expectTypeOf(tenantDb.field.use(counts)).resolves.toEqualTypeOf<number[]>()
    // @ts-expect-error The field of this schema lacks answers.
    forms.field.use(counts)
  })

  test("gives the records of the relations that the helper selects with ResultOf", () => {
    expectTypeOf<ResultOf<typeof withFields>>().toEqualTypeOf<{ fields: { id: string }[] }>()
  })

  test("selects the relations and the queries of the Db it is defined with", () => {
    const withAnswers = defineHelper(tenantDb.field, field =>
      field.select(columns => ({
        answers: columns.answers.pluck("value"),
        values: tenantDb.answer.where(answer => answer.fieldId.eq(columns.id)).pluck("value"),
      })),
    )
    const query = tenantDb.field.select("id").use(withAnswers)

    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<
      { id: string; answers: string[]; values: string[] }[]
    >()
  })

  test("applies a helper in a function generic over a state of its schema", () => {
    function applyWithFields<
      S extends QueryStateOf<typeof form, StateOf<typeof forms.form>["schema"]> & {
        readonly value: false
      },
      Binding extends QueryBinding,
    >(query: SelectQuery<S, Binding>) {
      return query.use(withFields)
    }
    const query = applyWithFields(tenantDb.form.select("name"))
    expectTypeOf<Awaited<typeof query>>().toEqualTypeOf<
      { name: string; fields: { id: string }[] }[]
    >()

    function applyWithoutRelations<
      S extends QueryStateOf<typeof form> & { readonly value: false },
      Binding extends QueryBinding,
    >(query: SelectQuery<S, Binding>) {
      // @ts-expect-error The schema of the query may have no relations.
      return query.use(withFields)
    }
    void applyWithoutRelations
  })

  test("applies a helper that nests a query of other relations, which the Db checks", () => {
    const withForms = defineHelper(forms.field, field =>
      field.select(() => ({
        forms: forms.form.select(form => ({
          fields: form.fields,
        })),
      })),
    )
    const query = forms.field.use(withForms)

    void tenantDb.$execute(query)
    const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))
    // @ts-expect-error The schema has no relation `form.fields`.
    void db.$execute(query)
  })

  test("rejects a query of the table under another key, whose relations the callback would read", () => {
    const otherForm = declareTable("other_form", {
      id: t.uuid,
    })
    const moved = defineSchema({ form: otherForm, elsewhere: form, field: formField }).$relations({
      form: {
        fields: many(formField, { from: "id", to: "formId" }),
      },
      elsewhere: {
        drafts: many(formField, { from: "id", to: "formId" }),
      },
    })

    // @ts-expect-error The forms of the helper are under another key, whose relations have no `fields`.
    moved.elsewhere.use(withFields)

    const maybeWithFields = defineHelper(forms.form, (form, read: boolean) =>
      read ? form.use(withFields) : form,
    )
    const insert = moved.elsewhere.insert({
      id: "a",
      name: "Survey",
      ownerId: "b",
      published: true,
    })
    // @ts-expect-error One of the branches reads `fields`.
    moved.elsewhere.use(maybeWithFields, false)
    // @ts-expect-error One of the branches reads `fields`.
    maybeWithFields(moved.elsewhere, false)
    // @ts-expect-error One of the branches reads `fields`.
    void insert.use(maybeWithFields, false)
  })

  test("rejects a query without the relations of a helper whose nested query has widened relations", () => {
    const widen = (query: NestedQuery): NestedQuery => query
    const withWidened = defineHelper(forms.form, form =>
      form.select(columns => ({
        fields: widen(columns.fields.pluck("id")),
      })),
    )

    forms.form.use(withWidened)
    // @ts-expect-error The schema has no relations.
    schema.form.use(withWidened)
    // @ts-expect-error The schema has no relations.
    withWidened(schema.form)
  })

  test("rejects a query whose schema lacks a relation that the helper selects", () => {
    forms.form.use(withFields)

    // @ts-expect-error A query of from has no relations.
    from(form).use(withFields)
    // @ts-expect-error The schema has no relations.
    schema.form.use(withFields)
    // @ts-expect-error The schema has no relations.
    withFields(schema.form)

    const nested = defineHelper(tenant.field, field =>
      field.select(columns => ({
        answers: columns.answers,
      })),
    )
    forms.form.select(form => ({
      // @ts-expect-error The forms schema has no answers.
      fields: form.fields.use(nested),
    }))
  })

  test("rejects a query whose relation one may miss the record that the relation of the helper requires", () => {
    const owner = declareTable("owner", {
      id: t.uuid.primaryKey(),
      name: t.text,
    })
    const required = defineSchema({ form, owner }).$relations({
      form: {
        owner: one(owner, { from: "ownerId", to: "id", required: true }),
      },
    })
    const maybeRequired = defineSchema({ form, owner }).$relations({
      form: {
        owner: one(owner, { from: "ownerId", to: "id", required: flag }),
      },
    })
    const withOwner = defineHelper(required.form, form =>
      form.select(columns => ({
        owner: columns.owner.select("name"),
      })),
    )
    const withMaybeOwner = defineHelper(maybeRequired.form, form =>
      form.select(columns => ({
        owner: columns.owner.select("name"),
      })),
    )

    const query = required.form.use(withMaybeOwner)
    expectTypeOf<Executed<typeof query>>().toEqualTypeOf<{ owner: { name: string } | null }[]>()
    // @ts-expect-error The relation of the query may miss its record.
    maybeRequired.form.use(withOwner)
    // @ts-expect-error The relation of the query may miss its record.
    withOwner(maybeRequired.form)
  })
})
