import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"
import { explainStatement } from "kern-db/testing"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { avg, count, max, sum } from "../expression/aggregates"
import type { Expression } from "../expression/expression"
import { and } from "../expression/predicates"
import { param, sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import type { AnyType } from "../type/type"
import { defineType } from "../type/type"
import * as t from "../types"

import { toSortKeyValues, withSortKeyText } from "./derived/sort-key-text"
import { fixed } from "./fixed"
import { asc, desc } from "./order"
import { from } from "./select"
import type { StateOf } from "./state"
import { unionAll } from "./union"

const tagsType = t.array(t.text)
const tenthsType = t.integer.transform({
  decode: value => value / 10,
  encode: (value: number) => value * 10,
})

const task = declareTable("task", {
  id: t.integer.primaryKey(),
  name: t.text,
})
const message = declareTable("message", {
  id: t.integer.primaryKey(),
  taskId: t.integer.columnName("task_id"),
  author: t.text,
  score: t.real,
  sentAt: t.timestamptz.columnName("sent_at"),
  tags: tagsType,
  ownTags: t.array(t.text).columnName("tags"),
})
const event = declareTable("event", {
  id: t.integer.primaryKey(),
  taskId: t.integer.columnName("task_id"),
  author: t.varchar.with(20).nullable(),
  score: t.real,
  sentAt: t.timestamptz.columnName("sent_at"),
  tags: tagsType,
  ownTags: t.array(t.text).columnName("tags"),
  tenths: tenthsType.columnName("id"),
})

const schema = defineSchema({ task, message, event }).$relations({
  task: {
    messages: many(message, { from: "id", to: "taskId" }),
    events: many(event, { from: "id", to: "taskId" }),
  },
  message: {
    task: one(task, { from: "taskId", to: "id", required: true }),
  },
  event: {
    task: one(task, { from: "taskId", to: "id", required: true }),
  },
})

const compile = (query: { toSQL(): { text: string } }) => query.toSQL().text

describe("the SQL of a union", () => {
  const feed = unionAll(schema.message.select("id", "author"), schema.event.select("author", "id"))

  // Kysely 0.29.8 matches the fields by position, and Drizzle 1.0.0-rc.6 rejects another order: contributing/comparison/queries.md#unions-of-queries.
  it("aligns the fields by key in the order of the first query", () => {
    expect(compile(feed)).toBe(
      `SELECT "union"."id" AS "id", "union"."author" AS "author" FROM (` +
        `(SELECT "union_2"."id" AS "id", "union_2"."author" AS "author" FROM (SELECT "message"."id" AS "id", "message"."author" AS "author" FROM "message" AS "message") AS "union_2")` +
        ` UNION ALL ` +
        `(SELECT "union_3"."id" AS "id", "union_3"."author" AS "author" FROM (SELECT "event"."author" AS "author", "event"."id" AS "id" FROM "event" AS "event") AS "union_3")` +
        `) AS "union"`,
    )
  })

  it('keeps the order of fields with the keys "0" and "*"', () => {
    const query = schema.message.select("id", row => ({ "0": row.taskId }))

    // `select` would take the key "*" for all the columns.
    const starred = schema.message
      .select(row => ({
        "*": row.id,
      }))
      .select(row => ({
        "0": row.taskId,
      }))
    for (const union of [unionAll(starred), unionAll(starred, starred)]) {
      expect(compile(union)).toStartWith(`SELECT "union"."*" AS "*", "union"."0" AS "0" FROM (`)
    }
    for (const union of [unionAll(query), unionAll(query, query)]) {
      expect(compile(union)).toStartWith(`SELECT "union"."id" AS "id", "union"."0" AS "0" FROM (`)
    }
    expect(compile(unionAll(query, query))).toContain(
      `SELECT "union_2"."id" AS "id", "union_2"."0" AS "0" FROM`,
    )
  })

  it("reads the rows of a single query without UNION ALL", () => {
    expect(compile(unionAll(schema.message.select("id")))).toBe(
      `SELECT "union"."id" AS "id" FROM (SELECT "message"."id" AS "id" FROM "message" AS "message") AS "union"`,
    )
  })

  it("keeps the order of a query where it chooses the rows for a limit", () => {
    const sorted = schema.message.orderBy({ sentAt: "desc" }).select("id")

    expect(compile(unionAll(sorted, sorted.limit(2)))).toBe(
      `SELECT "union"."id" AS "id" FROM (` +
        `(SELECT "union_2"."id" AS "id" FROM (SELECT "message"."id" AS "id" FROM "message" AS "message") AS "union_2")` +
        ` UNION ALL ` +
        `(SELECT "union_3"."id" AS "id" FROM (SELECT "message_2"."id" AS "id", "message_2"."sent_at" AS "$order1" FROM "message" AS "message_2" ORDER BY 2 DESC LIMIT $1) AS "union_3")` +
        `) AS "union"`,
    )
  })

  describe("with a limit", () => {
    /** Returns the clauses of each query of the union in `query` and those of the query over it. */
    const getClauses = (query: { toSQL(): { text: string } }) => {
      const members = compile(query).split(" UNION ALL ")
      const [last, outer] = members.pop()!.split(`) AS "union"`)
      return [...members, last!]
        .map(member =>
          member
            .replace(/^.*\) AS "union_\d"/, "")
            .replace(/\)$/, "")
            .trim(),
        )
        .concat(outer!.trim())
    }
    const page = feed.where(row => row.id.gt(5)).orderBy({ id: "desc" })

    it("filters, sorts, and limits inside each query, then sorts and limits the combined rows", () => {
      const { parameters } = page.limit(10).toSQL()

      expect(getClauses(page.limit(10))).toEqual([
        `WHERE "union_2"."id" > $1 ORDER BY 1 DESC LIMIT $2`,
        `WHERE "union_3"."id" > $3 ORDER BY 1 DESC LIMIT $4`,
        `ORDER BY 1 DESC LIMIT $5`,
      ])
      expect(parameters).toEqual(["5", "10", "5", "10", "10"])
      expect(getClauses(feed.take())).toEqual(["LIMIT 1", "LIMIT 1", "LIMIT 1"])
      expect(getClauses(feed.where(row => row.id.between(5, 9)).limit(1))).toEqual([
        `WHERE "union_2"."id" BETWEEN $1 AND $2 LIMIT $3`,
        `WHERE "union_3"."id" BETWEEN $4 AND $5 LIMIT $6`,
        `LIMIT $7`,
      ])
    })

    it("filters by before inside each query, and adds the offset to its limit", () => {
      const sorted = unionAll(
        schema.message.select("id", "sentAt"),
        schema.event.select("id", "sentAt"),
      ).orderBy({ sentAt: "desc" }, "id")

      expect(
        getClauses(
          sorted
            .before({ sentAt: new Date(0).toISOString(), id: 1 })
            .limit(3)
            .offset(2),
        ),
      ).toEqual([
        `WHERE "union_2"."sentAt" >= $1 AND ("union_2"."sentAt" > $2 OR "union_2"."id" < $3) ORDER BY 2 DESC, 1 LIMIT $4::bigint + $5::bigint`,
        `WHERE "union_3"."sentAt" >= $6 AND ("union_3"."sentAt" > $7 OR "union_3"."id" < $8) ORDER BY 2 DESC, 1 LIMIT $9::bigint + $10::bigint`,
        `ORDER BY 2 DESC, 1 LIMIT $11 OFFSET $12`,
      ])
    })

    it("limits the direct queries of a union of unions, but not those of the inner union", () => {
      const nested = unionAll(
        feed,
        schema.task.select("id", task => ({ author: task.name })),
      )

      // The first query of the outer union is the inner one, whose queries have no clauses of their own.
      const text = compile(nested.orderBy("id").limit(1))
      expect(text.match(/ORDER BY 1 LIMIT \$\d/g)).toEqual([
        "ORDER BY 1 LIMIT $1",
        "ORDER BY 1 LIMIT $2",
        "ORDER BY 1 LIMIT $3",
      ])
      expect(text).toContain(`) AS "union_2" ORDER BY 1 LIMIT $1) UNION ALL (`)
    })

    it("stays outside for text, values that UNION ALL converts, computed sort keys, and filters with queries or SQL text", () => {
      const totals = unionAll(
        schema.message.select("id", "score", "sentAt"),
        schema.event.groupBy("id", "sentAt").select("id", "sentAt", event => ({
          score: avg(event.score),
        })),
      )
      const scores = unionAll(
        schema.message.select("id", "score", "sentAt"),
        schema.event.select("id", "score", "sentAt"),
      )

      expect(getClauses(scores.orderBy("score").limit(1))).toEqual([
        "ORDER BY 2 LIMIT $1",
        "ORDER BY 2 LIMIT $2",
        "ORDER BY 2 LIMIT $3",
      ])
      const constants = unionAll(
        schema.message.select("id"),
        schema.event.select(() => ({
          id: param(t.integer, 1),
        })),
      )
      expect(getClauses(constants.orderBy("id").limit(1))).toEqual([
        "ORDER BY 1 LIMIT $1",
        "ORDER BY 1 LIMIT $3",
        "ORDER BY 1 LIMIT $4",
      ])
      for (const query of [
        // A text column may have another collation in each table.
        feed.orderBy("author"),
        feed.where({ author: "Ann" }),
        // The average of `real` values is `double precision`.
        totals.orderBy("score"),
        totals.where({ score: 1 }),
        // An expression, a query, and SQL text may have another value at each place.
        feed.orderBy(row => row.id.add(1)),
        feed.orderBy(() => sql(t.integer)`random()`),
        feed.where(row => row.id.eq(sql(t.integer)`random()`)),
        feed.where(row => row.id.between(1, sql(t.integer)`random()`)),
        feed.where(row => schema.task.where({ id: 1 }).get("id").expr().eq(row.id)),
      ]) {
        const clauses = getClauses(query.limit(1))
        expect(clauses.slice(0, 2)).toEqual(["", ""])
        expect(clauses[2]).toContain("LIMIT")
      }
    })

    it("stays outside for joins, distinct rows, groups, and aggregates", () => {
      for (const query of [
        feed.join({ task: schema.task }, row => row.$joined.task.id.eq(row.id)),
        feed.distinct(),
        feed.distinctOn("id"),
        feed.clearSelect().groupBy("id").select("id"),
        feed.clearSelect().select(() => ({
          total: count(),
        })),
        feed.select(() => ({
          total: sql(t.integer)`count(*) OVER ()`,
        })),
        feed.clearSelect().select(row => ({
          total: schema.task.select(() => ({
            total: sum(row.id),
          })),
        })),
      ]) {
        expect(getClauses(query.limit(1)).slice(0, 2)).toEqual(["", ""])
      }
    })

    it("stays outside when the copies of the filters would add too many parameters", () => {
      const getCopies = (length: number) => {
        const ids = Array.from({ length }, (_, id) => id)
        const { text, parameters } = feed
          .where(row => row.id.in(ids))
          .orderBy("id")
          .limit(3)
          .toSQL()
        return [text.split(" IN (").length - 1, parameters.length]
      }

      expect(getCopies(1000)).toEqual([2, 2003])
      expect(getCopies(40_000)).toEqual([1, 40_001])

      const ids = Array.from({ length: 4000 }, (_, id) => id)
      const page = feed
        .where(row => row.id.in(ids))
        .orderBy("id")
        .limit(3)
      // The copies of all the pages of a statement count together.
      const otherPages = Array.from({ length: 8 }, () => page)
      const { parameters } = unionAll(page, ...otherPages).toSQL()
      expect(parameters.length).toBeLessThanOrEqual(9 * 4001 + 10_000)
    })
  })

  it("evaluates an expression of a query once in packed rows", () => {
    const query = schema.task.select(() => ({
      ids: unionAll(schema.message.select("id"), schema.event.select("id")),
      next: unionAll(
        schema.message.select("id"),
        schema.event.select(event => ({
          id: event.id.add(1),
        })),
      ),
    }))
    const { text } = query.toSQL()

    expect(text.split(` AS "ids"`)[0]).not.toContain("OFFSET 0")
    // PostgreSQL would merge the queries and evaluate the expression at each reference.
    expect(text.split(` AS "ids"`)[1]).toContain("OFFSET 0")
  })
})

