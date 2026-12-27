import { describe, expect, it } from "bun:test"
import { runInNewContext } from "node:vm"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, sql as dbSql } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { falseNode, trueNode } from "../ast/nodes"
import { bindSchema } from "../execution/db"
import { matches } from "../query/matches"
import { from } from "../query/select"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import type { Expression } from "./expression"
import { toExpression, toNode } from "./expression"
import { and, not, or } from "./predicates"
import { param, sql } from "./sql"

const user = declareTable("user", {
  id: t.uuid,
  name: t.text,
})
const predicate = (name: string) => toExpression(from(user).where({ name }).node.filters.user!)
const trueExpression = toExpression(trueNode)
const falseExpression = toExpression(falseNode)

describe("and", () => {
  it("yields TRUE without operands", () => {
    expect(toNode(and())).toBe(trueNode)
  })

  it("drops TRUE and is absorbed by FALSE", () => {
    const condition = predicate("Alice")
    expect(toNode(and(trueExpression, condition))).toBe(toNode(condition))
    expect(toNode(and(condition, falseExpression))).toBe(falseNode)
  })
})

describe("or", () => {
  it("yields FALSE without operands", () => {
    expect(toNode(or())).toBe(falseNode)
  })

  it("drops FALSE and is absorbed by TRUE", () => {
    const condition = predicate("Alice")
    expect(toNode(or(falseExpression, condition))).toBe(toNode(condition))
    expect(toNode(or(condition, trueExpression))).toBe(trueNode)
  })

  // Orchid ORM dropped the other branch: https://github.com/romeerez/orchid-orm/issues/842
  it("keeps the other branch when IN gets an empty list", () => {
    const query = from(user)
      .select("id")
      .where(columns => or(columns.id.in([]), columns.name.in(["Alice"])))

    expect(query.toSQL().text).toEndWith('WHERE "user"."name" IN ($1)')
  })
})

describe("not", () => {
  it("inverts constants", () => {
    expect(toNode(not(trueExpression))).toBe(falseNode)
    expect(toNode(not(falseExpression))).toBe(trueNode)
  })

  it("cancels a double negation", () => {
    const condition = predicate("Alice")
    expect(toNode(not(not(condition)))).toBe(toNode(condition))
  })
})

describe("a condition that is not one", () => {
  const message = "A condition must be an expression"
  class ComputedFilter {
    get name() {
      return "Alice"
    }
  }
  const values = [
    false,
    true,
    0,
    "",
    null,
    undefined,
    [],
    [{ name: "Alice" }],
    new Date(),
    new Boolean(false),
    new Map(),
    new ComputedFilter(),
    dbSql`TRUE`,
  ]

  it("rejects a value other than an object of column values in and, or, and not", () => {
    for (const value of values) {
      expect(() => and(value as never)).toThrow(message)
      expect(() => or(value as never)).toThrow(message)
      expect(() => not(value as never)).toThrow(message)
    }
  })

  // Keyless values such as false or a Date must not become an empty object condition that selects every row.
  it("rejects it in where, also from a callback, rather than selecting every row", () => {
    const query = from(user).select("id")

    for (const value of values) {
      expect(() => query.where(value as never)).toThrow(message)
      expect(() => query.where((() => value) as never)).toThrow(message)
    }
  })

  it("keeps an empty plain object, also without a prototype or of another realm, which is TRUE", () => {
    const query = from(user).select("id")
    const unfiltered = 'SELECT "user"."id" AS "id" FROM "user" AS "user"'

    expect(query.where({}).toSQL().text).toBe(unfiltered)
    expect(query.where(Object.create(null) as object).toSQL().text).toBe(unfiltered)
    expect(query.where(runInNewContext("({})") as object).toSQL().text).toBe(unfiltered)
  })

  it("keeps an instance of a class with fields, whose keys are checked against the columns", () => {
    class NameFilter {
      name = "Alice"
    }
    class UnknownFilter {
      nickname = "Alice"
    }
    const query = from(user).select("id")

    expect(query.where(new NameFilter()).toSQL().text).toEndWith('WHERE "user"."name" = $1')
    expect(() => query.where(new UnknownFilter() as never)).toThrow("nickname")
  })
})

describe("queries", () => {
  const db = bindSchema(
    defineSchema({ user }),
    createDatabase({ driver: createRecordingDriver().driver }),
  )

  it("nest a query of one value, such as of exists, and reject another query rather than take it as column values", () => {
    const exists = db.user.exists()
    const value = from(user).get(columns => columns.name.eq("Ann"))
    const optional = value.optional()

    expect(toNode(and(exists))).toEqual({ kind: "nestedQuery", query: exists.node, db })
    expect(toNode(not(value))).toEqual({
      kind: "not",
      operand: { kind: "nestedQuery", query: value.node, db: undefined },
    })
    expect(toNode(or(optional))).toEqual({
      kind: "nestedQuery",
      query: optional.node,
      db: undefined,
    })
    expect(() => and(db.$select({}) as never)).toThrow("not a query of $select")
  })
})

