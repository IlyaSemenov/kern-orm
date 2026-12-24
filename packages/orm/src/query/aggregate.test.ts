import { expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import type { ScalarProjection } from "../ast/nodes"
import { avg, sum } from "../expression/aggregates"
import { param, sql } from "../expression/sql"
import { declareTable } from "../table/table"
import type { AnyType } from "../type/type"
import { defineType } from "../type/type"
import * as t from "../types"

import { countType, isAggregateQuery } from "./aggregate"
import type { AnySelectQuery } from "./select"
import { from } from "./select"

/** Text of `Number.MAX_SAFE_INTEGER`, the largest integer that a number holds exactly. */
const maxSafe = String(Number.MAX_SAFE_INTEGER)

/** Text of the integer after `Number.MAX_SAFE_INTEGER`, the first one that a number cannot hold exactly. */
const beyondSafe = String(BigInt(Number.MAX_SAFE_INTEGER) + 1n)

/** Type of `numeric` values truncated to `bigint` values, whose decoding reads the fractional value of an average. */
const truncated = t.numeric.transform({
  decode: text => BigInt(Math.trunc(Number(text))),
  encode: (value: bigint | number) => value,
})

const post = declareTable("post", {
  title: t.text,
  views: t.integer,
  stars: t.integer.transform({
    decode: stars => ({ stars }),
    encode: (value: { stars: number }) => value.stars,
  }),
  bytes: t.bigint,
  optionalBytes: t.bigint.nullable(),
  bytesText: t.bigint.transform({ decode: String }),
  truncatedTotal: truncated,
})

it("decodes a count as a number, rejecting a count outside the safe integer range", () => {
  expect(countType.decode(maxSafe)).toBe(Number.MAX_SAFE_INTEGER)
  expect(() => countType.decode(beyondSafe)).toThrow(
    `Count ${beyondSafe} is outside the safe integer range of numbers`,
  )
})

/** Type of the value of aggregate query `query`. */
function typeOf(query: AnySelectQuery): AnyType {
  return (query.node.projections[0] as ScalarProjection).type
}

it("decodes an aggregate by the type of its argument, and a count as a count", () => {
  expect(typeOf(from(post).max("title"))).toBe(t.text)
  expect(typeOf(from(post).sum("bytes"))).toBe(t.bigint)
  expect(typeOf(from(post).avg("truncatedTotal"))).toBe(truncated)
  expect(typeOf(from(post).count("title"))).toBe(countType)
  expect(typeOf(from(post).countDistinct("title"))).toBe(countType)
})

it("decodes a sum of integer values by their type, rejecting a sum outside the safe integer range", () => {
  const sum = typeOf(from(post).sum("views"))

  expect(typeOf(from(post).sum(columns => columns.views))).toBe(sum)
  expect(sum.decode(maxSafe)).toBe(Number.MAX_SAFE_INTEGER)
  expect(() => sum.decode(beyondSafe)).toThrow(
    `Sum ${beyondSafe} is outside the safe integer range of numbers`,
  )
  expect(() => sum.decode(`-${beyondSafe}`)).toThrow(
    `Sum -${beyondSafe} is outside the safe integer range of numbers`,
  )
  expect(sum.encode(0)).toBe("0")
  expect(typeOf(from(post).sum("stars")).decode("6")).toEqual({ stars: 6 })
})

it("decodes NULL of a sum of integer values, such as without rows, as their type does", () => {
  const scored = declareTable("scored", {
    views: t.integer,
    bonus: t.integer.nullable().transformWithNull({ decodeNull: () => undefined }),
  })
  const sum = typeOf(from(scored).sum("bonus"))

  expect(sum.decodeNull!()).toBeUndefined()
  expect(sum.decode("6")).toBe(6)
  expect(() => sum.decode(beyondSafe)).toThrow(
    `Sum ${beyondSafe} is outside the safe integer range of numbers`,
  )
  expect(typeOf(from(scored).sum("views")).decodeNull).toBeUndefined()
  expect(typeOf(from(scored).max("bonus"))).toBe(scored.columns.bonus.type)
})

it("rejects a sum of integer values of a type with a read expression, whose result its check of the range cannot read", () => {
  const read = (value: string) => `'#' || ${value}`
  const tag = declareTable("tag", {
    views: defineType({ sqlType: "integer", read }).transform({
      decode: text => Number(text.slice(1)),
    }),
    bytes: defineType({ sqlType: "bigint", read }).transform({
      decode: text => BigInt(text.slice(1)),
    }),
  })

  expect(getThrownError(() => from(tag).sum("views"))).toEqual(
    new TypeError(
      "sum of integer values of a type with a read expression cannot reject a sum outside the safe integer range of numbers, since the type decodes the result of the expression; sum a sql fragment of the column with a type of the bigint sum",
    ),
  )
  // PostgreSQL sums `bigint` values as a `numeric`, which no check reads.
  expect(typeOf(from(tag).sum("bytes"))).toBe(tag.columns.bytes.type)
})

it("gives a sum of integer values the operators of their type", () => {
  const near = t.integer.withOperators({
    near: (self, value: number) => sql`abs(${self} - ${param(self, value)}) < 10`,
  })
  const rated = declareTable("rated", {
    views: near,
  })
  const query = from(rated).where(() => from(rated).sum("views").expr().near(5))

  expect(typeOf(from(post).sum("views")).operators).toEqual(t.integer.operators)
  expect(query.toSQL()).toEqual({
    text: 'SELECT FROM "rated" AS "rated" WHERE abs((SELECT sum("rated_2"."views") AS "sum" FROM "rated" AS "rated_2") - $1) < 10',
    parameters: ["5"],
  })
})

it("gives an average of integer values a numeric type with the conversions and operators of theirs", () => {
  const read = (value: string) => `'#' || ${value}`
  const scored = declareTable("scored", {
    views: t.integer,
    rank: t.smallint,
    tagged: defineType({ sqlType: "integer", read }).transform({
      decode: text => Number(text.slice(1)),
      encode: (value: number) => `${value}`,
    }),
    // A stored value can decode to `null`, and `null` is stored as a value.
    bonus: t.integer.transformWithNull({
      decode: value => (value === 0 ? null : value * 10),
      encode: (value: number) => value / 10,
      decodeNull: () => undefined,
      encodeNull: () => 0,
    }),
    optionalViews: t.integer.nullable(),
    near: t.integer.withOperators({
      near: (self, value: number) => sql`abs(${self} - ${param(self, value)}) < 10`,
    }),
  })
  const average = typeOf(from(scored).avg("views"))
  const tagged = typeOf(from(scored).avg("tagged"))
  const bonus = typeOf(from(scored).avg("bonus"))

  expect(typeOf(from(scored).avg(columns => columns.views))).toBe(average)
  expect(average.castType).toBe("numeric")
  expect(average.decode("1.5000000000000000")).toBe(1.5)
  expect(average.encode(1.5)).toBe("1.5")
  expect(average.operators).toEqual(t.integer.operators)
  expect(average.decodeNull).toBeUndefined()
  expect(typeOf(from(scored).avg("rank")).castType).toBe("numeric")
  expect(tagged.read!("1")).toBe("'#' || 1")
  expect(tagged.decode("#1.5")).toBe(1.5)
  expect(bonus.decode("1.5")).toBe(15)
  expect(bonus.decode("0")).toBeNull()
  expect(from(scored).avg("bonus").coalesce(15).toSQL().parameters).toEqual(["1.5"])
  expect(from(scored).avg("bonus").coalesce(null).toSQL().parameters).toEqual(["0"])
  expect(bonus.decodeNull!()).toBeUndefined()
  expect(bonus.isNullable).toBe(false)
  expect(typeOf(from(scored).avg("optionalViews")).isNullable).toBe(true)
  expect(
    from(scored)
      .where(() => from(scored).avg("near").expr().near(1.5))
      .toSQL(),
  ).toEqual({
    text: 'SELECT FROM "scored" AS "scored" WHERE abs((SELECT avg("scored_2"."near") AS "avg" FROM "scored" AS "scored_2") - $1) < 10',
    parameters: ["1.5"],
  })
})

it("takes a fractional sum of averages of integer values, and checks the rounded number against the safe integer range", () => {
  const groups = from(post).groupBy("title")
  const sums = [
    typeOf(groups.sum(post => avg(post.views))),
    // Arithmetic and another sum keep the check of the range.
    typeOf(groups.sum(post => avg(post.views).mul(2))),
    typeOf(groups.sum(() => sum(from(post).avg("views")))),
  ]

  for (const type of sums) {
    expect(type.castType).toBe("numeric")
    expect(type.decode("4.5000000000000000")).toBe(4.5)
    expect(type.decode("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER)
    expect(type.decode("9007199254740991.25")).toBe(Number.MAX_SAFE_INTEGER)
    expect(type.decode("-9007199254740991.25")).toBe(Number.MIN_SAFE_INTEGER)
    for (const text of ["9007199254740991.5", "-9007199254740991.5", "9007201398030335"]) {
      expect(getThrownError(() => type.decode(text))).toEqual(
        new RangeError(`Sum ${text} is outside the safe integer range of numbers`),
      )
    }
  }
})

it("rejects the average of bigint values unless an expression gives it a type that can represent fractional values", () => {
  for (const column of ["bytes", "optionalBytes", "bytesText"] as const) {
    expect(() => from(post).avg(column)).toThrow(
      "avg of bigint values requires a type that can represent fractional values; average a sql fragment of the column with t.doublePrecision or t.numeric",
    )
  }
  expect(typeOf(from(post).avg(columns => sql(t.doublePrecision)`${columns.bytes}`))).toBe(
    t.doublePrecision,
  )
})

it("tells an aggregate query, also after the methods that keep its value", () => {
  const aggregated = from(post)
    .max("title")
    .where({ title: "First" })
    .take()
    .optional()
    .coalesce("Untitled")

  expect(isAggregateQuery(from(post).count().node)).toBe(true)
  expect(isAggregateQuery(aggregated.node)).toBe(true)
  expect(isAggregateQuery(from(post).get("title").node)).toBe(false)
  expect(isAggregateQuery(from(post).node)).toBe(false)
})
