import { describe, expect, it } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { compileStatement } from "../compiler/postgres/compile"
import { bindSchema } from "../execution/db"
import { lower } from "../lowering/testing"
import { matches } from "../query/matches"
import { from } from "../query/select"
import { decodeResult } from "../result/result"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import { text } from "../type/builtins/text"
import { defineType } from "../type/type"
import * as t from "../types"

import { getType, toValueNode } from "./expression"
import { equalityOperators } from "./operators/equality"
import { orderingOperators } from "./operators/ordering"
import { and, not, or } from "./predicates"
import { param, sql } from "./sql"

const user = declareTable("user", {
  id: t.uuid,
  name: t.text,
})

describe("Boolean results", () => {
  const value = param(t.integer, 1)
  const name = param(t.text, "a")

  const results = [
    ["eq", value.eq(1)],
    ["ne", value.ne(1)],
    ["lt", value.lt(1)],
    ["lte", value.lte(1)],
    ["gt", value.gt(1)],
    ["gte", value.gte(1)],
    ["in", value.in([1])],
    ["in with an empty list", value.in([])],
    ["isNull", value.isNull()],
    ["isNotNull", value.isNotNull()],
    ["like", name.like("a%")],
    ["ilike", name.ilike("a%")],
    ["and", and(value.eq(1), value.eq(2))],
    ["or", or(value.eq(1), value.eq(2))],
    ["not", not(value.eq(1))],
    ["empty and", and()],
    ["empty or", or()],
  ] as const

  it.each(results)("of %s have the Boolean type", (_name, expression) => {
    expect(getType(expression)).toBe(t.boolean)
  })

  it("decode PostgreSQL Boolean values and keep NULL", () => {
    const compiled = compileStatement(
      lower(
        from(user).select(() => ({
          result: value.eq(1),
        })),
      ),
    )
    expect(decodeResult(compiled, [["t"], ["f"], [null]])).toEqual([
      { result: true },
      { result: false },
      { result: null },
    ])
  })

  it("compare with Boolean values", () => {
    expect(from(user).where(value.eq(1).eq(true)).toSQL().parameters).toEqual(["1", "1", "t"])
  })
})

describePostgres("null tests", ({ database, testTransaction }) => {
  const db = bindSchema(defineSchema({ user }), database)

  it("distinguishes IS NOT NULL from negating IS NULL on a row with a NULL field", async () => {
    const row = sql`ROW(1, NULL)`
    const query = db.$select({
      isNull: row.isNull(),
      isNotNull: row.isNotNull(),
      negated: not(row.isNull()),
    })
    expect(await testTransaction(async () => await query)).toEqual({
      isNull: false,
      isNotNull: false,
      negated: true,
    })
  })
})

