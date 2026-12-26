import { describe, expect, it } from "bun:test"

import { NotFoundError } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { count, max, sum } from "../expression/aggregates"
import { FALSE, TRUE } from "../expression/constants"
import type { AnyExpression, Expression } from "../expression/expression"
import { and, not, or } from "../expression/predicates"
import { identifier, sql, unsafeSql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { canSkipStatement } from "./can-skip-statement"
import { cte } from "./cte"
import type { AnyMutationQuery } from "./mutation"
import type { AnySelectQuery } from "./select"
import { from } from "./select"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})

const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  position: t.integer,
})

const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
})

/** Selects a query of a field whose SQL fragment counts the names of the forms, which PostgreSQL aggregates over the outer query, since fields have no such column. */
const selectNameCount = () => ({
  names: schema.field.take().get(() => sql(t.bigint)`count(name)`),
})

/** Query of the records of forms, also with a filter. */
type FormQuery = typeof schema.form

/** Creates queries that aggregate the forms of `noForms`, where a fragment of `identifier` names the argument of the aggregate or one of `unsafeSql` holds the aggregate, the first two in a query of a field. */
const createDatabaseFragmentQueries = (noForms: FormQuery) => [
  noForms.select(() => ({
    names: schema.field.take().get(() => count(identifier("name"))),
  })),
  noForms.select(() => ({
    countIsNull: schema.field.take().get(() => unsafeSql("count(name)").isNull()),
  })),
  noForms.select(() => ({
    countIsNull: unsafeSql("count(*)").isNull(),
  })),
]

/** Selects a query of a field whose SQL fragment aggregates nothing. */
const selectAbsolutePosition = () => ({
  position: schema.field.take().get(field => sql(t.integer)`abs(${field.position})`),
})

/** Tells whether a `Db` resolves `query` without running its statement. */
function skips(query: AnySelectQuery | AnyMutationQuery): boolean {
  return canSkipStatement(query.node)
}