describe("the SQL of a union of queries with different fields", () => {
  const messages = schema.message.select("id", "author", message => ({
    kind: fixed("message"),
    task: message.task.select("name"),
    amount: message.score,
  }))
  const events = schema.event.select("id", event => ({
    kind: fixed("event"),
    amount: event.id.add(1),
  }))
  const feed = unionAll(messages, events)

  /** Returns the select lists of the queries of the union in `query`, and that of `query` before them. */
  const getSelectLists = (query: { toSQL(): { text: string } }) => {
    const [outer, member1, member2] = compile(query).split(/\(\(SELECT | UNION ALL \(SELECT /)
    return {
      outer: outer!.slice("SELECT ".length, outer!.lastIndexOf(" FROM ")),
      members: [member1!, member2!].map(member => member.slice(0, member.indexOf(" FROM (SELECT"))),
    }
  }

  it("selects them as text or JSON, with NULL where a query lacks one, and the position of the query last", () => {
    expect(getSelectLists(unionAll(messages, schema.event.select("id")))).toEqual({
      outer: `"union"."id" AS "id", "union"."author" AS "author", "union"."task" AS "task", "union"."amount" AS "amount", "union"."$query" AS "$query"`,
      members: [
        `"union_2"."id" AS "id", "union_2"."author"::text AS "author", "union_2"."task" AS "task", "union_2"."amount"::text AS "amount", '0'::text AS "$query"`,
        `"union_3"."id" AS "id", NULL::text AS "author", NULL::json AS "task", NULL::text AS "amount", '1'::text AS "$query"`,
      ],
    })
  })

  it("selects nested rows as text beside a scalar", () => {
    const { members } = getSelectLists(
      unionAll(
        messages.clearSelect().select(message => ({
          task: message.task.select("name"),
        })),
        schema.event.select(event => ({
          task: event.taskId,
        })),
      ),
    )

    expect(members).toEqual([
      `"union_2"."task"::text AS "task", '0'::text AS "$query"`,
      `"union_3"."task"::text AS "task", '1'::text AS "$query"`,
    ])
  })

  it("selects only the position for fixed fields", () => {
    const kinds = unionAll(
      schema.message.select(() => ({
        kind: fixed("message"),
      })),
      schema.event.select(() => ({
        kind: fixed("event"),
      })),
    )

    expect(getSelectLists(kinds)).toEqual({
      outer: `"union"."$query" AS "$query"`,
      members: [`'0'::text AS "$query"`, `'1'::text AS "$query"`],
    })
  })

  it("selects only the fields that the query over the union keeps", () => {
    const ids = [`"union_2"."id" AS "id"`, `"union_3"."id" AS "id"`]

    expect(getSelectLists(feed.clearSelect().select("id")).members).toEqual(ids)
    expect(getSelectLists(feed.count()).members).toEqual(ids)
    expect(
      getSelectLists(
        feed.select(row => ({
          author: row.id,
          task: fixed(null),
          amount: row.id,
          $query: row.id,
        })),
      ),
    ).toEqual({
      outer: `"union"."id" AS "id", "union"."id" AS "author", "union"."id" AS "amount", "union"."id" AS "$query", "union"."$query" AS "$query_2"`,
      members: [`${ids[0]}, '0'::text AS "$query"`, `${ids[1]}, '1'::text AS "$query"`],
    })
  })

  it("reads an expression once to test it for NULL and to convert it to text", () => {
    expect(compile(feed)).toContain(
      `(SELECT CASE WHEN "subquery"."amount" IS NOT DISTINCT FROM NULL THEN NULL ELSE format('%s', "subquery"."amount") END AS "amount" FROM (SELECT "union_3"."amount" AS "amount" OFFSET 0) AS "subquery") AS "amount"`,
    )
  })
})

describe("unionAll", () => {
  const messages = schema.message.select("id")

  it("runs on the Db of its queries, which must have their tables and relations", async () => {
    const createDb = () => bindSchema(schema, createDatabase(createRecordingDriver()))
    const db = createDb()
    const withoutEvent = bindSchema(
      defineSchema({ task, message }),
      createDatabase(createRecordingDriver()),
    )
    const total = schema.message.select(() => ({
      total: count(),
    }))
    const counted = schema.task.select(task => ({
      total: task.events.count(),
    }))

    await unionAll(db.message.select("id"), db.event.select("id"))
    expect(unionAll(db.message.select("id")).db).toBe(db)
    expect(unionAll(messages).db).toBeUndefined()
    for (const query of [messages, createDb().event.select("id")]) {
      expect(getThrownError(() => unionAll(db.message.select("id"), query as never))).toEqual(
        new Error("unionAll takes queries of one Db, or only unbound queries"),
      )
    }
    expect(
      getThrownError(() =>
        withoutEvent.$compile(unionAll(messages, schema.event.select("id")) as never),
      ),
    ).toEqual(new Error(`Table "event" is not part of the schema`))
    expect(getThrownError(() => withoutEvent.$compile(unionAll(total, counted) as never))).toEqual(
      new Error(`Relation "task.events" is not part of the schema`),
    )
  })

  it("takes sums of required and nullable integer columns", () => {
    const amounts = declareTable("amounts", {
      required: t.integer,
      nullable1: t.integer.nullable(),
      nullable2: t.integer.nullable(),
    })
    const sums = (["required", "nullable1", "nullable2"] as const).map(key =>
      from(amounts).select(row => ({
        total: sum(row[key]),
      })),
    )

    for (const sum1 of sums) {
      for (const sum2 of sums) {
        unionAll(sum1, sum2).orderBy("total")
      }
    }
  })

  /** Queries of an average of integers and of `numeric` values of the same conversions, with the read expression `read`. */
  const createAmounts = (read?: (value: string) => string) => {
    const amounts = declareTable("amounts", {
      integer: defineType({ sqlType: "integer", read }),
      numeric: defineType({ sqlType: "numeric", read }),
    })
    const averages = from(amounts).select(row => ({
      amount: avg(row.integer),
    }))
    const values = from(amounts).select(row => ({
      amount: row.numeric,
    }))
    return { averages, values }
  }

  it("takes an average of integers beside numeric values with the same read expression", () => {
    const { averages, values } = createAmounts(value => `-(${value})`)

    unionAll(averages, values).orderBy("amount")
    unionAll(values, averages).orderBy("amount")
  })

  describe("of types with different operators", () => {
    const eventIds = (type: AnyType) =>
      schema.event.select(() => ({
        id: sql(type)`1`,
      })) as unknown as typeof messages

    /** Error of a call of the operator `name` of the column `id`. */
    const createUnsharedOperatorError = (name: string) =>
      new TypeError(
        `Operator "${name}" of column "id" of unionAll is not the same in all the queries; call it in the queries that have it, or define the type with this operator once for all the tables`,
      )

    it("keeps the operators that all the types share, in any order of the queries", () => {
      const checkedType = t.integer.withOperators({ isPositive: self => self.gt(0) })
      const equalType = defineType(t.integer).withOperators({ eq: t.integer.operators.eq })
      const checked = eventIds(checkedType)
      const equal = eventIds(equalType.nullable())
      /** Tells which operators of the column `id` of the union can be called. */
      const getOperators = (query1: typeof messages, ...others: (typeof messages)[]) => {
        const names: string[] = []
        for (const name of ["eq", "gt", "isPositive"]) {
          try {
            unionAll(query1, ...others).where((row: any) => row.id[name](1))
            names.push(name)
          } catch (error) {
            expect(error).toEqual(createUnsharedOperatorError(name))
          }
        }
        return names
      }

      expect(getOperators(checked, checked)).toEqual(["eq", "gt", "isPositive"])
      for (const [query1, query2] of [
        [messages, checked],
        [checked, messages],
      ] as const) {
        expect(getOperators(query1, query2)).toEqual(["eq", "gt"])
        expect(getOperators(query1, query2, equal)).toEqual(["eq"])
        expect(getOperators(equal, query1, query2)).toEqual(["eq"])
        expect(getOperators(unionAll(query1, query2) as never, query1)).toEqual(["eq", "gt"])
      }
      expect(compile(unionAll(messages, equal).where({ id: 1 }).orderBy("id"))).toEndWith(
        `WHERE "union"."id" = $1 ORDER BY 1`,
      )
    })

    it("rejects an operator that the types implement differently, also from one function", () => {
      const isPositive = (self: Expression<number>) => sql(t.boolean)`${self} > 0`
      const createPositive = () => eventIds(t.integer.withOperators({ isPositive }))
      const customEq = eventIds(t.integer.withOperators({ eq: self => self.isNull() }))

      const positive = unionAll(createPositive(), createPositive()).orderBy("id")
      expect(getThrownError(() => positive.where((row: any) => row.id.isPositive()))).toEqual(
        createUnsharedOperatorError("isPositive"),
      )
      expect(getThrownError(() => unionAll(messages, customEq).where({ id: 1 }))).toEqual(
        createUnsharedOperatorError("eq"),
      )
    })

    it("keeps an average of integers apart from other numeric values", () => {
      const { averages, values } = createAmounts()
      const checked = from(
        declareTable("checked", {
          amount: defineType({ sqlType: "integer" }).withOperators({
            isSet: self => self.isNotNull(),
          }),
        }),
      ).select(row => ({
        amount: avg(row.amount),
      })) as unknown as typeof averages

      for (const all of [unionAll(averages, checked), unionAll(checked, averages)]) {
        all.orderBy("amount")
        expect(getThrownError(() => unionAll(all, values).orderBy("amount"))).toBeInstanceOf(
          TypeError,
        )
      }
    })
  })

  it("gives withSortKeyText only fields that are columns of tables or counts in each query", () => {
    const rows = unionAll(
      schema.message.select("id"),
      schema.event.select(event => ({
        id: event.id.add(1),
      })),
    ).orderBy("id")
    const rejected = `cannot sort by "id": in each query passed to from or unionAll, it must be a column of a table or a count; pass its value to after or before instead`

    expect(getThrownError(() => withSortKeyText(rows))).toEqual(
      new Error(`withSortKeyText ${rejected}`),
    )
    expect(getThrownError(() => toSortKeyValues(rows, { id: "1" }))).toEqual(
      new Error(`toSortKeyValues ${rejected}`),
    )
  })

  it("rejects an empty list of queries, and queries that from rejects", () => {
    const getError = (query: unknown) => getThrownError(() => unionAll(messages, query as never))

    expect(getThrownError(() => (unionAll as () => unknown)())).toEqual(
      new TypeError("unionAll takes at least one query"),
    )
    expect(getError(schema.message)).toEqual(
      new TypeError(
        'unionAll takes a query with selected fields; select them, such as with select("id")',
      ),
    )
    expect(getError(schema.message.pluck("id"))).toEqual(
      new TypeError(
        "unionAll takes a query of records, not of values; select the value as a field, such as select(() => ({ count: count() }))",
      ),
    )
    expect(getError(messages.map(row => row))).toEqual(
      new TypeError("unionAll does not take a query with map; call map on the new query instead"),
    )
    expect(getError(messages.forUpdate())).toEqual(
      new Error("unionAll does not take a query with a row lock"),
    )
    expect(
      getError(
        schema.message.select(message => ({
          $id: message.id,
        })),
      ),
    ).toEqual(new Error(`Field "$id" of the query passed to unionAll must not start with "$"`))
  })

  describe("of a varying field", () => {
    const tagged = unionAll(
      schema.message.select("id", message => ({
        kind: fixed("message"),
        task: message.task.select("name"),
      })),
      schema.event.select("id", "author", () => ({
        kind: fixed("event"),
      })),
    )

    it("rejects it in every clause", () => {
      const getError = (sort: (query: any) => unknown) => getThrownError(() => sort(tagged))

      for (const key of ["kind", "task", "author"]) {
        const reason = `Field "${key}" is not a common column of the queries of unionAll`
        expect(getError(query => query.orderBy(key))).toEqual(
          new Error(`${reason} and cannot be sorted by`),
        )
        expect(getError(query => query.orderBy((_: unknown, row: any) => row[key]))).toEqual(
          new Error(`${reason} and cannot be sorted by`),
        )
        for (const read of [
          (query: any) => query.where({ [key]: 1 }),
          (query: any) => query.clearSelect().select(key),
          (query: any) => query.groupBy(key),
          (query: any) => query.distinctOn(key),
        ]) {
          expect(getError(read)).toEqual(new Error(`Unknown column "${key}" of query "union"`))
        }
      }
    })

    it("rejects it where SQL would read the selected fields, also when each query fixes it", () => {
      const kinds = unionAll(
        schema.message.select("id", () => ({
          kind: fixed("message"),
        })),
        schema.event.select("id", () => ({
          kind: fixed("event"),
        })),
      )
      const error = (subject: string) =>
        new TypeError(
          `${subject} cannot read the selected field "kind", which is not a common column of the queries of unionAll; select only their columns, such as with clearSelect().select("id")`,
        )

      for (const query of [tagged, kinds] as (typeof kinds)[]) {
        expect(getThrownError(() => from(query as never))).toEqual(error("from"))
        expect(getThrownError(() => unionAll(messages, query as never))).toEqual(error("unionAll"))
        expect(getThrownError(() => compile(query.distinct()))).toEqual(error("distinct"))
        expect(getThrownError(() => compile(query.distinct().count()))).toEqual(error("distinct"))
        expect(getThrownError(() => compile(query.groupBy("id")))).toEqual(error("groupBy"))
        expect(
          getThrownError(() =>
            compile(
              schema.task.select(() => ({
                total: sql(t.integer)`(SELECT count(*) FROM ${query} AS rows)`,
              })),
            ),
          ),
        ).toEqual(error("A query in SQL text"))
      }
      compile(kinds.clearSelect().select("id").distinct())
      compile(kinds.groupBy("id").count())
      compile(kinds.distinctOn("id").orderBy("id"))
    })
  })

  describe("with another field selected in place of a column", () => {
    const query = unionAll(
      schema.message.select("id", "author", message => ({
        value: message.author,
      })),
      schema.event.select("id", "author", event => ({
        value: event.id,
      })),
    ).select(row => ({
      author: row.id.mul(-1),
      value: row.id.mul(-1),
    }))

    it("sorts by either of them in a callback, and rejects the key", () => {
      expect(compile(query.orderBy(row => row.author))).toEndWith(` ORDER BY "union"."author"`)
      expect(compile(query.orderBy((_, row) => row.author))).toEndWith(" ORDER BY 2")
      expect(compile(query.orderBy((_, row) => row.value))).toEndWith(" ORDER BY 3")
      for (const key of ["author", "value"] as const) {
        expect(getThrownError(() => query.orderBy(key))).toEqual(
          new Error(
            `orderBy cannot use "${key}": the query has selected another field in place of the one with this key; select the new field under another key`,
          ),
        )
      }
    })

    it("takes only an expression as a boundary of the column", () => {
      const sorted = query.orderBy(row => row.author)

      for (const method of ["after", "before"] as const) {
        sorted[method]({ author: param(t.text, "a") })
        expect(getThrownError(() => sorted[method]({ author: "a" }))).toEqual(
          new Error(
            `${method} cannot tell which "author" the value is for: the column that the query sorts by or the field selected in its place; select the field under another key`,
          ),
        )
      }
    })

    it("rejects a boundary of the field", () => {
      for (const key of ["author", "value"] as const) {
        const sorted = query.orderBy((_, row) => row[key])
        for (const method of ["after", "before"] as const) {
          expect(getThrownError(() => sorted[method]({ [key]: 1 } as never))).toEqual(
            new Error(
              `${method} cannot read the value of sort key 1 of the query from the selected field "${key}", since each query of unionAll selects a value under this key; select the value under another key`,
            ),
          )
        }
      }
    })

    it("puts the column back by its key", () => {
      const restored = query.select("author")

      expect(compile(restored)).toBe(
        compile(
          query.select(row => ({
            author: row.author,
          })),
        ),
      )
      expect(compile(restored.orderBy("author"))).toEndWith(" ORDER BY 2")
    })
  })

  it("rejects a selection of all the columns at once", () => {
    const query = unionAll(messages, schema.event.select("id"))
    const error = new TypeError(
      'A query over unionAll cannot select all its columns at once, by "*" or by a spread; name the columns, such as select("id")',
    )

    for (const select of [
      () => query.select("*"),
      () => query.select("*", () => ({})),
      () => query.select(row => ({ ...row })),
      () => query.select(row => row),
      () => query.select(({ id: _id, ...rest }) => rest),
    ]) {
      expect(getThrownError(select)).toEqual(error)
    }
  })

  describe("of a field that every query selects as a value of another type", () => {
    const error = (key: string) =>
      new TypeError(
        `Field "${key}" of unionAll is not a common column, since its values differ between the queries, such as in PostgreSQL types or conversions, or come from get; select values of one type, define an array type or a type with conversions, such as t.array(t.text), once for all the tables, and add expr() to a query of get`,
      )
    const { averages, values } = createAmounts()
    const eventIds = (selection: (row: any) => object) => schema.event.select(selection as never)
    /** Pairs of queries with a field under `key` that differs in its conversions or its SQL type, or that `get` selects. */
    const cases = [
      { key: "id", queries: [messages, eventIds(row => ({ id: row.tenths }))] },
      { key: "id", queries: [messages, eventIds(row => ({ id: row.author }))] },
      { key: "id", queries: [messages, eventIds(() => ({ id: count() }))] },
      { key: "id", queries: [messages, eventIds(row => ({ id: row.task.get("id") }))] },
      // Only the sum of the averages checks its range.
      { key: "amount", queries: [averages, values] },
      // Each call of `t.array` creates conversions of its own.
      {
        key: "ownTags",
        queries: [schema.message.select("ownTags"), schema.event.select("ownTags")],
      },
      // An enum and another type of its name can be types of two PostgreSQL schemas.
      ...["status", "text"].map(name => ({
        key: "status",
        queries: [
          eventIds(() => ({ status: param(t.enum(name, ["draft"]), "draft") })),
          eventIds(() => ({ status: param(defineType({ sqlType: name }), "draft") })),
        ],
      })),
    ]

    it("rejects reading it, in any order of the queries", () => {
      for (const { key, queries } of cases) {
        for (const ordered of [queries, queries.toReversed()]) {
          const query = (unionAll as (...queries: unknown[]) => any)(...ordered)
          compile(query)
          for (const read of [
            () => query.where({ [key]: 1 }),
            () => query.whereDefined({ [key]: undefined }),
            () => query.where((row: any) => row[key].isNull()),
            () => query.orderBy(key),
            () => query.clearSelect().select(key),
          ]) {
            expect(getThrownError(read)).toEqual(error(key))
          }
        }
      }
    })

    it("reads the other columns", () => {
      const query = unionAll(
        schema.message.select("id", "tags", "ownTags"),
        schema.event.select("id", "tags", "ownTags"),
      )

      query.where({ tags: [] }).orderBy(row => row.id)
      schema.task
        .join({ row: from(query.clearSelect().select("id", "tags")) }, task =>
          task.$joined.row.id.eq(task.id),
        )
        .select("*")
    })
  })

  it("requires from in a join", () => {
    expect(
      getThrownError(() =>
        schema.task.join({ rows: unionAll(messages) }, task => task.$joined.rows.id.eq(task.id)),
      ),
    ).toEqual(
      new TypeError(
        `join takes a table without conditions, such as db.form, as source "rows"; put the conditions in the second argument, or select the fields of the query and pass it to from, such as { form: from(query.select("id")) }`,
      ),
    )
  })
})

describePostgres("in PostgreSQL", ({ database, useTestFixture, wrapTest }) => {
  const db = bindSchema(schema, database)
  const testInTransaction = wrapTest(it)
  // An event of a task without messages, and a task without rows.
  useTestFixture(() =>
    database.script(`
      CREATE TABLE task (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE message (id integer PRIMARY KEY, task_id integer NOT NULL, author text NOT NULL, score real NOT NULL, sent_at timestamptz NOT NULL, tags text[] NOT NULL);
      CREATE TABLE event (id integer PRIMARY KEY, task_id integer NOT NULL, author varchar(20), score real NOT NULL, sent_at timestamptz NOT NULL, tags text[] NOT NULL);
      INSERT INTO task VALUES (1, 'Plan'), (2, 'Build'), (3, 'Rest');
      INSERT INTO message VALUES
        (1, 1, 'Ann', 0.1, '2025-01-01 10:00Z', '{a}'),
        (4, 1, 'Bob', 0.5, '2025-01-04 10:00Z', '{}'),
        (5, 1, 'Ann', 0.2, '2025-01-05 10:00Z', '{b,c}');
      INSERT INTO event VALUES
        (2, 1, 'Ann', 0.1, '2025-01-02 10:00Z', '{a}'),
        (3, 2, NULL, 0.7, '2025-01-03 10:00Z', '{}'),
        (6, 1, NULL, 0.3, '2025-01-05 10:00Z', '{d}');
    `),
  )

  const feed = unionAll(
    db.message.select("id", "taskId", "author", "sentAt"),
    db.event.select("sentAt", "author", "taskId", "id"),
  )

  testInTransaction("combines the rows of queries, and keeps the duplicates", async () => {
    expect(await feed.where({ taskId: 1 }).orderBy("id").select("id", "author")).toEqual(
      (
        [
          [1, "Ann"],
          [2, "Ann"],
          [4, "Bob"],
          [5, "Ann"],
          [6, null],
        ] as const
      ).map(([id, author]) => expect.objectContaining({ id, author })),
    )
    const authors = unionAll(db.message.select("author"), db.event.select("author"))
    expect((await authors.orderBy("author")).map(row => row.author)).toEqual([
      "Ann",
      "Ann",
      "Ann",
      "Bob",
      null,
      null,
    ])
    expect(await authors.distinct().orderBy("author")).toEqual([
      { author: "Ann" },
      { author: "Bob" },
      { author: null },
    ])
    expect(await authors.distinct().count()).toBe(3)
  })

  testInTransaction("keeps the clauses of each query, also of an empty one", async () => {
    const latest = db.message.orderBy({ id: "desc" })

    expect(
      await unionAll(
        latest.limit(1).select("id"),
        latest.where({ author: "Bob" }).take().select("id"),
        latest.where({ author: "Eve" }).take().select("id"),
        db.event.none().select("id"),
        db.event.distinctOn("taskId").orderBy("taskId", { id: "desc" }).select("id"),
      )
        .orderBy("id")
        .pluck("id"),
    ).toEqual([3, 4, 5, 6])
  })

  testInTransaction("decodes and compares values by the type of the field", async () => {
    const tags = unionAll(db.message.select("id", "tags"), db.event.select("id", "tags"))

    expect(
      await tags
        .where({ tags: ["a"] })
        .orderBy("id")
        .select("id", "tags"),
    ).toEqual([
      { id: 1, tags: ["a"] },
      { id: 2, tags: ["a"] },
    ])
    expect(
      await feed
        .where(row => row.author.lower().eq("bob"))
        .clearSelect()
        .select("id"),
    ).toEqual([{ id: 4 }])
    expect(await feed.where({ author: null }).orderBy("id").pluck("id")).toEqual([3, 6])
  })

  testInTransaction("decodes values and NULL with the conversions of the field", async () => {
    const dayType = t.timestamptz.nullable().transformWithNull({
      decode: value => new Date(value).getUTCDate(),
      decodeNull: () => 0,
    })
    const days = unionAll(
      db.message.where({ id: 1 }).select("id", row => ({
        day: sql(dayType)`${row.sentAt}`,
      })),
      db.event.where({ id: 2 }).select("id", () => ({
        day: param(dayType, null),
      })),
    ).orderBy("id")
    const expected = [
      { id: 1, day: 1 },
      { id: 2, day: 0 },
    ]

    expect(await days).toEqual(expected)
    expect(
      await db.task.find(1).select(() => ({
        days,
      })),
    ).toEqual({ days: expected })
  })

  testInTransaction(
    "pages by real values that UNION ALL converts to double precision",
    async () => {
      // The average of `real` values is `double precision`, so the union has the `real` values with its precision.
      const scores = unionAll(
        db.message.where({ taskId: 1 }).select("score"),
        db.event.groupBy("id").select(event => ({
          score: avg(event.score),
        })),
      )
      const all = await scores.orderBy("score")

      expect(all).toHaveLength(6)
      for (let index = 0; index < all.length; index++) {
        const next = all.slice(index + 1).filter(row => row.score !== all[index]!.score)
        expect(await scores.orderBy("score").after(all[index]!).limit(9)).toEqual(next)
      }
    },
  )

  testInTransaction("pages by a bigint column beside a sum beyond its range", async () => {
    await database.script("ALTER TABLE message ALTER id TYPE bigint")
    const bigMessage = declareTable("message", {
      id: t.bigint,
    })
    const messages = bindSchema(defineSchema({ message: bigMessage }), database).message
    // PostgreSQL sums `bigint` values as `numeric`.
    const totals = unionAll(
      messages.where({ id: 1n }).select("id"),
      messages.select(row => ({
        id: sum(row.id.add(9223372036854775000n)),
      })),
    ).orderBy("id")

    const all = await totals.pluck("id")
    expect(all).toEqual([1n, 27670116110564325010n])
    expect(await totals.after({ id: 9223372036854775808n }).limit(1).pluck("id")).toEqual([all[1]!])
  })

  testInTransaction(
    "sorts text by the collation of the union before it limits the rows",
    async () => {
      await database.script(`
      ALTER TABLE event ALTER author TYPE varchar(20) COLLATE "C";
      INSERT INTO message VALUES (7, 3, 'b', 0, now(), '{}'), (8, 3, 'C', 0, now(), '{}');
      INSERT INTO event VALUES (9, 3, 'd', 0, now(), '{}');
    `)
      // The union takes the collation of the event, by which "C" sorts first; the default one of the message can sort "b" first.
      const authors = feed.where({ taskId: 3 }).orderBy("author")

      expect(await authors.limit(1).pluck("author")).toEqual(["C"])
      expect(await authors.offset(1).pluck("author")).toEqual(["b", "d"])
    },
  )

  testInTransaction("combines the rows of a union, also after its offset", async () => {
    const ids = unionAll(
      feed.clearSelect().select("id").orderBy("id").offset(4),
      db.message.where({ id: 1 }).select("id"),
    )

    expect(await ids.orderBy("id").pluck("id")).toEqual([1, 5, 6])
    expect(await ids.orderBy("id").limit(2).pluck("id")).toEqual([1, 5])
  })

  testInTransaction("aggregates and groups the rows", async () => {
    expect(await feed.count()).toBe(6)
    expect(await feed.where({ taskId: 2 }).exists()).toBe(true)
    expect(await feed.orderBy("id").limit(4).max("id")).toBe(4)
    expect(await feed.limit(4).count()).toBe(4)
    expect(
      await feed
        .clearSelect()
        .groupBy("taskId")
        .orderBy("taskId")
        .select("taskId", () => ({
          total: count(),
        })),
    ).toEqual([
      { taskId: 1, total: 5 },
      { taskId: 2, total: 1 },
    ])
  })

  testInTransaction("nests in a field and in a join, correlated with the row", async () => {
    expect(
      await db.task.orderBy("id").select("id", task => ({
        latest: unionAll(task.messages.select("id"), task.events.select("id"))
          .orderBy({ id: "desc" })
          .limit(2)
          .pluck("id"),
      })),
    ).toEqual([
      { id: 1, latest: [6, 5] },
      { id: 2, latest: [3] },
      { id: 3, latest: [] },
    ])
    expect(
      await db.task
        .leftJoin(task => ({
          row: from(
            unionAll(task.messages.select("id"), task.events.select("id"))
              .orderBy({ id: "desc" })
              .limit(1),
          ),
        }))
        .orderBy("id")
        .select("name", task => ({
          last: task.$joined.row.id,
        })),
    ).toEqual([
      { name: "Plan", last: 6 },
      { name: "Build", last: 3 },
      { name: "Rest", last: null },
    ])
  })

  testInTransaction(
    "keeps the row of an enclosing aggregate that only its last query makes",
    async () => {
      const query = db.task.none().select(task => ({
        totals: unionAll(
          db.message.select(message => ({
            total: sum(message.id),
          })),
          db.event.where({ id: 2 }).select(() => ({
            total: sum(task.id),
          })),
        )
          .orderBy("total")
          .pluck("total"),
      }))

      expect(await query).toEqual([{ totals: [10, null] }])
    },
  )

  testInTransaction("reads the enclosing page and its joined table in its last query", async () => {
    const page = db.task
      .join({ next: db.task }, task => task.$joined.next.id.eq(task.id.add(1)))
      .orderBy("id")
      .offset(1)
      .limit(1)
      .select("id", task => ({
        ids: unionAll(
          db.message.where({ id: 1 }).select("id"),
          db.event
            .where(event => and(event.taskId.eq(task.id), task.$joined.next.name.eq("Rest")))
            .select("id"),
        )
          .orderBy("id")
          .pluck("id"),
      }))

    expect(await page).toEqual([{ id: 2, ids: [1, 3] }])
  })

  describe("with queries with different fields", () => {
    const messages = db.message.select("id", "score", message => ({
      kind: fixed("message"),
      author: message.author,
      task: message.task.select("name"),
    }))
    const events = db.event.select("id", event => ({
      kind: fixed("event"),
      author: event.author,
      at: event.sentAt,
      task: event.taskId,
      score: event.id.gt(2),
      tags: event.ownTags,
    }))
    const tagged = unionAll(messages, events).orderBy("id")
    const tag = { kind: fixed("task"), task: fixed({ name: "None" }) }

    testInTransaction("gives the record of each query, with its keys in their order", async () => {
      const rows = await tagged
      const message = {
        id: 1,
        score: 0.1,
        kind: "message" as const,
        author: "Ann",
        task: { name: "Plan" },
      }
      const event = {
        id: 3,
        kind: "event" as const,
        author: null,
        at: "2025-01-03T10:00:00.000000Z",
        task: 2,
        score: true,
        tags: [],
      }

      expect(rows).toHaveLength(6)
      expect(rows[0]).toStrictEqual(message)
      expect(rows[2]).toStrictEqual(event)
      expect(Object.keys(rows[0]!)).toEqual(Object.keys(message))
      // The fields come in the order of the first query, and then in that of the new ones of the others.
      expect(Object.keys(rows[2]!)).toEqual(["id", "score", "kind", "author", "task", "at", "tags"])
      expect(await unionAll(messages.where({ id: 1 }))).toStrictEqual([message])
    })

    testInTransaction("nests the same records in a field", async () => {
      const [task] = await db.task.where({ id: 1 }).select(() => ({
        feed: tagged,
        firstItem: tagged.take(),
        kinds: tagged.map(row => row.kind),
      }))
      const rows = await tagged

      expect(task!.feed).toStrictEqual(rows)
      expect(task!.firstItem).toStrictEqual(rows[0]!)
      expect(task!.kinds).toEqual(rows.map(row => row.kind))
    })

    testInTransaction(
      "combines a scalar, nested rows, NULL, a fixed value, and no field",
      async () => {
        const query = unionAll(
          db.message.where({ id: 1 }).select("id", message => ({
            value: message.task.select("name"),
          })),
          db.event.where({ id: 2 }).select("id", "author", event => ({
            value: event.score,
          })),
          db.event.where({ id: 3 }).select("id", () => ({
            value: param(t.text.nullable(), null),
          })),
          db.event.where({ id: 6 }).select("id", () => ({
            value: fixed("none"),
          })),
          db.message.where({ id: 4 }).select("id"),
          db.task.where({ id: 1 }).select(task => ({
            id: task.id.add(6),
            value: db.message.where({ taskId: task.id }).count(),
          })),
        ).orderBy("id")
        const expected = [
          { id: 1, value: { name: "Plan" } },
          { id: 2, value: 0.1, author: "Ann" },
          { id: 3, value: null },
          { id: 4 },
          { id: 6, value: "none" },
          { id: 7, value: 3 },
        ]

        expect(await query).toStrictEqual(expected)
        expect(
          await db.task.find(1).select(() => ({
            rows: query,
          })),
        ).toStrictEqual({ rows: expected })
      },
    )

    testInTransaction("decodes a field by the type of its query", async () => {
      const query = unionAll(
        db.message.where({ id: 1 }).select("id", message => ({
          value: message.id,
        })),
        db.message.where({ id: 5 }).select("id", message => ({
          value: sql(t.timestamptzPortable)`${message.sentAt}`,
        })),
        db.event.where({ id: 6 }).select("id", event => ({
          value: event.tenths,
        })),
      ).orderBy("id")

      expect(await query).toEqual([
        { id: 1, value: 1 },
        { id: 5, value: "2025-01-05T10:00:00.000000Z" },
        { id: 6, value: 0.6 },
      ])
    })

    testInTransaction(
      "replaces and adds fields, without a change of the rows of a query",
      async () => {
        // Only the replaced score tells the two rows of Ann apart.
        const authors = db.message.distinct().select("author", "taskId", "score", () => ({
          kind: fixed("message"),
        }))
        const query = unionAll(authors, db.event.where({ id: 2 }).select("author", "taskId"))

        expect(
          await query.orderBy("author").select(row => ({
            kind: fixed("author"),
            score: row.taskId,
            task: db.task.find(row.taskId).select("name"),
          })),
        ).toEqual(
          ["Ann", "Ann", "Ann", "Bob"].map(author => ({
            author,
            taskId: 1,
            kind: "author",
            score: 1,
            task: { name: "Plan" },
          })),
        )
      },
    )

    testInTransaction("gives the first row of each key of distinctOn", async () => {
      const query = unionAll(
        db.message.select("id", "taskId", () => tag),
        db.event.select("id", "taskId", "author"),
      )

      expect(await query.distinctOn("taskId").orderBy("taskId", "id")).toStrictEqual([
        { id: 1, taskId: 1, kind: "task", task: { name: "None" } },
        { id: 3, taskId: 2, author: null },
      ])
    })

    testInTransaction("nests rows in the records of a page and of distinctOn", async () => {
      const query = unionAll(messages, events).select(row => ({
        events: db.event.where({ id: row.id }).select("taskId"),
      }))
      const taskIds = new Map([
        [2, 1],
        [3, 2],
        [6, 1],
      ])
      const records = (await tagged).map(item => ({
        ...item,
        events: taskIds.has(item.id) ? [{ taskId: taskIds.get(item.id)! }] : [],
      }))

      expect(await query.orderBy("id").offset(1).limit(3)).toStrictEqual(records.slice(1, 4))
      expect(await query.distinctOn("author").orderBy("author", "id")).toStrictEqual([
        records[0]!,
        records[3]!,
        records[2]!,
      ])
    })

    testInTransaction("sorts by an expression that its type reads by another one", async () => {
      const query = unionAll(
        db.message.select("id", "sentAt", () => ({
          kind: fixed("message"),
        })),
        db.event.select("id", "sentAt", event => ({
          kind: fixed("event"),
          next: event.id.add(1),
        })),
      )
        .select(row => ({
          sentAt: fixed("replaced"),
          nextDay: sql(t.timestamptzPortable)`${row.sentAt} + interval '1 day'`,
        }))
        .orderBy({ nextDay: "desc" }, "id")

      expect(await query.limit(3)).toStrictEqual([
        {
          id: 5,
          sentAt: "replaced",
          kind: "message",
          nextDay: "2025-01-06T10:00:00.000000Z",
        },
        {
          id: 6,
          sentAt: "replaced",
          kind: "event",
          next: 7,
          nextDay: "2025-01-06T10:00:00.000000Z",
        },
        {
          id: 4,
          sentAt: "replaced",
          kind: "message",
          nextDay: "2025-01-05T10:00:00.000000Z",
        },
      ])
    })

    testInTransaction("aggregates and groups the common columns", async () => {
      expect(await tagged.count()).toBe(6)
      expect(await tagged.limit(4).max("id")).toBe(4)
      expect(await tagged.groupBy("id").count()).toBe(6)
      expect(
        await tagged
          .clearSelect()
          .groupBy("id")
          .select(row => ({
            last: max(row.id),
          }))
          .limit(1),
      ).toEqual([{ last: 1 }])
    })

    testInTransaction("pages by columns, also with the text of the sort keys", async () => {
      const latest = (await tagged).toReversed()
      const sorted = unionAll(messages, events).orderBy({ id: "desc" })
      const [{ items }] = (await db.task.where({ id: 1 }).select(() => ({
        items: withSortKeyText(sorted.limit(3)),
      }))) as [{ items: { item: unknown; sortKeyText: object }[] }]

      expect(await sorted.offset(1).limit(3)).toStrictEqual(latest.slice(1, 4))
      expect(await sorted.after(latest[1]!).limit(3)).toStrictEqual(latest.slice(2, 5))
      expect(await sorted.before(latest[4]!).limit(9)).toStrictEqual(latest.slice(0, 4))
      expect(items).toStrictEqual(
        latest.slice(0, 3).map(item => ({ item, sortKeyText: { id: String(item.id) } })),
      )
    })

    testInTransaction(
      "pages by the text of a column with a read expression and of a replaced one",
      async () => {
        const columns = {
          id: t.integer,
          sentAt: t.timestamptzPortable.columnName("sent_at"),
        }
        const portableDb = bindSchema(
          defineSchema({
            task,
            message: declareTable("message", columns),
            event: declareTable("event", columns),
          }),
          database,
        )
        const query = unionAll(
          portableDb.message.select("id", "sentAt", () => ({
            kind: fixed("message"),
          })),
          portableDb.event.select("id", "sentAt", event => ({
            kind: fixed("event"),
            next: event.id.add(1),
          })),
        )
          .orderBy({ sentAt: "desc" }, "id")
          .select(() => ({
            id: fixed("replaced"),
          }))
        const page = withSortKeyText(query.limit(2))
        const sentAt = "2025-01-05T10:00:00.000000Z"
        // The text that PostgreSQL gives for the column, rather than that of the read expression.
        const { sentAtText } = await db.message.find(5).select(message => ({
          sentAtText: sql(t.text)`${message.sentAt}::text`,
        }))
        const [messageRow, eventRow] = await page

        expect(messageRow).toStrictEqual({
          item: { id: "replaced", sentAt, kind: "message" },
          sortKeyText: { sentAt: sentAtText, id: "5" },
        })
        expect(eventRow).toStrictEqual({
          item: { id: "replaced", sentAt, kind: "event", next: 7 },
          sortKeyText: { sentAt: sentAtText, id: "6" },
        })
        expect(
          await portableDb.task.find(1).select(() => ({
            page,
          })),
        ).toStrictEqual({ page: [messageRow!, eventRow!] })
        const values = toSortKeyValues(query, messageRow!.sortKeyText)
        expect(await query.after(values)).toStrictEqual((await query).slice(1))
        expect(await query.before(values)).toEqual([])
      },
    )

    testInTransaction("sorts and pages by a field that replaces a varying field", async () => {
      // One of the queries has no field `at`.
      const query = unionAll(messages, events)
        .select(row => ({
          at: row.id.mul(-1),
        }))
        .orderBy("at")

      expect((await query).map(row => row.id)).toEqual([6, 5, 4, 3, 2, 1])
      expect((await query.after({ at: -4 }).limit(2)).map(row => row.id)).toEqual([3, 2])
      expect((await query.before({ at: -4 })).map(row => row.id)).toEqual([6, 5])
    })
  })

  testInTransaction(
    "splits the whole list into the same rows by offset, after, and before",
    async () => {
      // The type of `sentAt` reads the column by an expression.
      const portableColumns = {
        id: t.integer,
        taskId: t.integer.columnName("task_id"),
        author: t.text.nullable(),
        sentAt: t.timestamptzPortable.columnName("sent_at"),
      }
      const portableDb = bindSchema(
        defineSchema({
          message: declareTable("message", portableColumns),
          event: declareTable("event", portableColumns),
        }),
        database,
      )
      const portable = unionAll(portableDb.message.select("*"), portableDb.event.select("*"))
      for (const sorted of [
        portable.orderBy({ sentAt: "desc" }, "id"),
        feed.orderBy("id"),
        feed.orderBy({ sentAt: "desc" }, "id"),
        feed.orderBy({ author: "desc" }, "id"),
        feed.orderBy(row => [asc(row.author.isNull()), row.author, desc(row.id)]),
      ]) {
        const all = await sorted
        const texts = await withSortKeyText<StateOf<typeof sorted>, "bound">(sorted)
        expect(all).toHaveLength(6)
        for (let index = 0; index < all.length; index++) {
          const row = all[index]!
          expect(texts[index]!.item).toEqual(row)
          expect(await sorted.offset(index).limit(2)).toEqual(all.slice(index, index + 2))
          for (const values of [row, toSortKeyValues(sorted, texts[index]!.sortKeyText)]) {
            expect(await sorted.after(values).limit(2)).toEqual(all.slice(index + 1, index + 3))
            expect(await sorted.before(values)).toEqual(all.slice(0, index))
          }
        }
      }
    },
  )

  testInTransaction(
    "reads at most 40 rows of the tables for a page of 20, and evaluates its nested query 20 times",
    async () => {
      await database.script(`
      INSERT INTO message SELECT 2 * n, 3, 'Eve', 0, now(), '{}' FROM generate_series(100, 3000) n;
      INSERT INTO event SELECT 2 * n + 1, 3, 'Eve', 0, now(), '{}' FROM generate_series(100, 3000) n;
      ANALYZE message, event;
    `)
      const selectTask = (row: { taskId: Expression<number> }) => ({
        task: db.task.where(task => task.id.eq(row.taskId)).pluck("name"),
      })
      const page = unionAll(db.message.select("id", "taskId"), db.event.select("id", "taskId"))
        .orderBy({ id: "desc" })
        .after({ id: 4001 })
        .limit(20)
        .select(selectTask)
      const explained = await explainStatement(database, db.$compile(page), { plan: "custom" })
      const scans = explained.findNodes(node =>
        ["message", "event"].includes(node["Relation Name"] ?? ""),
      )

      expect((await page).map(row => row.id)).toEqual(
        Array.from({ length: 20 }, (_, n) => 4000 - n),
      )
      expect(await page.after({ id: 4001 }).offset(1)).toEqual((await page.limit(21)).slice(1))
      expect(scans).toHaveLength(2)
      expect(scans.reduce((rows, node) => rows + node["Actual Rows"], 0)).toBeLessThanOrEqual(40)
      expect(
        explained
          .findNodes(node => node["Relation Name"] === "task")
          .map(node => node["Actual Loops"]),
      ).toEqual([20])

      const selectOwnTask = (row: { taskId: Expression<number> }) => ({
        kind: fixed("row"),
        task: db.task.where(task => task.id.eq(row.taskId)).select("name"),
        lastTask: db.task.where(task => task.id.eq(row.taskId)).max("id"),
      })
      const tagged = unionAll(
        db.message.select("id", selectOwnTask),
        db.event.select("id", selectOwnTask).select(() => ({
          kind: fixed("event"),
        })),
        db.task.where({ id: 1 }).select("id"),
      )
        .orderBy({ id: "desc" })
        .after({ id: 4001 })
        .limit(20)
      const explainedTagged = await explainStatement(database, db.$compile(tagged), {
        plan: "custom",
      })

      const loops = explainedTagged
        .findNodes(node => node["Relation Name"] === "task")
        .map(node => node["Actual Loops"])

      expect(await tagged).toHaveLength(20)
      // The scan of the third query, and two nested queries in each of the others, each of which runs at most once for a row of the page.
      expect(loops).toHaveLength(5)
      expect(Math.max(...loops)).toBeLessThanOrEqual(20)
    },
  )
})
