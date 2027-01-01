import { describe, expect, it } from "bun:test"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { count } from "../expression/aggregates"
import { FALSE, TRUE } from "../expression/constants"
import type { Expression } from "../expression/expression"
import { cast, coalesce } from "../expression/functions"
import { and, not, or } from "../expression/predicates"
import { param, sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { canSkipStatement } from "./can-skip-statement"
import { toSortKeyValues } from "./derived/sort-key-text"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import { defineExpression } from "./reusable-expression"
import type { AnySelectQuery } from "./select"
import { from } from "./select"

/** Ambient value that the function of `label` reads each time that it is called. */
let locale = "en"

const delivery = declareTable(
  "delivery",
  {
    id: t.integer.primaryKey(),
    city: t.text,
  },
  {
    computed: {
      // The tables read each other, so one of the functions declares its type.
      eventCount: (delivery): Expression<number> =>
        from(event).where({ deliveryId: delivery.id }).count().expr(),
    },
  },
)

const event = declareTable(
  "event",
  {
    id: t.integer.primaryKey(),
    deliveryId: t.integer,
    details: t.jsonb.of<{ kind?: string }>(),
    names: t.jsonb.of<Record<string, string>>(),
  },
  {
    computed: {
      kind: event => sql(t.text.nullable())`${event.details} ->> 'kind'`,
      label: event => sql(t.text)`${event.names} ->> ${param(t.text, locale)}`,
      kindOrNone: event => coalesce(sql(t.text.nullable())`${event.details} ->> 'kind'`, "none"),
      city: event => from(delivery).find(event.deliveryId).get("city"),
      suffix: event => sql(t.text)`coalesce(${event.details} ->> 'kind', '') || ${locale}`,
    },
  },
)

const schema = defineSchema({ delivery, event }).$relations({
  delivery: {
    events: many(event, { from: "id", to: "deliveryId" }),
  },
  event: {
    delivery: one(delivery, { from: "deliveryId", to: "id", required: true }),
  },
})
const events = schema.event

const kindSql = `"event"."details" ->> 'kind'`
const labelSql = (index: number) => `"event"."names" ->> ($${index}::text)`
const citySql = `(SELECT "delivery"."city" AS "city" FROM "delivery" AS "delivery" WHERE "delivery"."id" = "event"."deliveryId")`

function toText(query: { toSQL(): { readonly text: string } }): string {
  return query.toSQL().text
}

describe("selected computed columns", () => {
  it("are selected by their keys, as expressions of the columns or as queries of one value", () => {
    expect(events.select("id", "kind", "city").toSQL()).toEqual({
      text: `SELECT "event"."id" AS "id", ${kindSql} AS "kind", ${citySql} AS "city" FROM "event" AS "event"`,
      parameters: [],
    })
    expect(toText(events.get("kind"))).toBe(
      `SELECT ${kindSql} AS "kind" FROM "event" AS "event" LIMIT 1`,
    )
    expect(toText(events.pluck("kind"))).toContain(kindSql)
  })

  it('are left out by "*", and selected by keys beside it or by a spread of the references', () => {
    const columnsSql = `SELECT "event"."id" AS "id", "event"."deliveryId" AS "deliveryId", "event"."details" AS "details", "event"."names" AS "names"`

    expect(toText(events.select("*"))).toBe(`${columnsSql} FROM "event" AS "event"`)
    expect(toText(events.select("*", "kind"))).toBe(
      `${columnsSql}, ${kindSql} AS "kind" FROM "event" AS "event"`,
    )
    expect(events.select("kind", "*").node.projections.map(field => field.key)).toEqual([
      "kind",
      "id",
      "deliveryId",
      "details",
      "names",
    ])
    expect(
      toText(
        events.select("*", "kind", event => ({
          city: event.city,
        })),
      ),
    ).toBe(`${columnsSql}, ${kindSql} AS "kind", ${citySql} AS "city" FROM "event" AS "event"`)
    expect(
      from(event)
        .select(event => ({ ...event }))
        .node.projections.map(field => field.key),
    ).toEqual([
      "id",
      "deliveryId",
      "details",
      "names",
      "kind",
      "label",
      "kindOrNone",
      "city",
      "suffix",
    ])
  })

  it("cast a parameter that the function returns to its type before another cast", () => {
    const table = declareTable(
      "table",
      {
        id: t.integer,
      },
      {
        computed: {
          two: table => param(table.id, 2),
        },
      },
    )

    expect(
      toText(
        from(table).select(table => ({
          direct: cast(param(table.id, 2), t.boolean),
          computed: cast(table.two, t.boolean),
        })),
      ),
    ).toBe(
      `SELECT $1::integer::boolean AS "direct", $2::integer::boolean AS "computed" FROM "table" AS "table"`,
    )
  })

  it("are read through relations, joins, reusable expressions, and helpers", () => {
    const isCreated = defineExpression(event, event => event.kind.eq("created"))
    const withKind = defineHelper(event, query => query.select("kind"))

    expect(
      toText(schema.delivery.select(delivery => ({ kinds: delivery.events.pluck("kind") }))),
    ).toContain(kindSql)
    expect(
      toText(
        from(delivery)
          .join({ event: from(event) }, delivery =>
            delivery.$joined.event.deliveryId.eq(delivery.id),
          )
          .select(delivery => ({
            kind: delivery.$joined.event.kind,
          })),
      ),
    ).toStartWith(`SELECT ${kindSql} AS "kind" FROM "delivery"`)
    expect(toText(events.use(withKind).where(isCreated))).toBe(
      `SELECT ${kindSql} AS "kind" FROM "event" AS "event" WHERE (${kindSql}) = $1`,
    )
  })

  it("are columns of the rows of a query that selects them", () => {
    expect(toText(from(events.select("id", "kind")).where({ kind: "created" }).select("id"))).toBe(
      `SELECT "event"."id" AS "id" FROM (SELECT "event_2"."id" AS "id", "event_2"."details" ->> 'kind' AS "kind" FROM "event" AS "event_2") AS "event" WHERE "event"."kind" = $1`,
    )
  })
})

describe("columns of the rows of a query that selects computed columns", () => {
  it("are known to be a count, and to be never NULL, as those of its expression are", () => {
    const rows = from(schema.delivery.select("id", "eventCount")).orderBy("eventCount", "id")

    expect(
      toText(rows.after(toSortKeyValues(rows, { eventCount: "1", id: "2" })).select("id")),
    ).toContain(`WHERE ("delivery"."eventCount", "delivery"."id") > (($1::bigint), ($2::integer))`)
  })
})

describe("conditions on computed columns", () => {
  it("match a value by the key and compare the reference", () => {
    const byKey = events.where({ kind: "created" }).select("id")

    expect(byKey.toSQL()).toEqual({
      text: `SELECT "event"."id" AS "id" FROM "event" AS "event" WHERE (${kindSql}) = $1`,
      parameters: ["created"],
    })
    expect(
      events
        .where(event => event.kind.eq("created"))
        .select("id")
        .toSQL(),
    ).toEqual(byKey.toSQL())
    expect(
      events
        .where(event => matches(event, { kind: "created" }))
        .select("id")
        .toSQL(),
    ).toEqual(byKey.toSQL())
    expect(toText(events.where({ kind: null }).select("id"))).toEndWith(
      `WHERE (${kindSql}) IS NOT DISTINCT FROM NULL`,
    )
  })

  it("read a property of JSON itself, so that PostgreSQL uses its index", () => {
    const table = declareTable(
      "table",
      {
        details: t.jsonb.of<{ tags?: string[] }>(),
      },
      {
        computed: {
          tags: table => table.details.get("tags"),
        },
      },
    )

    expect(
      toText(
        from(table)
          .where(table => table.tags.contains(["new"]))
          .select("tags"),
      ),
    ).toEndWith(`WHERE "table"."details" -> 'tags' @> $1`)
  })

  it("simplify the constants that their functions return, as constants written in the query", () => {
    const table = declareTable(
      "table",
      {
        id: t.integer,
      },
      {
        computed: {
          all: () => TRUE,
          none: table => table.id.in([]),
        },
      },
    )
    const rows = from(table).select("id")
    const isFirst = `"table"."id" = $1`

    expect(toText(rows.where(table => and(table.all, table.id.eq(1))))).toEndWith(
      `WHERE ${isFirst}`,
    )
    expect(toText(rows.where(table => or(table.none, table.id.eq(1))))).toEndWith(
      `WHERE ${isFirst}`,
    )
    expect(canSkipStatement(rows.where(table => table.none).node)).toBe(true)
    expect(canSkipStatement(rows.where(table => not(table.all)).node)).toBe(true)
    for (const condition of [
      () => from(table).where(table => table.all),
      () => from(table).where(table => not(table.none)),
      () => from(table).where(table => or(table.id.eq(1), table.all)),
    ]) {
      expect(() => condition().delete()).toThrow("delete requires a filter that restricts the rows")
      expect(() => condition().update({ id: 2 })).toThrow(
        "update requires a filter that restricts the rows",
      )
    }
  })

  it("match the records of a relation", () => {
    expect(toText(schema.delivery.where({ events: { kind: "created" } }).select("id"))).toEndWith(
      `WHERE EXISTS (SELECT FROM "event" AS "event" WHERE "event"."deliveryId" = "delivery"."id" AND (${kindSql}) = $1)`,
    )
  })

  it("are left out by whereDefined for undefined without a call of the function", () => {
    let calls = 0
    const counted = declareTable(
      "counted",
      {
        id: t.integer,
      },
      {
        computed: {
          double: counted => {
            calls++
            return sql(t.integer)`${counted.id} * 2`
          },
        },
      },
    )

    from(counted).whereDefined({ double: undefined })
    expect(calls).toBe(0)
    from(counted).whereDefined({ double: 4 })
    expect(calls).toBe(1)
    expect(() => from(counted).whereDefined({ triple: undefined } as never)).toThrow(
      'Unknown column "triple" of table "counted"',
    )
  })
})

describe("keys of computed columns", () => {
  it("sort by the position of the selected column, or else by its expression", () => {
    expect(events.select("id", "label").orderBy("label", { id: "desc" }).toSQL()).toEqual({
      text: `SELECT "event"."id" AS "id", ${labelSql(1)} AS "label" FROM "event" AS "event" ORDER BY 2, 1 DESC`,
      parameters: ["en"],
    })
    expect(toText(events.select("id").orderBy({ city: "desc" }))).toEndWith(
      `ORDER BY ${citySql} DESC`,
    )
  })

  it("prefer the computed column to a selected field of the same key", () => {
    const query = events
      .select(event => ({
        kind: event.id,
      }))
      .orderBy("kind")

    expect(toText(query)).toEndWith(`ORDER BY ${kindSql}`)
  })

  it("group and choose distinct rows by the position of the selected column, also with a parameter", () => {
    const labelled = events.select("label")

    expect(
      labelled
        .select(() => ({ eventCount: count() }))
        .groupBy("label")
        .orderBy("label")
        .toSQL(),
    ).toEqual({
      text: `SELECT ${labelSql(1)} AS "label", count(*) AS "eventCount" FROM "event" AS "event" GROUP BY 1 ORDER BY 1`,
      parameters: ["en"],
    })
    expect(toText(labelled.distinct().orderBy("label"))).toBe(
      `SELECT DISTINCT ${labelSql(1)} AS "label" FROM "event" AS "event" ORDER BY 1`,
    )
    expect(toText(events.select("id", "label").distinctOn("label").orderBy("label", "id"))).toBe(
      `SELECT DISTINCT ON (2) "event"."id" AS "id", ${labelSql(1)} AS "label" FROM "event" AS "event" ORDER BY 2, 1`,
    )
  })

  it("name the first of two fields of one computed column", () => {
    expect(
      toText(events.select(event => ({ kind1: event.kind, kind2: event.kind })).groupBy("kind")),
    ).toEndWith("GROUP BY 1")
  })

  it("stay keys below an aggregate and exists", () => {
    const groups = events.select("label").groupBy("label")
    const groupsSql = `SELECT ${labelSql(1)} AS "$group1" FROM "event" AS "event" GROUP BY 1`

    expect(toText(groups.count())).toBe(
      `SELECT count(*) AS "count" FROM (${groupsSql}) AS "subquery"`,
    )
    expect(toText(groups.exists())).toBe(`SELECT EXISTS (${groupsSql}) AS "exists"`)
    expect(toText(events.groupBy("label").max("label"))).toBe(
      `SELECT max("subquery"."value") AS "max" FROM (SELECT ${labelSql(1)} AS "value" FROM "event" AS "event" GROUP BY 1) AS "subquery"`,
    )
    expect(toText(events.select("label").distinct().max("label"))).toBe(
      `SELECT max("subquery"."label") AS "max" FROM (SELECT DISTINCT ${labelSql(1)} AS "label" FROM "event" AS "event") AS "subquery"`,
    )
  })

  it("reject distinctOn by a column that is not selected before another sort key", () => {
    const chosen = events.select("id").distinctOn("kind").orderBy("kind", "id")
    const message = "A query of distinctOn must sort by all its keys before any other value"

    expect(() => chosen.toSQL()).toThrow(message)
    expect(() =>
      schema.delivery
        .select(delivery => ({
          events: delivery.events.select("id").distinctOn("kind").orderBy("kind", "id"),
        }))
        .toSQL(),
    ).toThrow(message)
  })

  it("take the values of after from the selected field, except of a query", () => {
    expect(toText(events.select("id", "kind").orderBy("id").after({ id: 1 }))).toEndWith(
      `WHERE "event"."id" > $1 ORDER BY 1`,
    )
    expect(() => events.select("id").orderBy("kind").after({ id: 1 })).toThrow(
      "from a selected field",
    )
    expect(() => events.select("city").orderBy("city").after({ city: "Oslo" })).toThrow(
      "after cannot compare an aggregate or a query",
    )
  })
})

describe("mutations", () => {
  it("return computed columns of the changed rows", () => {
    const inserted = { id: 1, deliveryId: 1, details: {}, names: {} }

    expect(toText(events.insert(inserted).select("id", "kind"))).toEndWith(
      `RETURNING "event"."id" AS "id", ${kindSql} AS "kind"`,
    )
    expect(toText(events.find(1).delete().select("*", "kind"))).toEndWith(
      `"event"."names" AS "names", ${kindSql} AS "kind"`,
    )
    expect(toText(events.find(1).update({ details: {} }).get("city"))).toEndWith(
      `RETURNING ${citySql} AS "city"`,
    )
    expect(toText(events.where({ kind: "created" }).delete().pluck("kind"))).toBe(
      `DELETE FROM "event" AS "event" WHERE (${kindSql}) = $1 RETURNING ${kindSql} AS "kind"`,
    )
  })

  it("reject values of computed columns", () => {
    expect(() =>
      events
        .find(1)
        .update({ kind: "created" } as never)
        .toSQL(),
    ).toThrow('Unknown column "kind" of table "event"')
  })
})

describe("functions of computed columns", () => {
  it("are called for each read, so that a later query has the ambient value of its time", () => {
    const labels = () => events.select("label").toSQL().parameters

    expect(labels()).toEqual(["en"])
    locale = "no"
    try {
      expect(labels()).toEqual(["no"])
    } finally {
      locale = "en"
    }
  })

  it("receive only the columns that the database has", () => {
    let keys: string[] = []
    const table = declareTable(
      "table",
      {
        id: t.integer,
      },
      {
        computed: {
          double: columns => {
            keys = Object.keys(columns)
            return sql(t.integer)`${columns.id} * 2`
          },
        },
      },
    )
    from(table).select("double")

    expect(keys).toEqual(["id"])
  })

  it("must return an expression with a type or a query of one value", () => {
    const read = (value: unknown) => {
      const table = declareTable(
        "table",
        {
          id: t.integer,
        },
        {
          computed: {
            bad: (() => value) as never,
          },
        },
      )
      return () => (from(table) as unknown as AnySelectQuery).orderBy("bad" as never)
    }
    const message =
      'The function of computed column "bad" of table "table" must return an expression with a type'

    expect(read(5)).toThrow(message)
    expect(read(sql`now()`)).toThrow(message)
    expect(read(undefined)).toThrow(message)
  })
})

describePostgres(
  "computed columns in PostgreSQL",
  ({ database, testTransaction, useTestFixture }) => {
    useTestFixture(() =>
      database.script(`
      CREATE TABLE delivery (id integer PRIMARY KEY, city text NOT NULL);
      CREATE TABLE event (
        id integer PRIMARY KEY,
        "deliveryId" integer NOT NULL,
        details jsonb NOT NULL,
        names jsonb NOT NULL
      );
      INSERT INTO delivery (id, city) VALUES (1, 'Oslo'), (2, 'Bergen'), (3, 'Tromsø');
      INSERT INTO event (id, "deliveryId", details, names) VALUES
        (1, 1, '{"kind": "created"}', '{"en": "Created", "no": "Opprettet"}'),
        (2, 1, '{"kind": "sent"}', '{"en": "Sent", "no": "Avsendt"}'),
        (3, 2, '{"kind": "created"}', '{"en": "Created", "no": "Opprettet"}'),
        (4, 2, '{}', '{"en": "Lost", "no": "Mistet"}');
    `),
    )

    const db = bindSchema(schema, database)

    it("selects, filters, and sorts by them", async () => {
      await testTransaction(async () => {
        expect(
          await db.event
            .where({ kind: "created" })
            .orderBy("city", "id")
            .select("id", "kind", "city"),
        ).toEqual([
          { id: 3, kind: "created", city: "Bergen" },
          { id: 1, kind: "created", city: "Oslo" },
        ])
        expect(
          await db.delivery.orderBy("id").select("id", "eventCount", delivery => ({
            kinds: delivery.events.orderBy("kind").pluck("kind"),
          })),
        ).toEqual([
          { id: 1, eventCount: 2, kinds: ["created", "sent"] },
          { id: 2, eventCount: 2, kinds: ["created", null] },
          { id: 3, eventCount: 0, kinds: [] },
        ])
      })
    })

    it("groups by a selected key with a parameter, and reads it in having by its field or a constant in its text", async () => {
      const byLabel = db.event
        .select("label", () => ({
          eventCount: count(),
        }))
        .groupBy("label")
        .orderBy("label")

      await testTransaction(async () => {
        expect(await byLabel).toEqual([
          { label: "Created", eventCount: 2 },
          { label: "Lost", eventCount: 1 },
          { label: "Sent", eventCount: 1 },
        ])
        expect(await byLabel.having((_, selected) => selected.label.gt("Created"))).toHaveLength(2)
        expect(await db.event.groupBy("kind").having({ kind: "sent" }).pluck("kind")).toEqual([
          "sent",
        ])
      })
    })

    it("rejects a second copy of a key of a group with a parameter of its own", async () => {
      const byLabel = db.event.select("label").groupBy("label")
      const bySuffix = db.event.select("suffix").groupBy("suffix")

      for (const read of [
        // The key of the object and the second field are other calls of the function.
        () => byLabel.having({ label: "Sent" }),
        () => byLabel.select(event => ({ label2: event.label })),
        // Without a projection of the key, each clause calls the function.
        () =>
          db.event
            .groupBy("label")
            .orderBy("label")
            .select(() => ({ n: count() })),
        // A value interpolated into the fragment has a parameter at each place, also in the field itself.
        () => bySuffix.having((_, selected) => selected.suffix.ne("")),
      ]) {
        await expect(testTransaction(async () => await read())).rejects.toThrow(
          /must appear in the GROUP BY clause/,
        )
      }
      await testTransaction(async () => {
        expect(await bySuffix).toHaveLength(3)
        expect(
          await db.event
            .select(event => ({ kind1: event.kind, kind2: event.kind }))
            .groupBy("kind")
            .orderBy("kind"),
        ).toEqual([
          { kind1: "created", kind2: "created" },
          { kind1: "sent", kind2: "sent" },
          { kind1: null, kind2: null },
        ])
      })
    })

    it("continues after a value of a selected column, in a query built in stages in one context", async () => {
      await testTransaction(async () => {
        locale = "no"
        try {
          const sorted = db.event.select("id", "label").orderBy("label", "id")
          const rows = await sorted
          expect(rows.map(row => row.id)).toEqual([2, 4, 1, 3])
          expect(await sorted.after(rows[1]!)).toEqual(rows.slice(2))
        } finally {
          locale = "en"
        }
      })
    })

    it("computes them of the NULL columns of a row without a match", async () => {
      await testTransaction(async () => {
        expect(
          await db.delivery
            .where({ id: 3 })
            .leftJoin({ event: db.event }, delivery =>
              delivery.$joined.event.deliveryId.eq(delivery.id),
            )
            .select(({ $joined: { event } }) => ({
              kind: event.kind,
              kindOrNone: event.kindOrNone,
            })),
        ).toEqual([{ kind: null, kindOrNone: "none" }])
        expect(
          await db.event
            .where({ id: 1 })
            .leftJoin({ delivery: db.delivery }, () => FALSE)
            .select(({ $joined: { delivery } }) => ({
              city: delivery.city,
              eventCount: delivery.eventCount,
            })),
        ).toEqual([{ city: null, eventCount: 0 }])
      })
    })

    it("returns them from a mutation, of the changed row", async () => {
      await testTransaction(async () => {
        expect(
          await db.event
            .insert({ id: 5, deliveryId: 3, details: { kind: "lost" }, names: {} })
            .select("kind", "city"),
        ).toEqual({ kind: "lost", city: "Tromsø" })
        expect(
          await db.event
            .find(5)
            .update({ details: { kind: "found" } })
            .get("kind"),
        ).toBe("found")
      })
    })
  },
)
