import { expect, it } from "bun:test"

import { from } from "../../query/select"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { and } from "../predicates"

it("ordering operators compare ordered types with operands of their type", () => {
  const event = declareTable("event", {
    at: t.timestamptz,
    rank: t.integer,
  })
  const after = new Date("2026-01-01T00:00:00Z")

  expect(
    from(event)
      .where(columns => and(columns.at.gte(after), columns.rank.lt(10)))
      .toSQL(),
  ).toMatchObject({
    text: 'SELECT FROM "event" AS "event" WHERE "event"."at" >= $1 AND "event"."rank" < $2',
    parameters: ["2026-01-01T00:00:00.000Z", "10"],
  })
})

it("ordering operators compare with the value of a query of one value as a scalar subquery", () => {
  const event = declareTable("event", {
    rank: t.integer,
  })

  expect(
    from(event)
      .where(columns => columns.rank.lt(from(event).max("rank")))
      .toSQL().text,
  ).toBe(
    'SELECT FROM "event" AS "event" WHERE "event"."rank" < (SELECT max("event_2"."rank") AS "max" FROM "event" AS "event_2")',
  )
})