describe("comparisons of a composite type", () => {
  const size = defineType({ sqlType: "size", composite: true }).withOperators(orderingOperators)
  const item = declareTable("item", {
    id: t.integer,
    size: size.primaryKey(),
    label: size
      .nullable()
      .transformWithNull({ encode: (value: string) => (value === "" ? null : value) })
      .unique(),
  })

  it("cast the parameter of a plain value to the type", () => {
    expect(from(item).where({ size: "(1,2)" }).toSQL()).toEqual({
      text: 'SELECT FROM "item" AS "item" WHERE "item"."size" = $1::size',
      parameters: ["(1,2)"],
    })
    expect(
      from(item)
        .where(item =>
          and(
            item.size.in(["(1,2)", "(2,1)"]),
            item.size.between("(1,1)", "(2,2)"),
            param(item.size, "(1,2)").lt(item.size),
          ),
        )
        .toSQL().text,
    ).toEndWith(
      'WHERE "item"."size" IN ($1::size, $2::size) AND "item"."size" BETWEEN $3::size AND $4::size AND $5::size < "item"."size"',
    )
  })

  it("add no cast to a value that a column takes, which types the parameter", () => {
    expect(from(item).find("(1,2)").update({ size: "(1,3)" }).toSQL().text).toBe(
      'UPDATE "item" AS "item" SET "size" = $1 WHERE "item"."size" = $2::size',
    )
    expect(from(item).insert({ id: 1, size: "(1,2)" }).toSQL().text).toContain("VALUES ($1, $2)")
  })

  it("add no cast to a type without the composite option", () => {
    const unmarked = declareTable("item", {
      size: defineType({ sqlType: "size" }).withOperators(orderingOperators),
    })

    expect(from(unmarked).where({ size: "(1,2)" }).toSQL().text).toEndWith("= $1")
  })

  describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
    const items = bindSchema(defineSchema({ item }), database).item.orderBy("id")

    useTestFixture(() =>
      database.script(`
        CREATE TYPE size AS (width integer, height integer);
        CREATE TABLE item (id integer NOT NULL, size size PRIMARY KEY, label size UNIQUE);
        INSERT INTO item VALUES (1, '(1,1)', '(1,1)'), (2, '(1,2)', NULL), (3, '(2,1)', '(,)');
      `),
    )

    it("match the records of the value", async () => {
      const found = await testTransaction(async () => ({
        eq: await items.where(item => item.size.eq("(1,2)")).pluck("id"),
        ne: await items.where(item => item.size.ne("(1,2)")).pluck("id"),
        inOne: await items.where(item => item.size.in(["(1,2)"])).pluck("id"),
        inSeveral: await items.where(item => item.size.in(["(1,2)", "(2,1)"])).pluck("id"),
        lt: await items.where(item => item.size.lt("(1,2)")).pluck("id"),
        between: await items.where(item => item.size.between("(1,2)", "(3,)")).pluck("id"),
        paramOnTheLeft: await items
          .where(item => param(item.size, "(1,2)").eq(item.size))
          .pluck("id"),
        paramInFragment: await items
          .where(
            item =>
              sql`${item.size} BETWEEN SYMMETRIC ${param(item.size, "(2,1)")} AND ${param(item.size, "(1,2)")}`,
          )
          .pluck("id"),
        object: await items.where({ size: "(1,2)" }).pluck("id"),
        objectOfConversions: await items.where({ label: "(1,1)" }).pluck("id"),
        matches: await items.where(item => matches(item, { size: "(1,2)" })).pluck("id"),
        find: await items.find("(1,2)").get("id"),
        findBy: await items.findBy({ label: "(1,1)" }).get("id"),
      }))

      expect(found).toEqual({
        eq: [2],
        ne: [1, 3],
        inOne: [2],
        inSeveral: [2, 3],
        lt: [1],
        between: [2, 3],
        paramOnTheLeft: [2],
        paramInFragment: [2, 3],
        object: [2],
        objectOfConversions: [1],
        matches: [2],
        find: 2,
        findBy: 1,
      })
    })
  })
})