describe("canSkipStatement", () => {
  it("takes a query of rows of none, with its fields, nested rows, and order", () => {
    expect(skips(schema.form.none())).toBe(true)
    expect(
      skips(
        schema.form
          .none()
          .select(form => ({
            id: form.id,
            fields: form.fields.select("position"),
            fieldCount: form.fields.count(),
            positions: form.fields.sum(field => field.position),
          }))
          .orderBy("name"),
      ),
    ).toBe(true)
  })

  it("takes a query of rows of a filter that is FALSE as a whole", () => {
    const { form } = schema

    expect(skips(form.where(form => form.id.in([])))).toBe(true)
    expect(skips(form.where({ name: "Survey" }).where(form => form.id.in([])))).toBe(true)
    expect(skips(form.where(form => and(form.id.in([]), { name: "Survey" })))).toBe(true)
    expect(skips(form.where(FALSE))).toBe(true)
  })

  it("rejects a query of a filter that may choose rows", () => {
    const { form } = schema

    expect(skips(form)).toBe(false)
    expect(skips(form.where({ id: 1 }))).toBe(false)
    expect(skips(form.where(form => or(form.id.in([]), { name: "Survey" })))).toBe(false)
    expect(skips(form.where(form => not(form.id.in([]))))).toBe(false)
  })

  it("rejects an aggregate query and a query of exists, whose statements return one row", () => {
    expect(skips(schema.form.none().count())).toBe(false)
    expect(skips(schema.form.none().exists())).toBe(false)
    expect(skips(schema.form.groupBy("name").none().count())).toBe(false)

    const noForms = schema.form.where(form => form.id.in([]))
    expect(skips(noForms.count())).toBe(false)
    expect(skips(noForms.exists())).toBe(false)
  })

  it("rejects a query without groups that may aggregate its rows, in a field, a sort key, or a SQL fragment", () => {
    expect(
      skips(
        schema.form.none().select(() => ({
          total: count(),
        })),
      ),
    ).toBe(false)
    expect(skips(schema.form.none().orderBy(() => count()))).toBe(false)
    expect(
      skips(
        schema.form
          .none()
          .select(() => ({
            total: count(),
          }))
          .orderBy("total")
          .clearSelect(),
      ),
    ).toBe(false)
    expect(
      skips(
        schema.form.none().select(() => ({
          total: sql(t.integer)`count(*)`,
        })),
      ),
    ).toBe(false)
  })

  it("rejects a query whose nested query aggregates a column of its rows, which PostgreSQL assigns to it, also in a fallback of coalesce and a field that distinct keeps", () => {
    const queries = [
      schema.form.none().select(form => ({
        total: schema.field.take().get(() => sum(form.id)),
      })),
      schema.form.none().select(form => ({
        total: schema.field.sum("position").coalesce(sum(form.id)),
      })),
      schema.form.none().select(form => ({
        total: schema.field
          .select(() => ({
            total: sum(form.id),
          }))
          .distinct()
          .count(),
      })),
    ]

    expect(queries.map(skips)).toEqual([false, false, false])
  })

  it("takes a comparison with eq in the join condition of a nested query, and rejects an aggregate or a SQL fragment over an outer column, also a joined one", () => {
    const joined = schema.form.none().join({ field: schema.field }, TRUE)
    const joinInNestedQuery = (on: (column: AnyExpression<number>) => Expression<boolean>) =>
      joined.select(form => ({
        exists: schema.field.join({ other: schema.form }, on(form.$joined.field.position)).exists(),
      }))

    expect(skips(joinInNestedQuery(column => count(column).gt(0)))).toBe(false)
    expect(skips(joinInNestedQuery(column => sql(t.boolean)`sum(${column}) > 0`))).toBe(false)
    expect(skips(joinInNestedQuery(column => sql(t.boolean)`${column} > 0`))).toBe(false)
    expect(
      skips(
        joined.select(form => ({
          exists: schema.field
            .join({ other: schema.form }, field => field.$joined.other.id.eq(form.id))
            .exists(),
        })),
      ),
    ).toBe(true)
  })

  it("rejects a query whose nested query holds a SQL fragment, whose text may aggregate a column of its rows", () => {
    expect(skips(schema.form.none().select(selectNameCount))).toBe(false)
    expect(skips(schema.form.none().select(selectAbsolutePosition))).toBe(false)
    expect(
      skips(
        schema.form.none().select(() => ({
          position: schema.field.take().get(field => field.position.add(1)),
        })),
      ),
    ).toBe(true)
  })

  it("rejects a query that holds a fragment of identifier or unsafeSql, which may name the argument of an aggregate of its rows or hold the aggregate", () => {
    expect(createDatabaseFragmentQueries(schema.form.none()).map(skips)).toEqual([
      false,
      false,
      false,
    ])
  })

  it("takes a query whose nested query compares its columns in after, and rejects one whose value of after aggregates a column of its rows or is a SQL fragment of it", () => {
    const fields = schema.field.orderBy("position", "id")
    const queries = [
      schema.form.none().select(form => ({
        next: fields.after({ position: form.id, id: form.id }).pluck("id"),
      })),
      schema.form.none().select(form => ({
        next: fields.after({ position: max(form.id), id: 0 }).pluck("id"),
      })),
      schema.form.none().select(form => ({
        next: fields.after({ position: sql(t.integer)`${form.id}`, id: 0 }).pluck("id"),
      })),
    ]

    expect(queries.map(skips)).toEqual([true, false, false])
  })

  it("takes a query of groups, which has no group without rows", () => {
    const query = schema.form
      .none()
      .groupBy("name")
      .select(() => ({
        total: count(),
      }))

    expect(skips(query)).toBe(true)
  })

  it("takes an update and a delete of a filter that is FALSE as a whole, unless their fields may aggregate", () => {
    for (const noForms of [schema.form.none(), schema.form.where(form => form.id.in([]))]) {
      expect(skips(noForms.update({ name: "Survey" }))).toBe(true)
      expect(skips(noForms.update({}))).toBe(true)
      expect(skips(noForms.delete().select("id"))).toBe(true)
    }
    expect(
      skips(
        schema.form
          .none()
          .update({})
          .select(() => ({
            total: count(),
          })),
      ),
    ).toBe(false)

    // The rows of `cte` see no row of the delete.
    const peaks = cte(
      schema.form.select(form => ({
        peak: max(form.fields.count().expr()),
      })),
    )
    expect(
      skips(
        schema.form
          .none()
          .delete()
          .select(() => ({
            peak: from(peaks).max("peak"),
          })),
      ),
    ).toBe(true)

    const someForms = schema.form.where(form => or(form.id.in([]), { id: 1 }))
    expect(skips(someForms.update({ name: "Survey" }))).toBe(false)
    expect(skips(someForms.delete())).toBe(false)
  })

  it("takes an insert without records, whatever its fields", () => {
    const { form } = schema

    expect(skips(form.insertMany([]))).toBe(true)
    expect(skips(form.insertMany([]).onConflict("id").merge("name").select("id"))).toBe(true)
    expect(
      skips(
        form.insertMany([]).select(form => ({
          label: sql(t.text)`upper(${form.name})`,
        })),
      ),
    ).toBe(true)
    expect(
      skips(
        form.insertMany([]).select(() => ({
          total: count(),
        })),
      ),
    ).toBe(true)
    expect(skips(form.insertMany([{ id: 1, name: "Survey" }]))).toBe(false)
  })

  it("rejects an update without values, which is a select, for a SQL fragment of a nested query, and takes an update with values and a delete", () => {
    const noForms = schema.form.none()

    expect(skips(noForms.update({}).select(selectNameCount))).toBe(false)
    expect(skips(noForms.update({ name: "Survey" }).select(selectAbsolutePosition))).toBe(true)
    expect(skips(noForms.delete().select(selectAbsolutePosition))).toBe(true)
    expect(
      skips(
        noForms.delete().select(() => ({
          isUnnamed: identifier("name").isNull(),
        })),
      ),
    ).toBe(true)
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE SCHEMA none_test;
      CREATE TABLE none_test.form (id integer, name text);
      CREATE TABLE none_test.form_field (id integer, form_id integer, position integer);
      INSERT INTO none_test.form VALUES (1, 'Survey');
      INSERT INTO none_test.form_field VALUES (1, 1, 1);
    `),
  )

  const db = bindSchema(schema, database, { schemaName: "none_test" })

  it("gives no row by the statement of a query that it takes, and one row by that of a query that it rejects", async () => {
    const createQueries = (noForms: FormQuery) => [
      noForms.select(form => ({
        id: form.id,
        fieldCount: form.fields.count(),
      })),
      noForms.groupBy("name").select(() => ({
        total: count(),
      })),
      noForms.select(() => ({
        total: count(),
      })),
      noForms.orderBy(() => count()),
      noForms.select(form => ({
        total: schema.field.take().get(() => sum(form.id)),
      })),
      noForms.select(form => ({
        total: schema.field.sum("position").coalesce(sum(form.id)),
      })),
      noForms.select(form => ({
        total: schema.field
          .select(() => ({
            total: sum(form.id),
          }))
          .distinct()
          .count(),
      })),
      noForms.select(form => ({
        exists: schema.field.join({ other: schema.form }, () => count(form.id).gte(0)).exists(),
      })),
      noForms.select(selectNameCount),
      noForms.update({}).select(selectNameCount),
      ...createDatabaseFragmentQueries(noForms),
    ]

    for (const query of [
      ...createQueries(schema.form.none()),
      ...createQueries(schema.form.where(form => form.id.in([]))),
    ]) {
      const { rows } = await testTransaction(() => database.execute(db.$compile(query)))
      expect({ text: query.toSQL().text, rows: rows.length }).toEqual({
        text: query.toSQL().text,
        rows: skips(query) ? 0 : 1,
      })
    }
  })

  describe("a query of in with an empty list", () => {
    const noForms = db.form.where(form => form.id.in([]))
    // The same query of a condition that only PostgreSQL finds to be false, so that its statement runs.
    const missingForms = db.form.where({ id: -1 })

    it("gives the result of its statement", async () => {
      const executions: ((forms: typeof db.form) => PromiseLike<unknown>)[] = [
        forms => forms.select("id"),
        forms => forms.pluck("name"),
        forms => forms.get("name").optional(),
        forms => forms.take().optional(),
        forms => forms.take().nullable(),
        forms =>
          forms.groupBy("name").select(() => ({
            total: count(),
          })),
        forms => forms.orderBy("id").limit(1).select("id"),
        forms => forms.distinct().select("name"),
        forms => forms.select("name").map(row => row.name),
        forms => forms.pluck("name").transform(names => names.length),
        forms =>
          forms.select(() => ({
            total: count(),
          })),
        forms => forms.count(),
        forms => forms.exists(),
        forms => forms.update({}),
        forms => forms.update({}).select("id"),
        forms => forms.update({ name: "Survey" }).select("id"),
        forms => forms.delete(),
      ]

      for (const execute of executions) {
        const result = await testTransaction(async () => await execute(noForms))
        expect(result).toEqual(await testTransaction(async () => await execute(missingForms)))
      }
    })

    it("rejects without a row where its statement would", async () => {
      const executions: ((forms: typeof db.form) => PromiseLike<unknown>)[] = [
        forms => forms.get("name"),
        forms => forms.take(),
        forms => forms.find(1),
        forms => forms.find(1).update({ name: "Survey" }),
        forms => forms.find(1).delete(),
      ]

      for (const execute of executions) {
        for (const forms of [noForms, missingForms]) {
          await expect(testTransaction(async () => await execute(forms))).rejects.toThrow(
            NotFoundError,
          )
        }
      }
    })
  })
})
