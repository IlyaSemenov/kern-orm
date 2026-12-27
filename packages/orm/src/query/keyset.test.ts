import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { PlanNode } from "kern-db/testing"
import { explainStatement } from "kern-db/testing"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { max } from "../expression/aggregates"
import { not } from "../expression/predicates"
import { param, sql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import { reverseOrderBy } from "./derived/reverse-order-by"
import { toSortKeyValues, withSortKeyText } from "./derived/sort-key-text"
import { matches } from "./matches"
import type { OrderDirection } from "./order"
import { desc } from "./order"
import type { AnySelectQuery, SelectQuery } from "./select"
import { from } from "./select"

const item = declareTable("item", {
  id: t.integer.primaryKey(),
  rank: t.integer,
  score: t.integer.nullable(),
  level: t.integer.nullable(),
})
const items = from(item)
const joined = items.join({ parent: from(item) }, row => row.$joined.parent.id.eq(row.level))

/** Compiles `query` and returns the condition of its `WHERE` with the parameters of its statement. */
function compileFilter(query: AnySelectQuery): { filter: string; parameters: readonly unknown[] } {
  const { text, parameters } = query.toSQL()
  const start = text.indexOf(" WHERE ") + " WHERE ".length
  return { filter: text.slice(start, text.indexOf(" ORDER BY ")), parameters }
}

describe("createKeysetFilter", () => {
  it("compares one sort key with its value in the direction of the order, and the other way for before", () => {
    expect(compileFilter(items.orderBy("id").after({ id: 5 }))).toEqual({
      filter: '"item"."id" > $1',
      parameters: ["5"],
    })
    expect(compileFilter(items.orderBy({ id: "desc" }).after({ id: 5 })).filter).toBe(
      '"item"."id" < $1',
    )
    expect(compileFilter(items.orderBy("id").before({ id: 5 })).filter).toBe('"item"."id" < $1')
    expect(compileFilter(items.orderBy({ id: "desc" }).before({ id: 5 })).filter).toBe(
      '"item"."id" > $1',
    )
  })

  it("compares the sort keys of one direction as rows", () => {
    expect(compileFilter(items.orderBy("rank", "id").after({ rank: 2, id: 5 }))).toEqual({
      filter: '("item"."rank", "item"."id") > ($1, $2)',
      parameters: ["2", "5"],
    })
    expect(
      compileFilter(items.orderBy({ rank: "desc", id: "desc" }).after({ rank: 2, id: 5 })).filter,
    ).toBe('("item"."rank", "item"."id") < ($1, $2)')
    expect(compileFilter(items.orderBy("rank", "id").before({ rank: 2, id: 5 })).filter).toBe(
      '("item"."rank", "item"."id") < ($1, $2)',
    )
  })

  it("bounds the first sort keys of one direction, which an index takes, before the sort keys of another one", () => {
    expect(
      compileFilter(items.orderBy({ rank: "asc", id: "desc" }).after({ rank: 2, id: 5 })),
    ).toEqual({
      filter: '"item"."rank" >= $1 AND ("item"."rank" > $2 OR "item"."id" < $3)',
      parameters: ["2", "2", "5"],
    })
    const wide = declareTable("wide", {
      a: t.integer,
      b: t.integer,
      c: t.integer,
      d: t.integer,
      e: t.integer,
    })
    expect(
      compileFilter(
        from(wide)
          .orderBy({ a: "desc", b: "desc", c: "asc", d: "asc", e: "desc" })
          .after({ a: 1, b: 2, c: 3, d: 4, e: 5 }),
      ),
    ).toEqual({
      filter:
        '("wide"."a", "wide"."b") <= ($1, $2) AND (("wide"."a", "wide"."b") < ($3, $4) OR ("wide"."c", "wide"."d") > ($5, $6) OR (("wide"."c", "wide"."d") = ($7, $8) AND "wide"."e" < $9))',
      parameters: ["1", "2", "1", "2", "3", "4", "3", "4", "5"],
    })
  })

  describe("of a nullable column", () => {
    it("keeps the rows of NULL that come after a value, and compares as rows where they come before it", () => {
      // `NULL` comes last in ascending order.
      expect(compileFilter(items.orderBy("score", "id").after({ score: 3, id: 5 }))).toEqual({
        filter:
          '"item"."score" > $1 OR "item"."score" IS NOT DISTINCT FROM NULL OR ("item"."score" = $2 AND "item"."id" > $3)',
        parameters: ["3", "3", "5"],
      })
      expect(
        compileFilter(items.orderBy({ score: "desc nulls last" }).after({ score: 3 })).filter,
      ).toBe('"item"."score" < $1 OR "item"."score" IS NOT DISTINCT FROM NULL')
      // `NULL` comes first in descending order, and a comparison leaves it out.
      expect(
        compileFilter(items.orderBy({ score: "desc", id: "desc" }).after({ score: 3, id: 5 }))
          .filter,
      ).toBe('("item"."score", "item"."id") < ($1, $2)')
      expect(
        compileFilter(items.orderBy({ score: "asc nulls first" }).after({ score: 3 })).filter,
      ).toBe('"item"."score" > $1')
    })

    it("takes the rows before a value as those after it in the opposite order", () => {
      expect(compileFilter(items.orderBy("score", "id").before({ score: 3, id: 5 })).filter).toBe(
        '("item"."score", "item"."id") < ($1, $2)',
      )
      expect(compileFilter(items.orderBy({ score: "desc" }).before({ score: 3 })).filter).toBe(
        '"item"."score" > $1 OR "item"."score" IS NOT DISTINCT FROM NULL',
      )
    })

    it("takes null as the value of the rows of NULL, without comparing it", () => {
      expect(compileFilter(items.orderBy("score", "id").after({ score: null, id: 5 }))).toEqual({
        filter: '"item"."score" IS NOT DISTINCT FROM NULL AND "item"."id" > $1',
        parameters: ["5"],
      })
      expect(
        compileFilter(items.orderBy({ score: "desc", id: "desc" }).after({ score: null, id: 5 }))
          .filter,
      ).toBe(
        '"item"."score" IS DISTINCT FROM NULL OR ("item"."score" IS NOT DISTINCT FROM NULL AND "item"."id" < $1)',
      )
      expect(compileFilter(items.orderBy("id", "score").after({ id: 5, score: null })).filter).toBe(
        '"item"."id" > $1',
      )
      expect(compileFilter(items.orderBy("score").before({ score: null })).filter).toBe(
        '"item"."score" IS DISTINCT FROM NULL',
      )
      // No row comes after `NULL` where it comes last.
      expect(compileFilter(items.orderBy("score").after({ score: null })).filter).toBe("FALSE")
    })

    it("binds a value of a composite type once, since each comparison casts it", () => {
      const sized = declareTable("item", {
        id: t.integer.primaryKey(),
        size: defineType({ sqlType: "size", composite: true }).nullable(),
      })

      expect(
        compileFilter(from(sized).orderBy("size", "id").after({ size: "(1,2)", id: 5 })),
      ).toEqual({
        filter:
          '"item"."size" > $1::size OR "item"."size" IS NOT DISTINCT FROM NULL OR ("item"."size" = $1::size AND "item"."id" > $2)',
        parameters: ["(1,2)", "5"],
      })
    })

    it("compares an expression that may be NULL as PostgreSQL sorts NULL", () => {
      const others = from(item)
      const query = others.select(other => ({
        next: items.orderBy("score", "id").after(other).take().optional().get("id"),
        prev: items
          .orderBy({ score: "desc nulls last", id: "desc" })
          .after({ score: sql`nullif(${other.score}, 0)`, id: other.id })
          .take()
          .optional()
          .get("id"),
      }))

      const { text } = query.toSQL()
      expect(text).toContain(
        'WHERE "item_2"."score" > "item"."score" OR ("item_2"."score" IS NOT DISTINCT FROM NULL AND "item"."score" IS DISTINCT FROM NULL) OR (("item_2"."score" IS NOT DISTINCT FROM ("item"."score")) AND "item_2"."id" > "item"."id") ORDER BY',
      )
      expect(text).toContain(
        'WHERE "item_3"."score" < (nullif("item"."score", 0)) OR ("item_3"."score" IS NOT DISTINCT FROM NULL AND (nullif("item"."score", 0)) IS DISTINCT FROM NULL) OR (("item_3"."score" IS NOT DISTINCT FROM (nullif("item"."score", 0))) AND "item_3"."id" < "item"."id") ORDER BY',
      )
      const { filter } = compileFilter(
        items.orderBy({ score: "desc" }).after({ score: others.find(7).get("score") }),
      )
      expect(filter).toStartWith('"item"."score" < (SELECT "item_2"."score" AS "score" FROM')
      expect(filter).toEndWith(
        'IS NOT DISTINCT FROM NULL AND "item"."score" IS DISTINCT FROM NULL)',
      )
    })

    it("compares an expression that is never NULL as a value: a column that is not nullable and a parameter, also of param of a nullable type", () => {
      const others = from(item)
      const query = others.select(other => ({
        next: items
          .orderBy("score", "id")
          .after({ score: other.rank, id: other.id })
          .take()
          .optional()
          .get("id"),
        prev: items
          .orderBy({ score: "desc", id: "desc" })
          .after({ score: other.rank, id: other.id })
          .take()
          .optional()
          .get("id"),
      }))

      const { text } = query.toSQL()
      expect(text).toContain(
        'WHERE "item_2"."score" > "item"."rank" OR "item_2"."score" IS NOT DISTINCT FROM NULL OR ("item_2"."score" = "item"."rank" AND "item_2"."id" > "item"."id") ORDER BY',
      )
      expect(text).toContain(
        'WHERE ("item_3"."score", "item_3"."id") < ("item"."rank", "item"."id") ORDER BY',
      )
      expect(
        compileFilter(items.orderBy({ score: "desc" }).after({ score: param(t.integer, 3) })),
      ).toEqual({ filter: '"item"."score" < $1::integer', parameters: ["3"] })
      expect(
        compileFilter(
          items.orderBy("score", "id").after({ score: param(t.integer.nullable(), null), id: 5 }),
        ).filter,
      ).toBe('"item"."score" IS NOT DISTINCT FROM NULL AND "item"."id" > $1')
      expect(
        compileFilter(
          items.orderBy("score", "id").after({ score: param(t.integer.nullable(), 2), id: 5 }),
        ).filter,
      ).toBe(
        '"item"."score" > $1::integer OR "item"."score" IS NOT DISTINCT FROM NULL OR ("item"."score" = $1::integer AND "item"."id" > $2)',
      )
    })

    it("compares a column of a source of leftJoin, which is NULL without a match whatever its type, as an expression that may be NULL", () => {
      const others = from(item)
      const query = others
        .leftJoin({ match: from(item) }, other => other.$joined.match.id.eq(other.score))
        .select(other => ({
          next: items
            .orderBy("score", "id")
            .after({ score: other.$joined.match.rank, id: 0 })
            .pluck("id"),
        }))
      const innerQuery = others
        .join({ match: from(item) }, other => other.$joined.match.id.eq(other.score))
        .select(other => ({
          next: items
            .orderBy("score", "id")
            .after({ score: other.$joined.match.rank, id: 0 })
            .pluck("id"),
        }))

      expect(query.toSQL().text).toContain(
        '"item_3"."score" > "item_2"."rank" OR ("item_3"."score" IS NOT DISTINCT FROM NULL AND "item_2"."rank" IS DISTINCT FROM NULL)',
      )
      expect(innerQuery.toSQL().text).toContain(
        '"item_3"."score" > "item_2"."rank" OR "item_3"."score" IS NOT DISTINCT FROM NULL OR',
      )
    })
  })

  describe("after the rank of NULL of a column", () => {
    const ranked = items.orderBy(columns => [columns.score.isNull(), columns.score, columns.id])
    const rankedFirst = items.orderBy(columns => [
      columns.score.isNotNull(),
      columns.score,
      columns.id,
    ])

    it("compares the rank with the rank of a value, and the rows of that rank as rows where no rank comes after it", () => {
      expect(compileFilter(ranked.after({ score: 3, id: 5 }))).toEqual({
        filter: '(("item"."score" IS NULL), "item"."score", "item"."id") > (FALSE, $1, $2)',
        parameters: ["3", "5"],
      })
      expect(compileFilter(rankedFirst.after({ score: 3, id: 5 })).filter).toBe(
        '"item"."score" IS NOT NULL AND ("item"."score", "item"."id") > ($1, $2)',
      )
      expect(compileFilter(ranked.before({ score: 3, id: 5 })).filter).toBe(
        'NOT "item"."score" IS NULL AND ("item"."score", "item"."id") < ($1, $2)',
      )
      // The rank of a column that is not nullable is the same for every row, so the column compares alone.
      expect(
        compileFilter(
          items
            .orderBy(columns => [columns.rank.isNull(), columns.rank, columns.id])
            .after({ rank: 2, id: 5 }),
        ).filter,
      ).toBe('("item"."rank", "item"."id") > ($1, $2)')
    })

    it("compares the rank in the rows of the sort keys before it of one direction, which an index of all of them bounds", () => {
      const sorted = items.orderBy(columns => [
        columns.rank,
        not(columns.score.isNull()),
        columns.score,
        columns.id,
      ])

      expect(compileFilter(sorted.after({ rank: 1, score: 3, id: 2 })).filter).toBe(
        '("item"."rank", (NOT "item"."score" IS NULL), "item"."score", "item"."id") > ($1, TRUE, $2, $3)',
      )
      expect(compileFilter(sorted.after({ rank: 1, score: null, id: 2 })).filter).toBe(
        '("item"."rank", (NOT "item"."score" IS NULL), "item"."id") > ($1, FALSE, $2)',
      )
      // No rank comes after that of NULL here; without the sort key before the rank, the filter would select only the rows of the rank.
      expect(
        compileFilter(
          items
            .orderBy(columns => [columns.rank, columns.score.isNull(), columns.score, columns.id])
            .after({ rank: 1, score: null, id: 2 }),
        ).filter,
      ).toBe('("item"."rank", ("item"."score" IS NULL), "item"."id") > ($1, TRUE, $2)')
    })

    it("takes null as the rank of the rows of NULL, which tie in the column", () => {
      expect(compileFilter(ranked.after({ score: null, id: 5 }))).toEqual({
        filter: '"item"."score" IS NULL AND "item"."id" > $1',
        parameters: ["5"],
      })
      expect(compileFilter(rankedFirst.after({ score: null, id: 5 })).filter).toBe(
        '(("item"."score" IS NOT NULL), "item"."id") > (FALSE, $1)',
      )
    })

    it("takes matches of null and its negation as the rank", () => {
      const sorted = items.orderBy(row => [matches(row, { score: null }), row.score, row.id])
      const sortedByNot = items.orderBy(row => [
        not(matches(row, { score: null })),
        row.score,
        row.id,
      ])

      expect(compileFilter(sorted.after({ score: 3, id: 5 })).filter).toBe(
        '(("item"."score" IS NOT DISTINCT FROM NULL), "item"."score", "item"."id") > (FALSE, $1, $2)',
      )
      expect(compileFilter(sorted.after({ score: null, id: 5 })).filter).toBe(
        '"item"."score" IS NOT DISTINCT FROM NULL AND "item"."id" > $1',
      )
      expect(compileFilter(sortedByNot.after({ score: null, id: 5 })).filter).toBe(
        '((NOT "item"."score" IS NOT DISTINCT FROM NULL), "item"."id") > (FALSE, $1)',
      )
    })

    it("compares the rank of an expression that may be NULL, and the column as PostgreSQL sorts NULL", () => {
      const others = from(item)
      const { text } = others
        .select(other => ({
          next: ranked.after(other).take().optional().get("id"),
          nextNullsFirst: rankedFirst.after(other).take().optional().get("id"),
        }))
        .toSQL()

      expect(text).toContain(
        'WHERE ("item_2"."score" IS NULL) >= ("item"."score" IS NULL) AND (("item_2"."score" IS NULL) > ("item"."score" IS NULL) OR "item_2"."score" > "item"."score" OR (("item_2"."score" IS NOT DISTINCT FROM ("item"."score")) AND "item_2"."id" > "item"."id")) ORDER BY',
      )
      expect(text).toContain('WHERE ("item_3"."score" IS NOT NULL) >= ("item"."score" IS NOT NULL)')
    })

    it("encodes the value of a column after its rank once, also where the rank is the same for every row", () => {
      let encoded = 0
      const encode = (value: string) => {
        encoded++
        return value
      }
      const page = declareTable("page", {
        slug: t.text.transformWithNull({ decode: value => value, encode }),
        parent: t.text.nullable().transformWithNull({ decode: value => value, encode }),
      })

      for (const query of [from(page), from(from(page).select("*"))]) {
        for (const key of ["slug", "parent"] as const) {
          encoded = 0
          query
            .orderBy(row => [row[key].isNull(), row[key]])
            .after({ [key]: "a" })
            .toSQL()
          expect(encoded).toBe(1)
        }
      }
    })
  })

  describe("of a selected field", () => {
    it("reads the value of a joined column and of an expression by the key of the field, encoded with its type", () => {
      const query = joined.select("id", row => ({
        parentRank: row.$joined.parent.rank,
      }))
      const nextQuery = query.select(row => ({
        next: row.rank.add(1),
      }))

      expect(
        compileFilter(query.orderBy("parentRank", "id").after({ parentRank: 2, id: 5 })),
      ).toEqual({
        filter: '("item_2"."rank", "item"."id") > ($1, $2)',
        parameters: ["2", "5"],
      })
      expect(
        compileFilter(nextQuery.orderBy({ next: "desc" }, "id").before({ next: 3, id: 5 })),
      ).toEqual({
        filter:
          '"item"."rank" + $2 > $3 OR "item"."rank" + $4 IS NOT DISTINCT FROM NULL OR ("item"."rank" + $5 = $6 AND "item"."id" < $7)',
        parameters: ["1", "1", "3", "1", "1", "3", "5"],
      })
    })

    it("reads a column of the table by its key, and without that value by the key of its field", () => {
      const query = items
        .select(row => ({
          position: row.rank,
          place: row.rank,
        }))
        .orderBy("rank")

      for (const values of [{ rank: 2, position: 3 }, { position: 2, place: 3 }, { place: 2 }]) {
        expect(compileFilter(query.after(values))).toEqual({
          filter: '"item"."rank" > $1',
          parameters: ["2"],
        })
      }
    })

    it("takes NULL where the value may be NULL, such as of a column of leftJoin, and rejects it for another column", () => {
      const query = items
        .leftJoin({ parent: from(item) }, row => row.$joined.parent.id.eq(row.level))
        .select(row => ({
          parentRank: row.$joined.parent.rank,
        }))
        .orderBy("parentRank", "id")
      const innerQuery = joined
        .select(row => ({
          parentRank: row.$joined.parent.rank,
        }))
        .orderBy("parentRank", "id")

      expect(compileFilter(query.after({ parentRank: null, id: 5 })).filter).toBe(
        '"item_2"."rank" IS NOT DISTINCT FROM NULL AND "item"."id" > $1',
      )
      expect(getThrownError(() => innerQuery.after({ parentRank: null, id: 5 }))).toEqual(
        new TypeError('after got NULL for field "parentRank", which is not nullable'),
      )
    })

    it("reads the rank of NULL right before the field from the value of the field", () => {
      const query = joined.select(row => ({
        parentScore: row.$joined.parent.score,
      }))

      for (const sorted of [
        query.orderBy(row => row.$joined.parent.score.isNull(), "parentScore", "id"),
        query
          .select(row => ({
            isOrphan: row.$joined.parent.score.isNull(),
          }))
          .orderBy("isOrphan", "parentScore", "id"),
      ]) {
        expect(compileFilter(sorted.after({ parentScore: 3, id: 5 }))).toEqual({
          filter: '(("item_2"."score" IS NULL), "item_2"."score", "item"."id") > (FALSE, $1, $2)',
          parameters: ["3", "5"],
        })
      }
    })

    it("reads the field that the sort key names of two fields of one expression or joined column", () => {
      const next = sql(t.integer)`${1} + 1`
      const query = items
        .select(() => ({
          next1: next,
          next2: next,
        }))
        .orderBy("next2")

      expect(query.after({ next1: 3, next2: 4 }).toSQL().parameters).toContain("4")
      expect(getThrownError(() => query.after({ next1: 3 }))).toEqual(
        new TypeError('after got no value of field "next2", which the query sorts by'),
      )
      const parents = joined.select(row => ({
        rank1: row.$joined.parent.rank,
        rank2: row.$joined.parent.rank,
      }))
      for (const sorted of [
        parents.orderBy("rank2"),
        parents.orderBy((_row, selected) => selected.rank2),
      ]) {
        expect(sorted.after({ rank1: 3, rank2: 4 }).toSQL().parameters).toEqual(["4"])
      }
    })

    it("reads the expression that the query sorts by after another one replaces it under its key", () => {
      const next = sql(t.integer)`1 + 1`
      const query = items
        .select(() => ({
          next,
        }))
        .orderBy("next")
        .select(row => ({
          next: row.rank,
        }))
      const renamed = query.select(() => ({
        other: next,
      }))

      for (const method of ["after", "before"] as const) {
        expect(getThrownError(() => query[method]({ next: 3 }))).toEqual(
          new Error(
            `${method} reads the value of a sort key other than a column of table "item" from a selected field; select the value of sort key 1 of the query, and sort by the field`,
          ),
        )
        expect(compileFilter(renamed[method]({ next: 3, other: 4 })).parameters).toContain("4")
      }
    })

    it("reads a column of $through of a query of a relation", () => {
      const link = declareTable("link", {
        fromId: t.integer,
        toId: t.integer,
        weight: t.integer,
      })
      const schema = defineSchema({ item, link }).$relations({
        item: {
          linked: many(item, {
            from: "id",
            through: { table: link, from: "fromId", to: "toId" },
            to: "id",
          }),
        },
      })
      const query = schema.item.select(row => ({
        linked: row.linked
          .select(linked => ({
            weight: linked.$through.weight,
          }))
          .orderBy("weight", "id")
          .after({ weight: 2, id: 5 }),
      }))

      expect(query.toSQL().text).toContain('("link"."weight", "item_2"."id") > ($1, $2)')
    })
  })

  it("compares a column that is not nullable with an expression as it is, also where the expression may be NULL", () => {
    const others = from(item)
    const query = others.select(other => ({
      next: items
        .orderBy("rank", "id")
        .after({ rank: other.score, id: other.id })
        .take()
        .optional()
        .get("id"),
    }))

    expect(query.toSQL().text).toContain(
      'WHERE ("item_2"."rank", "item_2"."id") > ("item"."score", "item"."id") ORDER BY',
    )
  })

  it("keeps a nested query of after of the row of a parent query out of the rows that an offset of the parent skips, unless a value may aggregate the rows of the parent", () => {
    const parent = from(item).orderBy("id").offset(20)
    for (const keys of [
      ["rank", "id"],
      ["score", "id"],
    ] as const) {
      const query = parent.select("id", row => ({
        next: items
          .orderBy(...keys)
          .after(row)
          .take()
          .optional()
          .get("id"),
      }))

      expect(query.toSQL().text).toEndWith(' OFFSET $1) AS "item" ORDER BY "item"."id"')
    }
    // PostgreSQL assigns an aggregate of a column of the parent row to the parent query, also in the rows that the sort keys are compared as, and a SQL fragment may hold one.
    const aggregate = parent.select("id", row => ({
      next: items
        .orderBy("rank", "id")
        .after({ rank: max(row.rank), id: row.id })
        .take()
        .optional()
        .get("id"),
    }))
    const fragment = parent.select("id", row => ({
      next: items
        .orderBy("rank", "id")
        .after({ rank: sql(t.integer)`${row.rank}`, id: row.id })
        .take()
        .optional()
        .get("id"),
    }))

    for (const query of [aggregate, fragment]) {
      expect(query.toSQL().text).toEndWith(' FROM "item" AS "item" ORDER BY 1 OFFSET $1')
    }
  })

  it("encodes a value with the type of its column, and takes a value that the type stores as NULL for NULL", () => {
    const product = declareTable("product", {
      id: t.integer.primaryKey(),
      price: t.integer.transform({
        decode: cents => ({ cents }),
        encode: (price: { cents: number }) => price.cents,
      }),
      note: t.text.nullable().transformWithNull({
        decodeNull: () => "",
        encode: (value: string) => (value === "" ? null : value),
      }),
      slug: t.text.transformWithNull({
        decode: value => (value === "" ? null : value),
        encodeNull: () => "",
      }),
    })
    const products = from(product)

    expect(
      compileFilter(products.orderBy("price", "id").after({ price: { cents: 250 }, id: 5 })),
    ).toEqual({
      filter: '("product"."price", "product"."id") > ($1, $2)',
      parameters: ["250", "5"],
    })
    expect(compileFilter(products.orderBy("note", "id").after({ note: "", id: 5 }))).toEqual({
      filter: '"product"."note" IS NOT DISTINCT FROM NULL AND "product"."id" > $1',
      parameters: ["5"],
    })
    expect(compileFilter(products.orderBy("note").before({ note: "draft" })).filter).toBe(
      '"product"."note" < $1',
    )
    // `null` of a column that stores it as another value is that value.
    expect(compileFilter(products.orderBy("slug", "id").after({ slug: null, id: 5 }))).toEqual({
      filter: '("product"."slug", "product"."id") > ($1, $2)',
      parameters: ["", "5"],
    })
  })

  it("reads the sort keys of columns that a callback of orderBy returns, also of a selected column", () => {
    expect(
      compileFilter(
        items.orderBy(columns => [desc(columns.rank), columns.id]).after({ rank: 2, id: 5 }),
      ).filter,
    ).toBe('"item"."rank" <= $1 AND ("item"."rank" < $2 OR "item"."id" > $3)')
    const { text } = items
      .select(columns => ({
        position: columns.rank,
      }))
      .orderBy((_columns, selected) => selected.position)
      .after({ rank: 2 })
      .toSQL()
    expect(text).toBe(
      'SELECT "item"."rank" AS "position" FROM "item" AS "item" WHERE "item"."rank" > $1 ORDER BY 1',
    )
  })

  it("reads the rank of NULL of a column through a selected field, also under not", () => {
    const selected = items.select(columns => ({
      unranked: columns.score.isNull(),
    }))

    for (const values of [
      { score: 1, id: 2 },
      { score: null, id: 2 },
    ]) {
      expect(compileFilter(selected.orderBy("unranked", "score", "id").after(values))).toEqual(
        compileFilter(
          items
            .orderBy(columns => [columns.score.isNull(), columns.score, columns.id])
            .after(values),
        ),
      )
      expect(
        compileFilter(
          selected
            .orderBy((columns, { unranked }) => [not(unranked), columns.score, columns.id])
            .before(values),
        ),
      ).toEqual(
        compileFilter(
          items
            .orderBy(columns => [not(columns.score.isNull()), columns.score, columns.id])
            .before(values),
        ),
      )
    }
  })

  it("ignores the other properties of the values, such as of a record", () => {
    const record = { id: 5, rank: 2, score: null, label: "Other", fields: [{ id: 1 }] }

    expect(compileFilter(items.orderBy("rank", "id").after(record))).toEqual({
      filter: '("item"."rank", "item"."id") > ($1, $2)',
      parameters: ["2", "5"],
    })
  })

  it("rejects a query without an order", () => {
    expect(getThrownError(() => items.after({ id: 5 }))).toEqual(
      new Error("after requires an order of the query; call orderBy before it"),
    )
    expect(getThrownError(() => items.where({ id: 5 }).before({ id: 5 }))).toEqual(
      new Error("before requires an order of the query; call orderBy before it"),
    )
  })

  it("rejects a sort key other than a column of the table that no field has selected", () => {
    const createError = (position: number) =>
      new Error(
        `after reads the value of a sort key other than a column of table "item" from a selected field; select the value of sort key ${position} of the query, and sort by the field`,
      )

    for (const [query, position] of [
      [items.orderBy(row => [row.rank, sql`abs(${row.score})`]), 2],
      [joined.orderBy(row => row.$joined.parent.rank), 1],
      // A rank of NULL without its column after it is an expression as any other, and a rank before a value reads the value.
      [items.orderBy(row => [row.score.isNull(), row.id]), 1],
      [joined.orderBy(row => [row.$joined.parent.score.isNull(), row.$joined.parent.score]), 2],
      // A query of values has no key for its value.
      [items.pluck(row => row.rank.add(1)).orderBy((_row, value) => value), 1],
    ] as const) {
      expect(getThrownError(() => query.after({ id: 2, rank: 2 }))).toEqual(createError(position))
    }
  })

  it("rejects a sort key whose only field has the key of a column of the table", () => {
    const query = joined
      .select(row => ({
        rank: row.$joined.parent.rank,
      }))
      .orderBy((_row, selected) => selected.rank)

    expect(getThrownError(() => query.before({ rank: 2 }))).toEqual(
      new Error(
        'before cannot read the value of sort key 1 of the query from the selected field "rank", since table "item" has a column of this key; select the value under another key',
      ),
    )
  })

  it("rejects a sort key of an aggregate or a query, also inside an expression", () => {
    const totals = items.groupBy("rank").select("rank", row => ({
      highest: max(row.score),
      next: max(row.score).add(1),
    }))
    const related = items.select(row => ({
      total: items.count(),
      isLast: row.id.in(items.pluck("id")),
    }))
    const createError = (position: number) =>
      new Error(
        `after cannot compare an aggregate or a query, which sort key ${position} of the query holds; select it as a field and pass the query to from, where the field is a column`,
      )

    for (const query of [
      totals.orderBy("rank", "highest"),
      totals.orderBy("rank", "next"),
      related.orderBy("rank", "total"),
      related.orderBy("rank", "isLast"),
      items.orderBy(row => [row.rank, items.count()]),
    ]) {
      expect(getThrownError(() => query.after({ rank: 2 }))).toEqual(createError(2))
    }
  })

  it("rejects values without the value of a sort key", () => {
    const sorted = items.orderBy("rank", "id")

    for (const values of [{ id: 5 }, { rank: undefined, id: 5 }, {}]) {
      expect(getThrownError(() => sorted.after(values))).toEqual(
        new TypeError(
          'after got no value of column "rank" of table "item", which the query sorts by',
        ),
      )
    }
    // A column named as a member of `Object` is not read from the prototype of the values.
    const inherited = declareTable("inherited", {
      toString: t.text,
    })
    expect(getThrownError(() => from(inherited).orderBy("toString").before({}))).toEqual(
      new TypeError(
        'before got no value of column "toString" of table "inherited", which the query sorts by',
      ),
    )
  })

  it("rejects NULL for a column that is not nullable", () => {
    const sorted = items.orderBy("rank", "id")
    const error = new TypeError(
      'after got NULL for column "rank" of table "item", which is not nullable',
    )

    // @ts-expect-error A column that is not nullable takes no null.
    expect(getThrownError(() => sorted.after({ rank: null, id: 5 }))).toEqual(error)
    expect(
      getThrownError(() => sorted.after({ rank: param(t.integer.nullable(), null), id: 5 })),
    ).toEqual(error)
  })

  it("rejects values other than an object of column values", () => {
    const sorted = items.orderBy("id")
    const error = new TypeError("after takes an object of the values that the query sorts by")

    for (const values of [5, null, undefined, [5], sql`5`, items.find(5).get("id"), new Date(0)]) {
      expect(getThrownError(() => sorted.after(values as never))).toEqual(error)
    }
  })
})

/** Rows of `item` in PostgreSQL, with values of `rank`, `score`, and `level` that several rows share. */
const rows = [
  { id: 1, rank: 20, score: 4, level: 1 },
  { id: 2, rank: 10, score: null, level: null },
  { id: 3, rank: 20, score: 2, level: 1 },
  { id: 4, rank: 30, score: 4, level: null },
  { id: 5, rank: 10, score: 2, level: 2 },
  { id: 6, rank: 20, score: null, level: 1 },
  { id: 7, rank: 30, score: null, level: null },
  { id: 8, rank: 10, score: 4, level: 2 },
  { id: 9, rank: 20, score: 4, level: null },
  { id: 10, rank: 20, score: null, level: 1 },
] as const

type ItemKey = "id" | "rank" | "score" | "level"
interface ItemValues {
  readonly id: number
  readonly rank: number
  readonly score: number | null
  readonly level: number | null
}
type ItemOrder = readonly (readonly [ItemKey, OrderDirection])[]

/** Values of sort keys that no row has: between the rows, and before and after all of them. */
const otherValues: readonly ItemValues[] = [
  { id: 0, rank: 0, score: 0, level: 0 },
  { id: 11, rank: 40, score: 5, level: 3 },
  { id: 0, rank: 15, score: 3, level: 1 },
  { id: 11, rank: 20, score: 3, level: null },
  { id: 0, rank: 20, score: null, level: 2 },
  { id: 11, rank: 25, score: null, level: null },
]

const nullableDirections: readonly OrderDirection[] = [
  "asc",
  "desc",
  "asc nulls first",
  "asc nulls last",
  "desc nulls first",
  "desc nulls last",
]
// The placement of `NULL` of a column that is not nullable chooses no rows.
const rankDirections: readonly OrderDirection[] = ["asc", "desc", "desc nulls last"]
const idDirections: readonly OrderDirection[] = ["asc", "desc"]

/** Orders of `item` by its columns in `keys`, in every combination of their directions. */
function listOrders(keys: readonly ItemKey[]): ItemOrder[] {
  let orders: ItemOrder[] = [[]]
  for (const key of keys) {
    const directions =
      key === "rank" ? rankDirections : key === "id" ? idDirections : nullableDirections
    orders = orders.flatMap(order =>
      directions.map(direction => [...order, [key, direction]] as const),
    )
  }
  return orders
}

const orders = [
  ["score"],
  ["score", "id"],
  ["rank", "score"],
  ["score", "rank"],
  ["rank", "score", "id"],
  ["score", "rank", "id"],
  ["id", "score"],
  ["level", "score", "id"],
].flatMap(keys => listOrders(keys as ItemKey[]))

/** Sort keys of a nullable column of `item` after its rank of `NULL`, `IS NULL` or `IS NOT NULL`, in the directions of the rank and the column. */
interface RankedColumn {
  readonly key: "level" | "score"
  readonly rank: "isNull" | "isNotNull"
  readonly directions: readonly ["asc" | "desc", "asc" | "desc"]
}

/** Order of `item` by ranked `columns` and `id` in the direction of `id`, optionally after `rank` in the direction of `prefix`. */
interface RankOrder {
  readonly prefix: "asc" | "desc" | undefined
  readonly columns: readonly RankedColumn[]
  readonly id: "asc" | "desc"
}

/** Ranked columns of `key` in every combination of the rank and the directions. */
function listRankedColumns(key: RankedColumn["key"]): RankedColumn[] {
  return (["isNull", "isNotNull"] as const).flatMap(rank =>
    (["asc", "desc"] as const).flatMap(rankDirection =>
      (["asc", "desc"] as const).map(direction => ({
        key,
        rank,
        directions: [rankDirection, direction] as const,
      })),
    ),
  )
}

/** Orders by ranked `score` in every combination of the directions and `prefix`, and by ranked `level` and ranked `score` in every combination of their directions. */
const rankOrders: readonly RankOrder[] = [
  ...([undefined, "asc", "desc"] as const).flatMap(prefix =>
    listRankedColumns("score").flatMap(score =>
      (["asc", "desc"] as const).map(id => ({ prefix, columns: [score], id })),
    ),
  ),
  ...listRankedColumns("level").flatMap(level =>
    listRankedColumns("score").map(score => ({
      prefix: undefined,
      columns: [level, score],
      id: "asc" as const,
    })),
  ),
]

/** Converts `order` into the order of the columns that sorts the rows the same, with the placement of `NULL` that each rank gives. */
function toRankedItemOrder(order: RankOrder): ItemOrder {
  const keys: [ItemKey, OrderDirection][] = []
  if (order.prefix !== undefined) {
    keys.push(["rank", order.prefix])
  }
  for (const { key, rank, directions } of order.columns) {
    // `IS NULL` in ascending order puts the rows of `NULL` last, as `IS NOT NULL` in descending order does.
    const nullsLast = (rank === "isNull") === (directions[0] === "asc")
    keys.push([key, `${directions[1]} nulls ${nullsLast ? "last" : "first"}`])
  }
  keys.push(["id", order.id])
  return keys
}

type ItemState = typeof items extends SelectQuery<infer S, "unbound"> ? S : never

/** Sorts `query` of `item` in `order`, by a callback of `orderBy`. */
function sortByRank<Q extends SelectQuery<ItemState, QueryBinding>>(query: Q, order: RankOrder): Q {
  return query.orderBy(row => {
    const keys = []
    if (order.prefix !== undefined) {
      keys.push(order.prefix === "desc" ? desc(row.rank) : row.rank)
    }
    for (const { key, rank, directions } of order.columns) {
      const test = row[key][rank]()
      keys.push(directions[0] === "desc" ? desc(test) : test)
      keys.push(directions[1] === "desc" ? desc(row[key]) : row[key])
    }
    keys.push(order.id === "desc" ? desc(row.id) : row.id)
    return keys
  })
}

/** Compares values `left` and `right` of sort keys in `order` as PostgreSQL sorts them: negative when `left` comes first, and zero when their sort keys are equal. */
function compareInOrder(order: ItemOrder, left: ItemValues, right: ItemValues): number {
  for (const [key, direction] of order) {
    const [way, , placement] = direction.split(" ")
    const nullsFirst = placement === undefined ? way === "desc" : placement === "first"
    const a = left[key]
    const b = right[key]
    let compared: number
    if (a === null || b === null) {
      compared = a === b ? 0 : (a === null) === nullsFirst ? -1 : 1
    } else {
      compared = way === "asc" ? a - b : b - a
    }
    if (compared !== 0) {
      return compared
    }
  }
  return 0
}

/** Converts `order` into the argument of `orderBy`: an object of columns with directions for each sort key. */
function toOrderKeys(order: ItemOrder): Partial<Record<ItemKey, OrderDirection>>[] {
  return order.map(([key, direction]) => ({ [key]: direction }))
}

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const db = bindSchema(defineSchema({ item }), database)

  describe("rows", () => {
    useTestFixture(() =>
      database.script(`
        CREATE TABLE item (id integer PRIMARY KEY, rank integer NOT NULL, score integer, level integer);
        INSERT INTO item VALUES ${rows.map(row => `(${row.id}, ${row.rank}, ${row.score}, ${row.level})`).join(", ")};
      `),
    )

    /** Returns the IDs of `sorted`, rows in an order, as the query of `order` gives them: in their order when the sort keys tell every row apart, and sorted otherwise, since PostgreSQL gives the rows of equal sort keys in any order. */
    function listIds(order: ItemOrder, sorted: readonly { id: number }[]): number[] {
      const ids = sorted.map(row => row.id)
      return order.some(([key]) => key === "id") ? ids : ids.toSorted((a, b) => a - b)
    }

    /** Checks that `after` and `before` of `sorted`, a query of `item` in `order`, keep the rows after and before each row and each of `otherValues` in that order. */
    async function expectRowsAround(order: ItemOrder, sorted: typeof db.item) {
      const reference = await sorted.select("id", "rank", "score", "level")
      // The reference result is in the order that the expected rows are compared in.
      for (let index = 1; index < reference.length; index++) {
        expect(compareInOrder(order, reference[index - 1]!, reference[index]!)).toBeLessThanOrEqual(
          0,
        )
      }
      const anchors = [...reference, ...otherValues]
      const queries: Record<string, AnySelectQuery> = {}
      for (const [index, anchor] of anchors.entries()) {
        queries[`after${index}`] = sorted.after(anchor).pluck("id")
        queries[`before${index}`] = sorted.before(anchor).pluck("id")
      }
      const selected: Record<string, number[]> = await db.$select(queries)
      for (const [index, anchor] of anchors.entries()) {
        const message = `${JSON.stringify(order)} ${JSON.stringify(anchor)}`
        expect(
          listIds(
            order,
            selected[`after${index}`]!.map(id => ({ id })),
          ),
          message,
        ).toEqual(
          listIds(
            order,
            reference.filter(row => compareInOrder(order, row, anchor) > 0),
          ),
        )
        expect(
          listIds(
            order,
            selected[`before${index}`]!.map(id => ({ id })),
          ),
          message,
        ).toEqual(
          listIds(
            order,
            reference.filter(row => compareInOrder(order, row, anchor) < 0),
          ),
        )
      }
    }

    it("are those after and before the values in the order of the query, for every direction and placement of NULL", async () => {
      await testTransaction(async () => {
        for (const order of orders) {
          await expectRowsAround(order, db.item.orderBy(...toOrderKeys(order)))
        }
      })
    })

    it("are those after and before the values in the order of a rank of NULL before its column, for every direction, also of two columns", async () => {
      await testTransaction(async () => {
        for (const rank of rankOrders) {
          await expectRowsAround(toRankedItemOrder(rank), sortByRank(db.item, rank))
        }
      })
    })

    it("come in reverse order for every NULL placement and rank, including after a row with a NULL score", async () => {
      // This row has a NULL score with other NULL scores on both sides in either direction.
      const anchor = rows[5]
      await testTransaction(async () => {
        for (const sorted of [
          ...nullableDirections.map(score => db.item.orderBy({ score, id: "desc" })),
          db.item.orderBy(row => [row.score.isNull(), row.score, row.id]),
          db.item.orderBy(row => [row.score.isNotNull(), row.score, row.id]),
          db.item.orderBy(row => [not(row.score.isNull()), row.score, row.id]),
          db.item.orderBy(row => [not(row.score.isNotNull()), row.score, row.id]),
        ]) {
          const ids = await sorted.pluck("id")
          const reversed = reverseOrderBy(sorted)
          expect(await reversed.pluck("id")).toEqual(ids.toReversed())
          expect(await reversed.after(anchor).pluck("id")).toEqual(
            ids.slice(0, ids.indexOf(anchor.id)).reverse(),
          )
        }
      })
    })

    /** Checks that `after` and `before` of `sorted`, a query of `item` in `order`, keep the rows after and before the row of a parent query of `item` in that order, reading `reference`, `sorted` of the database. */
    async function expectRowsAroundParentRow(
      order: ItemOrder,
      sorted: typeof items,
      reference: typeof db.item,
    ) {
      const expected = await reference.select("id", "rank", "score", "level")
      const selected = await db.item.select("id", "rank", "score", "level", outer => ({
        after: sorted.after(outer).pluck("id"),
        before: sorted.before(outer).pluck("id"),
      }))
      expect(selected).toHaveLength(rows.length)
      for (const { after, before, ...anchor } of selected) {
        const message = `${JSON.stringify(order)} ${JSON.stringify(anchor)}`
        expect(
          listIds(
            order,
            after.map(id => ({ id })),
          ),
          message,
        ).toEqual(
          listIds(
            order,
            expected.filter(row => compareInOrder(order, row, anchor) > 0),
          ),
        )
        expect(
          listIds(
            order,
            before.map(id => ({ id })),
          ),
          message,
        ).toEqual(
          listIds(
            order,
            expected.filter(row => compareInOrder(order, row, anchor) < 0),
          ),
        )
      }
    }

    it("are those after and before the row of a parent query, whose values PostgreSQL tells", async () => {
      await testTransaction(async () => {
        for (const order of orders) {
          await expectRowsAroundParentRow(
            order,
            from(item).orderBy(...toOrderKeys(order)),
            db.item.orderBy(...toOrderKeys(order)),
          )
        }
        for (const rank of rankOrders) {
          await expectRowsAroundParentRow(
            toRankedItemOrder(rank),
            sortByRank(from(item), rank),
            sortByRank(db.item, rank),
          )
        }
      })
    })

    it("are those after and before the parent row when the order negates a null test", async () => {
      await testTransaction(async () => {
        for (const test of ["isNull", "isNotNull"] as const) {
          const order: ItemOrder = [
            ["score", test === "isNull" ? "asc nulls first" : "asc nulls last"],
            ["id", "asc"],
          ]
          await expectRowsAroundParentRow(
            order,
            from(item).orderBy(row => [not(row.score[test]()), row.score, row.id]),
            db.item.orderBy(...toOrderKeys(order)),
          )
        }
      })
    })

    it("are those after and before a column of leftJoin, with and without a match, for every direction, placement, and rank of NULL", async () => {
      const directions = ["asc", "desc", "asc nulls first", "desc nulls last"] as const
      const sortings: ((query: typeof items) => typeof items)[] = [
        ...directions.map(score => (query: typeof items) => query.orderBy({ score, id: "asc" })),
        query => query.orderBy(row => [row.score.isNull(), row.score, row.id]),
        query => query.orderBy(row => [row.score.isNotNull(), desc(row.score), row.id]),
      ]
      // The rank of the matched row is the score of the boundary, or `NULL` when there is no match.
      const anchors = db.item.leftJoin({ match: db.item }, row =>
        row.$joined.match.id.eq(row.level),
      )
      await testTransaction(async () => {
        const boundaries = await anchors
          .orderBy("id")
          .select("id", row => ({ score: row.$joined.match.rank }))
        expect(new Set(boundaries.map(({ score }) => score === null))).toEqual(
          new Set([true, false]),
        )
        for (const sort of sortings) {
          const selected = await anchors.orderBy("id").select("id", row => {
            const values = { score: row.$joined.match.rank, id: 5 }
            return {
              after: sort(items).after(values).pluck("id"),
              before: sort(items).before(values).pluck("id"),
            }
          })
          for (const [index, { score }] of boundaries.entries()) {
            const values = { score, id: 5 }
            expect(selected[index]).toEqual({
              id: boundaries[index]!.id,
              after: await db.$execute(sort(items).after(values).pluck("id")),
              before: await db.$execute(sort(items).before(values).pluck("id")),
            })
          }
        }
      })
    })

    it("are those after and before each row in the order of a joined column, an expression, or the rank of NULL of either", async () => {
      const query = db.item
        .leftJoin({ parent: db.item }, row => row.$joined.parent.id.eq(row.level))
        .select("id", row => {
          const remainder = sql(t.integer.nullable())`${row.score} % ${3}`
          return {
            parentScore: row.$joined.parent.score,
            remainder,
            hasRemainder: remainder.isNotNull(),
            isLow: sql(t.boolean.nullable())`${row.rank} < 25 AND ${row.score} > 2`,
          }
        })
      await testTransaction(async () => {
        for (const sorted of [
          query.orderBy("parentScore", "id"),
          query.orderBy({ parentScore: "desc", id: "desc" }),
          query.orderBy({ remainder: "asc nulls first" }, "id"),
          query.orderBy({ remainder: "desc nulls last", parentScore: "asc" }, "id"),
          query.orderBy(row => row.$joined.parent.score.isNull(), { parentScore: "desc" }, "id"),
          query.orderBy("hasRemainder", "remainder", "id"),
          query.orderBy("isLow", "id"),
          query.orderBy("hasRemainder", "id"),
        ]) {
          const all = await sorted
          expect(all).toHaveLength(rows.length)
          for (const [index, row] of all.entries()) {
            expect(await sorted.after(row)).toEqual(all.slice(index + 1))
            expect(await sorted.before(row)).toEqual(all.slice(0, index))
          }
        }
        // Only PostgreSQL knows whether an expression is `NULL`, so the condition tests it.
        const sorted = query.orderBy("isLow", "id")
        const all = await sorted
        for (const [index, row] of all.entries()) {
          const values = { ...row, isLow: sql(t.boolean.nullable())`${row.isLow}::boolean` }
          expect(await sorted.after(values)).toEqual(all.slice(index + 1))
        }
      })
    })

    it("are the next and the previous record of each record, in the order and in the opposite one", async () => {
      const neighbors = from(item).where({ rank: 20 }).orderBy("score", "id")
      const selected = await testTransaction(
        async () =>
          await db.item
            .where({ rank: 20 })
            .orderBy("score", "id")
            .select("id", current => ({
              next: neighbors.after(current).take().optional().get("id"),
              prev: reverseOrderBy(neighbors).after(current).take().optional().get("id"),
            })),
      )

      expect(selected).toEqual([
        { id: 3, next: 1, prev: undefined },
        { id: 1, next: 9, prev: 3 },
        { id: 9, next: 6, prev: 1 },
        { id: 6, next: 10, prev: 9 },
        { id: 10, next: undefined, prev: 6 },
      ])
    })

    it("stop comparing at a sort key that is not nullable whose value is an expression that is NULL", async () => {
      const sorted = from(item).orderBy("rank", "id")
      const selected = await testTransaction(
        async () =>
          await db.item
            .where(row => row.id.in([2, 5]))
            .orderBy("id")
            .select("id", outer => ({
              after: sorted.after({ rank: outer.score, id: 0 }).pluck("id"),
              // The rank of a column that is not nullable is the same for every row, so it changes nothing.
              ranked: from(item)
                .orderBy(columns => [columns.rank.isNotNull(), columns.rank, columns.id])
                .after({ rank: outer.score, id: 0 })
                .pluck("id"),
              later: from(item)
                .orderBy("id", "rank")
                .after({ id: 8, rank: outer.score })
                .pluck("id"),
            })),
      )

      expect(selected).toEqual([
        { id: 2, after: [], ranked: [], later: [9, 10] },
        {
          id: 5,
          after: [2, 5, 8, 1, 3, 6, 9, 10, 4, 7],
          ranked: [2, 5, 8, 1, 3, 6, 9, 10, 4, 7],
          later: [8, 9, 10],
        },
      ])
    })

    it("leave out the rows of equal sort keys, and stay the rows of the query when it is executed again", async () => {
      await testTransaction(async () => {
        const after = db.item.orderBy("rank").after({ rank: 20 }).pluck("id")

        expect((await after).toSorted()).toEqual([4, 7])
        expect((await after).toSorted()).toEqual([4, 7])
        expect(await db.item.orderBy("rank").before({ rank: 20 }).count()).toBe(3)
      })
    })

    it("are the pages of a list read one after another, each after the last record of the previous one", async () => {
      await testTransaction(async () => {
        const sorted = db.item.orderBy({ rank: "desc", score: "asc", id: "desc" })
        const reference = await sorted.pluck("id")
        const read: number[] = []
        let page = await sorted.limit(3).select("id", "rank", "score", "level")
        while (page.length > 0) {
          read.push(...page.map(row => row.id))
          page = await sorted.after(page.at(-1)!).limit(3).select("id", "rank", "score", "level")
        }

        expect(read).toEqual(reference)
      })
    })
  })

  describe("rows of a column of a composite type", () => {
    const pairType = defineType({ sqlType: "pair" })
    const sample = declareTable("sample", {
      id: t.integer.primaryKey(),
      rank: t.integer,
      pair: pairType.nullable(),
    })
    const samples = bindSchema(defineSchema({ sample }), database).sample
    const compositeSample = declareTable("sample", {
      ...sample.columns,
      pair: defineType({ sqlType: "pair", composite: true }).nullable(),
    })
    const compositeSamples = bindSchema(defineSchema({ sample: compositeSample }), database).sample

    // `IS NULL` holds for `(,)` as it does for `NULL`, and neither `IS NULL` nor `IS NOT NULL` holds for `(1,)`.
    useTestFixture(() =>
      database.script(`
        CREATE TYPE pair AS (a integer, b integer);
        CREATE TABLE sample (id integer PRIMARY KEY, rank integer NOT NULL, pair pair);
        INSERT INTO sample
        SELECT row_number() OVER (), rank, pair::pair
        FROM unnest(ARRAY[1, 2]) AS rank, unnest(ARRAY['(1,2)', NULL, '(,)', '(1,)', '(,2)', NULL, '(,)', '(1,)', '(1,2)']) AS pair;
      `),
    )

    it("are those after and before each row, whichever of its fields are NULL, for every direction and placement of NULL", async () => {
      await testTransaction(async () => {
        for (const pair of nullableDirections) {
          for (const id of idDirections) {
            for (const keys of [
              [{ pair }, { id }],
              [{ rank: "asc" }, { pair }, { id }],
            ] as const) {
              const sorted = samples.orderBy(...keys)
              const sortedByParent = from(sample).orderBy(...keys)
              const all = await sorted.select("id", "rank", "pair", outer => ({
                after: sortedByParent.after(outer).pluck("id"),
                before: sortedByParent.before(outer).pluck("id"),
              }))
              const ids = all.map(row => row.id)
              const texts = await withSortKeyText(sorted.pluck("id"))
              expect(all).toHaveLength(18)
              for (const [index, row] of all.entries()) {
                const message = `${JSON.stringify(keys)} ${JSON.stringify(row)}`
                const after = ids.slice(index + 1)
                const before = ids.slice(0, index)
                expect({ after: row.after, before: row.before }, message).toEqual({ after, before })
                for (const values of [
                  { ...row, pair: param(pairType.nullable(), row.pair) },
                  toSortKeyValues(sorted, texts[index]!.sortKeyText),
                ]) {
                  expect(await sorted.after(values).pluck("id"), message).toEqual(after)
                  expect(await sorted.before(values).pluck("id"), message).toEqual(before)
                }
                // With `composite: true`, the query takes the values of a record as they are.
                const sortedByComposite = compositeSamples.orderBy(...keys)
                expect(await sortedByComposite.after(row).pluck("id"), message).toEqual(after)
                expect(await sortedByComposite.before(row).pluck("id"), message).toEqual(before)
              }
            }
          }
        }
      })
    })

    it("are those after each row when matches of null, or its negation, ranks the column", async () => {
      await testTransaction(async () => {
        for (const sorted of [
          compositeSamples.orderBy(row => [matches(row, { pair: null }), row.pair, row.id]),
          compositeSamples.orderBy(row => [not(matches(row, { pair: null })), row.pair, row.id]),
        ]) {
          const all = await sorted.select("id", "pair")
          const ids = all.map(row => row.id)
          expect(all).toHaveLength(18)
          for (const [index, row] of all.entries()) {
            expect(await sorted.after(row).pluck("id"), JSON.stringify(row)).toEqual(
              ids.slice(index + 1),
            )
          }
        }
      })
    })
  })

  describe("query plans", () => {
    const groups = 200
    const perGroup = 100

    // With `default_statistics_target` of 100, ANALYZE reads every row of a table of at most 30000 rows, so the statistics are the same on every run.
    useTestFixture(() =>
      database.script(`
        CREATE TABLE item (id integer PRIMARY KEY, rank integer NOT NULL, score integer, level integer);
        INSERT INTO item SELECT n, n % ${groups}, NULLIF(n % 7, 0) FROM generate_series(1, ${groups * perGroup}) AS n;
        CREATE INDEX item_rank_id ON item (rank, id);
        CREATE INDEX item_rank_id_desc ON item (rank, id DESC);
        CREATE INDEX item_score_rank_id ON item ((score IS NULL), score, id);
        ANALYZE item;
      `),
    )

    /** Rows that the scans of `item` in `plan` read, including those that their conditions removed, and the tables that it scans sequentially. */
    function summarize(plan: PlanNode): { rowsRead: number; sequentialScans: number } {
      let rowsRead = 0
      let sequentialScans = 0
      const visit = (node: PlanNode) => {
        if (node["Relation Name"] === "item") {
          sequentialScans += node["Node Type"] === "Seq Scan" ? 1 : 0
          rowsRead +=
            (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"]
        }
        node.Plans?.forEach(visit)
      }
      visit(plan)
      return { rowsRead: Math.round(rowsRead), sequentialScans }
    }

    /** Executes `query` with `EXPLAIN ANALYZE` under the plan for the values of its parameters, as the drivers run it, and returns the summary of its plan. */
    async function explain(query: AnySelectQuery) {
      const explained = await explainStatement(database, db.$compile(query), { plan: "custom" })
      return summarize(explained.plan)
    }

    it("read only the rows of a page from the same index in either direction", async () => {
      const sorted = db.item.orderBy("rank", "id")
      const anchor = { rank: groups / 2, id: (groups * perGroup) / 2 }
      for (const [query, direction] of [
        [sorted, "Forward"],
        [reverseOrderBy(sorted), "Backward"],
      ] as const) {
        const page = query.after(anchor).limit(20).select("id")
        const explained = await testTransaction(() =>
          explainStatement(database, db.$compile(page), { plan: "custom" }),
        )

        expect(summarize(explained.plan)).toEqual({ rowsRead: 20, sequentialScans: 0 })
        expect(explained.findNodes(node => node["Index Name"] === "item_rank_id")).toMatchObject([
          { "Scan Direction": direction },
        ])
      }
    })

    it("read the rows of a page after the values of sort keys of two directions from the first value on", async () => {
      const page = db.item
        .orderBy({ rank: "asc", id: "desc" })
        .after({ rank: groups / 2, id: (groups * perGroup) / 2 })
        .limit(20)
        .select("id")

      const plan = await testTransaction(() => explain(page))
      expect(plan.sequentialScans).toBe(0)
      // Beside the rows of the page, it reads at most the rows of the first value, which the rest of the condition filters.
      expect(plan.rowsRead).toBeLessThanOrEqual(perGroup + 20)
    })

    it("read only the rows of a page after NULL of a nullable sort key, whose test PostgreSQL matches with IS NULL of an index", async () => {
      const page = db.item
        .orderBy("score", "id")
        .after({ score: null, id: 10003 })
        .limit(20)
        .select("id")
      const explained = await testTransaction(() =>
        explainStatement(database, db.$compile(page), { plan: "custom" }),
      )

      expect(summarize(explained.plan)).toEqual({ rowsRead: 20, sequentialScans: 0 })
      expect(
        explained.findNodes(node => node["Index Name"] === "item_score_rank_id"),
      ).toMatchObject([
        { "Index Cond": expect.stringMatching(/score IS NULL.* AND \(id > 10003\)/) },
      ])
    })

    it("read only the rows of a page after the values of a nullable sort key after its rank, also of NULL, from an index of both", async () => {
      const ranked = db.item.orderBy(columns => [columns.score.isNull(), columns.score, columns.id])
      // Row 10004 has the score 1, and row 10003 no score; the scan of the index starts at the values when its condition bounds `id` within the rank, rather than as a part of a comparison of rows that leaves out `score`, which would bound only the rank and pass over the rows of `NULL` before the values.
      for (const [values, condition] of [
        [
          { score: 1, id: 10004 },
          /^\(ROW\(.*score IS NULL.*, score, id\) > ROW\(false, 1, 10004\)\)$/,
        ],
        [{ score: null, id: 10003 }, /^\(.*score IS NULL.* AND \(id > 10003\)\)$/],
      ] as const) {
        const page = ranked.after(values).limit(20).select("id")
        const explained = await testTransaction(() =>
          explainStatement(database, db.$compile(page), { plan: "custom" }),
        )

        expect(summarize(explained.plan)).toEqual({ rowsRead: 20, sequentialScans: 0 })
        const conditions: string[] = []
        const visit = (node: PlanNode) => {
          if (node["Index Name"] === "item_score_rank_id") {
            conditions.push(node["Index Cond"] ?? "")
          }
          node.Plans?.forEach(visit)
        }
        visit(explained.plan)
        expect(conditions, JSON.stringify(values)).toEqual([expect.stringMatching(condition)])
      }
    })

    it("read one row for the next record of each record of a page", async () => {
      const page = db.item
        .orderBy("rank", "id")
        .limit(20)
        .select("id", current => ({
          next: from(item).orderBy("rank", "id").after(current).take().optional().get("id"),
        }))

      // The rows of the page, and one row of each of their subqueries.
      expect(await testTransaction(() => explain(page))).toEqual({
        rowsRead: 40,
        sequentialScans: 0,
      })
    })
  })
})