describe("operators of a type", () => {
  it("add custom operators to columns of the type", () => {
    const vector = defineType({ sqlType: "vector" })
      .transform({
        decode: text => JSON.parse(text) as number[],
        encode: (value: number[]) => JSON.stringify(value),
      })
      .withOperators({
        isWithin: (self, other: number[], distance: number) =>
          sql`${self} <-> ${param(self, other)} < ${distance}`,
      })
      .withParameters((dimensions: number) => `vector(${dimensions})`)
    const doc = declareTable("doc", {
      embedding: vector.with(3),
    })

    expect(
      from(doc)
        .where(columns => columns.embedding.isWithin([1, 2, 3], 0.5))
        .toSQL(),
    ).toMatchObject({
      text: 'SELECT FROM "doc" AS "doc" WHERE "doc"."embedding" <-> $1 < $2',
      parameters: ["[1,2,3]", "0.5"],
    })
  })

  it("keep working on a type derived with transform", () => {
    const tags = t.text.transform({
      decode: value => value.split(","),
      encode: (value: string[]) => value.join(","),
    })
    const post = declareTable("post", {
      tags,
    })

    expect(
      from(post)
        .where(columns => and(columns.tags.like("a%"), columns.tags.eq(["a", "b"])))
        .toSQL().parameters,
    ).toEqual(["a%", "a,b"])
  })

  it("receive self with the operators of the type they were added to", () => {
    const code = defineType({ sqlType: "text" })
      .withOperators(equalityOperators)
      .withOperators({
        eq: (self, value: string) => self.ne(value),
        ne: (self, value: number) => sql`${self} <> ${value.toFixed(0)}`,
      })
    const item = declareTable("item", {
      code,
    })

    expect(
      from(item)
        .where(columns => and(columns.code.eq("a"), columns.code.ne(1)))
        .toSQL(),
    ).toMatchObject({
      text: 'SELECT FROM "item" AS "item" WHERE "item"."code" <> $1 AND ("item"."code" <> $2)',
      parameters: ["a", "1"],
    })
  })

  it("receive self of the type they were added to on every type derived from it", () => {
    const received: unknown[] = []
    const amount = t.numeric.withOperators({
      isAbove: (self, limit: number) => {
        received.push(getType(self))
        return sql`${self} > ${param(self, limit)}`
      },
    })
    const cents = amount.transform({
      decode: value => Number(value) * 100,
      encode: (value: number) => value / 100,
    })
    const price = declareTable("price", {
      amount,
      nullable: amount.nullable(),
      scaled: amount.with(10, 2),
      narrowed: amount.of<"1" | "2">(),
      cents,
      nullableCents: cents.nullable().with(10, 2),
    })

    const statement = from(price)
      .where(columns =>
        and(
          columns.amount.isAbove(1),
          columns.nullable.isAbove(2),
          columns.scaled.isAbove(3),
          columns.narrowed.isAbove(4),
          columns.cents.isAbove(5),
          columns.nullableCents.isAbove(6),
        ),
      )
      .toSQL()

    // The limits are encoded by `numeric`, not by the types of cents, which would divide them by 100.
    expect(statement.parameters).toEqual(["1", "2", "3", "4", "5", "6"])
    expect(received).toHaveLength(6)
    expect(received.every(type => type === t.numeric)).toBe(true)
  })

  it("may use the names of expression internals and of Object.prototype", () => {
    const tagged = defineType({ sqlType: "text" }).withOperators({
      ...equalityOperators,
      node: (self, value: string) => sql`${self} = ${value}`,
      type: (self, value: string) => sql`${self} <> ${value}`,
      ["__proto__"]: (self, value: string) => sql`${self} > ${value}`,
    })
    const account = declareTable("account", {
      email: tagged,
    })

    expect(
      from(account)
        .where(columns =>
          and(
            columns.email.node("a"),
            columns.email.type("b"),
            columns.email["__proto__"]("c"),
            columns.email.eq("d"),
          ),
        )
        .toSQL().text,
    ).toEndWith(
      'WHERE ("account"."email" = $1) AND ("account"."email" <> $2) AND ("account"."email" > $3) AND "account"."email" = $4',
    )
  })

  it("reject the name then, which would make expressions thenable", () => {
    // oxlint-disable-next-line unicorn/no-thenable -- the test passes the forbidden name on purpose
    expect(() => t.text.withOperators({ then: self => self })).toThrow('Operator "then"')
  })

  it("replace an earlier operator of the same name", () => {
    const caseless = defineType({ sqlType: "text" }).withOperators({
      ...equalityOperators,
      eq: (self, value: string) => sql`lower(${self}) = lower(${value})`,
    })
    const account = declareTable("account", {
      email: caseless,
    })

    expect(
      from(account)
        .where(columns => columns.email.eq("A@example.com"))
        .toSQL().text,
    ).toEndWith('WHERE lower("account"."email") = lower($1)')
  })

  it("apply to a SQL fragment of the type", () => {
    expect(
      from(user)
        .where(columns => sql(text)`lower(${columns.name})`.ilike("a%"))
        .toSQL().text,
    ).toEndWith('WHERE (lower("user"."name")) ILIKE $1')
  })
})

describe("toValueNode", () => {
  const db = bindSchema(
    defineSchema({ user }),
    createDatabase({ driver: createRecordingDriver().driver }),
  )

  it("takes a query of one value as a query in an expression, with its Db", () => {
    const name = db.user.where({ id: "user-id" }).get("name")
    const count = from(user).count()

    expect(toValueNode(name)).toEqual({ kind: "nestedQuery", query: name.node, db })
    expect(toValueNode(count, t.integer)).toEqual({
      kind: "nestedQuery",
      query: count.node,
      db: undefined,
    })
  })

  it("rejects a query of records or of an array, and a query of another class", () => {
    for (const query of [
      from(user),
      from(user).take(),
      from(user).pluck(columns => columns.name.eq("Ann")),
    ]) {
      expect(() => toValueNode(query)).toThrow(
        "An expression takes a query of one value, such as of get, an aggregate, or exists, not a query of records or of an array",
      )
    }
    for (const [query, subject] of [
      [db.$select({}), "$select"],
      [db.user.insert({ id: "user-id", name: "Ann" }), "insert, update, or delete"],
      [db.$query`SELECT TRUE`, "SQL text"],
    ] as const) {
      expect(() => toValueNode(query)).toThrow(
        `An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of ${subject}`,
      )
    }
  })
})