describe("object conditions", () => {
  it("match the columns of the query in a callback", () => {
    expect(
      from(user)
        .where(columns => or({ name: "Alice" }, columns.id.in(["user-id"])))
        .toSQL().text,
    ).toEndWith('WHERE "user"."name" = $1 OR "user"."id" IN ($2)')
  })

  it("match the columns of the query without a callback", () => {
    expect(
      from(user)
        .where(or({ name: "Alice" }, not({ name: "Bob" })))
        .toSQL().text,
    ).toEndWith('WHERE "user"."name" = $1 OR NOT "user"."name" = $2')
  })

  it("simplify an empty object after resolution", () => {
    expect(
      from(user)
        .where(or({}, { name: "Alice" }))
        .toSQL().text,
    ).not.toContain("WHERE")
  })

  it("match a column with the eq of its type, including a replaced one", () => {
    const caseless = t.text.withOperators({
      eq: (self, value: string) => sql`lower(${self}) = lower(${value})`,
    })
    const account = declareTable("account", {
      email: caseless,
      aliases: t.array(caseless),
    })

    expect(from(account).where({ email: "a@example.com", aliases: [] }).toSQL().text).toEndWith(
      'WHERE (lower("account"."email") = lower($1)) AND "account"."aliases" = $2',
    )
  })

  it("match a column with the value of a query of one value as a scalar subquery", () => {
    expect(
      from(user)
        .where({ name: from(user).where({ id: "user-id" }).get("name") })
        .toSQL(),
    ).toEqual({
      text: 'SELECT FROM "user" AS "user" WHERE "user"."name" = (SELECT "user_2"."name" AS "name" FROM "user" AS "user_2" WHERE "user_2"."id" = $1 LIMIT 1)',
      parameters: ["user-id"],
    })
  })

  it("match a column with a custom eq of a type without SQL equality, and null without calling eq", () => {
    const jsonWithEq = t.json.withOperators({
      eq: (self, value: object) => sql`${self}::jsonb = ${param(t.jsonb, value)}`,
    })
    const account = declareTable("account", {
      settings: jsonWithEq.nullable(),
    })

    const query = from(account)
      .where({ settings: { theme: "dark" } })
      .toSQL()
    expect(query.text).toEndWith('WHERE "account"."settings"::jsonb = ($1::jsonb)')
    expect(query.parameters).toEqual(['{"theme":"dark"}'])
    expect(from(account).where({ settings: null }).toSQL().text).toEndWith(
      'WHERE "account"."settings" IS NOT DISTINCT FROM NULL',
    )
  })

  it("reject undefined when where is called, naming the column", () => {
    const account = declareTable("account", {
      id: t.uuid.primaryKey(),
      hint: t.text.nullable().transformWithNull({ decodeNull: () => "" }),
      settings: t.json.nullable(),
    })
    const getError = (column: string) =>
      new TypeError(
        `A condition got undefined for column "${column}" of table "account"; use whereDefined for optional filters`,
      )

    for (const column of ["id", "hint", "settings"]) {
      const values = { [column]: undefined }
      expect(getThrownError(() => from(account).where(values))).toEqual(getError(column))
    }
    // Types of matches reject undefined.
    const values = { id: undefined as never }
    for (const build of [
      () => from(account).where(and({ hint: "" }, values)),
      () => from(account).where(() => or(values)),
      () => from(account).where(not(values)),
      () => from(account).groupBy("id").having(values),
      () => from(account).where(columns => matches(columns, values)),
    ]) {
      expect(getThrownError(build)).toEqual(getError("id"))
    }
  })

  it("reject undefined with the call of where on the stack", () => {
    function filterUsers() {
      // Not returned, since Bun leaves out of the stack a function that returns a call.
      from(user).where({ id: undefined })
    }

    const { stack } = getThrownError(filterUsers) as Error
    expect(stack).toContain("filterUsers")
  })

  it("pass undefined to a replaced eq, whose operand may take it", () => {
    const tag = declareTable("tag", {
      name: t.text.withOperators({
        eq: (self, value: string | undefined) =>
          value === undefined ? sql`${self} <> ''` : sql`${self} = ${value}`,
      }),
    })

    expect(from(tag).where({ name: undefined }).toSQL()).toEqual({
      text: 'SELECT FROM "tag" AS "tag" WHERE "tag"."name" <> \'\'',
      parameters: [],
    })
  })

  it("reject an eq that does not return an expression", () => {
    const broken = t.text.withOperators({
      eq: (_self, _value: string) => true as unknown as Expression<boolean>,
    })
    const account = declareTable("account", {
      email: broken,
    })

    expect(() => from(account).where({ email: "a@example.com" })).toThrow(
      'The eq operator of column "email" of table "account" must return an expression',
    )
  })

  describe("of columns without eq", () => {
    const event = declareTable("event", {
      payload: t.json.nullable(),
      tags: t.array(t.json),
    })

    it("match only null", () => {
      expect(from(event).where({ payload: null }).toSQL().text).toEndWith(
        'WHERE "event"."payload" IS NOT DISTINCT FROM NULL',
      )
    })

    it("reject other values", () => {
      for (const values of [{ payload: { a: 1 } }, { tags: [] }]) {
        // @ts-expect-error A column without eq matches only null.
        expect(() => from(event).where(or(values))).toThrow("has no eq operator")
      }
    })
  })

  describePostgres("of columns of composite types", ({ database, testTransaction }) => {
    const item = declareTable("item", {
      id: t.integer.primaryKey(),
      size: defineType({ sqlType: "size" }).nullable(),
    })
    const items = bindSchema(defineSchema({ item }), database).item

    it("tell NULL from a value whose fields are all NULL, unlike isNull", async () => {
      const results = await testTransaction(async () => {
        await database.script(`
          CREATE TYPE size AS (width integer, height integer);
          CREATE TABLE item (id integer PRIMARY KEY, size size);
          INSERT INTO item VALUES (1, NULL), (2, '(,)'), (3, '(1,)'), (4, '(1,2)');
        `)
        const sorted = items.orderBy("id")
        return {
          where: await sorted.where({ size: null }).pluck("id"),
          not: await sorted.where(not({ size: null })).pluck("id"),
          matches: await sorted.where(item => matches(item, { size: null })).pluck("id"),
          isNull: await sorted.where(item => item.size.isNull()).pluck("id"),
        }
      })

      expect(results).toEqual({ where: [1], not: [2, 3, 4], matches: [1], isNull: [1, 2] })
    })
  })
})
