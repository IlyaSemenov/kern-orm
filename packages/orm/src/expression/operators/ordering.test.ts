import { expect, it } from "bun:test"

import { describePostgres } from "../../../testing/postgres"
import { bindSchema } from "../../execution/db"
import { from } from "../../query/select"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { and, not } from "../predicates"
import { sql } from "../sql"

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

it("between compares with two bounds of the expression type", () => {
  const event = declareTable("event", {
    at: t.timestamptz,
    rank: t.integer,
    limit: t.integer,
  })

  expect(
    from(event)
      .where(columns =>
        and(
          columns.at.between(new Date("2026-01-01T00:00:00Z"), "2026-02-01T00:00:00Z"),
          not(columns.rank.between(1, columns.limit.add(1))),
        ),
      )
      .toSQL(),
  ).toMatchObject({
    text: 'SELECT FROM "event" AS "event" WHERE "event"."at" BETWEEN $1 AND $2 AND NOT "event"."rank" BETWEEN $3 AND "event"."limit" + $4',
    parameters: ["2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00Z", "1", "1"],
  })
  expect(
    from(event)
      .where(columns => columns.rank.between(sql`1 + 1`, from(event).max("rank")).eq(true))
      .toSQL().text,
  ).toBe(
    'SELECT FROM "event" AS "event" WHERE ("event"."rank" BETWEEN (1 + 1) AND (SELECT max("event_2"."rank") AS "max" FROM "event" AS "event_2")) = $1',
  )
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const event = declareTable("event", {
    rank: t.integer,
  })

  useTestFixture(() =>
    database.script(`
      CREATE TABLE event (rank integer NOT NULL);
      INSERT INTO event VALUES (1), (2), (3), (4);
    `),
  )

  const events = bindSchema(defineSchema({ event }), database).event.orderBy("rank")

  it("between includes both bounds, and matches nothing when the first is greater", () =>
    testTransaction(async () => {
      expect(await events.where(row => row.rank.between(2, 3)).pluck("rank")).toEqual([2, 3])
      expect(await events.where(row => row.rank.between(3, 2)).pluck("rank")).toEqual([])
      expect(await events.where(row => not(row.rank.between(2, sql`1 + 2`))).pluck("rank")).toEqual(
        [1, 4],
      )
    }))
})
