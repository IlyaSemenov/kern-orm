import { describe, expect, it } from "bun:test"

import { describePostgres } from "../../testing/postgres"
import { compileStatement } from "../compiler/postgres/compile"
import { bindSchema } from "../execution/db"
import { count, sum } from "../expression/aggregates"
import type { AnyExpression, TypedExpression } from "../expression/expression"
import { and } from "../expression/predicates"
import { sql } from "../expression/sql"
import { desc } from "../query/order"
import type { AnySelectQuery } from "../query/select"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { lowerQuery, lowerStatement } from "./lower"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
})

const field = declareTable("form_field", {
  id: t.integer,
  formId: t.integer,
  label: t.text,
})

const option = declareTable("field_option", {
  fieldId: t.integer,
})

const forms = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

const schema = defineSchema(forms, { option }).$relations({
  field: {
    options: many(option, { from: "id", to: "fieldId" }),
  },
})

it("replaces the queries in the argument and the fallbacks of an aggregate", () => {
  const { node } = schema.form
    .every(form => and(schema.field.where(field => field.formId.eq(form.id)).exists()))
    .coalesce(and(schema.field.exists()))

  expect(compileStatement(lowerQuery(node)).text).toBe(
    'SELECT coalesce(bool_and("subquery"."value"), EXISTS (SELECT FROM "form_field" AS "form_field")) AS "every" FROM (SELECT EXISTS (SELECT FROM "form_field" AS "form_field_2" WHERE "form_field_2"."formId" = "form"."id") AS "value" FROM "form" AS "form") AS "subquery"',
  )
})

const compile = (query: AnySelectQuery) => compileStatement(lowerStatement(query.node)).text

const random = sql(t.doublePrecision)`random()`
const randoms = schema.field.select(() => ({
  value1: random,
  value2: random,
}))

describe("order of a query by selected fields", () => {
  it("reads the rows of a page from a derived source with a projection of each of several fields of one expression", () => {
    const page = randoms.orderBy("value1", "value2", "value1", "id").limit(1)
    const rows =
      'SELECT max("subquery"."value") AS "max" FROM (SELECT "form_field"."id" AS "value", random() AS "$order1"'

    expect(compile(page.max("id"))).toBe(
      `${rows}, random() AS "$order2" FROM "form_field" AS "form_field" ORDER BY 2, 3, 2, 1 LIMIT $1) AS "subquery"`,
    )
    // Without the first field, its name stands for the expression, which is the value of the other field.
    expect(
      compile(
        page
          .select(field => ({
            value1: field.label,
          }))
          .max("id"),
      ),
    ).toBe(`${rows} FROM "form_field" AS "form_field" ORDER BY 2, 2, 2, 1 LIMIT $1) AS "subquery"`)
  })

  it("reads one projection for the argument and a sort key of a field that holds a query, also when orderBy follows the aggregate", () => {
    let optionCount: TypedExpression<number> | undefined
    const query = schema.field.select(field => ({
      options: (optionCount = field.options.count().expr()),
    }))
    const page = query.limit(1)

    for (const aggregate of [
      page.orderBy(() => optionCount!).max(() => optionCount!),
      page.max(() => optionCount!).orderBy(() => optionCount!),
    ]) {
      expect(compile(aggregate)).toBe(
        'SELECT max("subquery"."value") AS "max" FROM (SELECT (SELECT count(*) AS "count" FROM "field_option" AS "field_option" WHERE "field_option"."fieldId" = "form_field"."id") AS "value" FROM "form_field" AS "form_field" ORDER BY 1 LIMIT $1) AS "subquery"',
      )
    }
  })
})

describe("query of groups", () => {
  it("reads the groups of an aggregate method from a derived source, also with a limit, an order, and a fallback", () => {
    const groups = schema.field.groupBy("formId").having(() => count().gt(1))

    expect(compile(groups.count())).toBe(
      'SELECT count(*) AS "count" FROM (SELECT FROM "form_field" AS "form_field" GROUP BY "form_field"."formId" HAVING count(*) > $1) AS "subquery"',
    )
    expect(compile(groups.max(field => sum(field.id)))).toBe(
      'SELECT max("subquery"."value") AS "max" FROM (SELECT sum("form_field"."id") AS "value" FROM "form_field" AS "form_field" GROUP BY "form_field"."formId" HAVING count(*) > $1) AS "subquery"',
    )
    expect(
      compile(
        groups
          .orderBy("formId")
          .limit(2)
          .max(field => sum(field.id))
          .coalesce(0),
      ),
    ).toBe(
      'SELECT coalesce(max("subquery"."value"), $1) AS "max" FROM (SELECT sum("form_field"."id") AS "value", "form_field"."formId" AS "$order1" FROM "form_field" AS "form_field" GROUP BY 2 HAVING count(*) > $2 ORDER BY 2 LIMIT $3) AS "subquery"',
    )
  })

  it("selects the keys that are selected fields and groups by their positions, also in exists", () => {
    // PostgreSQL merges the equal texts of expressions built apart, as it does those of one expression.
    const equalRandoms = schema.field.select(() => ({
      value1: random,
      value2: sql(t.doublePrecision)`random()`,
    }))
    const rows =
      'SELECT random() AS "$group2", random() AS "$group3" FROM "form_field" AS "form_field" GROUP BY "form_field"."formId", 1, 2, 1'

    for (const query of [randoms, equalRandoms]) {
      const groups = query
        .groupBy("formId")
        .groupBy((_field, { value1, value2 }) => [value1, value2, value1])

      expect(compile(groups.count())).toBe(
        `SELECT count(*) AS "count" FROM (${rows}) AS "subquery"`,
      )
      expect(compile(groups.exists())).toBe(`SELECT EXISTS (${rows}) AS "exists"`)
    }
  })

  it("aggregates the expression of several keys by the first of them, unless the first field of the expression is a key", () => {
    const next = sql(t.integer)`${1}::integer`
    const query = schema.field.select(() => ({
      value1: next,
      value2: next,
      value3: next,
    }))

    expect(
      compile(query.groupBy((_field, { value2, value3 }) => [value2, value3]).max(() => next)),
    ).toBe(
      'SELECT max("subquery"."value") AS "max" FROM (SELECT $1::integer AS "value", $2::integer AS "$group2" FROM "form_field" AS "form_field" GROUP BY 1, 2) AS "subquery"',
    )
    expect(
      compile(query.groupBy((_field, { value1, value3 }) => [value3, value1]).max(() => next)),
    ).toBe(
      'SELECT max("subquery"."value") AS "max" FROM (SELECT $1::integer AS "value", $2::integer AS "$group1" FROM "form_field" AS "form_field" GROUP BY 2, 1) AS "subquery"',
    )
  })

  it("reads one projection for a key, a sort key, and the argument of a field that holds a query", () => {
    let optionCount: TypedExpression<number> | undefined
    const groups = schema.field
      .select(field => ({
        options: (optionCount = field.options.count().expr()),
      }))
      .groupBy((_field, selected) => selected.options)
      .orderBy("options")
      .limit(3)
    const options =
      '(SELECT count(*) AS "count" FROM "field_option" AS "field_option" WHERE "field_option"."fieldId" = "form_field"."id")'

    expect(compile(groups.max(() => optionCount!))).toBe(
      `SELECT max("subquery"."value") AS "max" FROM (SELECT ${options} AS "value" FROM "form_field" AS "form_field" GROUP BY 1 ORDER BY 1 LIMIT $1) AS "subquery"`,
    )
    expect(compile(groups.max(() => count()))).toBe(
      `SELECT max("subquery"."value") AS "max" FROM (SELECT count(*) AS "value", ${options} AS "$group1" FROM "form_field" AS "form_field" GROUP BY 2 ORDER BY 2 LIMIT $1) AS "subquery"`,
    )
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE TABLE form (id integer);
      INSERT INTO form SELECT generate_series(1, 20);
      CREATE TABLE form_field (id integer, "formId" integer, label text);
      INSERT INTO form_field VALUES (1, 1, 'Name'), (2, 1, 'Email'), (3, 2, 'Name'), (4, 3, 'Name');
      CREATE SEQUENCE number_sequence;
      CREATE FUNCTION draw(id integer) RETURNS integer LANGUAGE sql VOLATILE AS
        'SELECT CASE WHEN number % 2 = 0 THEN id ELSE 0 END FROM nextval(''number_sequence'') AS number';
    `),
  )

  const db = bindSchema(forms, database)

  const amount = declareTable("amount", {
    big: t.bigint,
    exact: t.numeric,
  })

  const amountDb = bindSchema(defineSchema({ amount }), database)

  it("counts the rows that the filters choose, also of a page", async () => {
    const counts = await testTransaction(async () => [
      await db.form.count(),
      await db.form.where(form => form.id.gt(15)).count(),
      await db.form.limit(5).offset(18).count(),
      await db.form
        .where(form => form.id.gt(15))
        .limit(3)
        .count(),
    ])

    expect(counts).toEqual([20, 5, 2, 3])
  })

  it("aggregates the values that the filters choose, also of a page in the order of the query", async () => {
    const text = (form: { id: AnyExpression<number> }) => sql(t.text)`${form.id}::text`
    const missing = db.form.where(form => form.id.gt(20))
    const aggregates = await testTransaction(
      async () =>
        await db.$select({
          min: db.form.min("id"),
          max: db.form.where(form => form.id.lt(15)).max("id"),
          sum: db.form.sum("id"),
          average: db.form.avg("id"),
          lastSum: db.form.orderBy({ id: "desc" }).limit(3).sum("id"),
          firstSum: db.form.orderBy("id").limit(3).sum("id"),
          every: db.form.every(form => form.id.gt(1)),
          some: db.form.some(form => form.id.gt(19)),
          remainders: db.form.countDistinct(form => sql(t.integer)`${form.id} % 3`),
          ids: db.form
            .where(form => form.id.lte(3))
            .orderBy({ id: "desc" })
            .stringAgg(text, ","),
          lastIds: db.form.orderBy({ id: "desc" }).limit(3).stringAgg(text, ","),
          missingMax: missing.max("id"),
          missingSum: missing.sum("id"),
          missingCount: missing.count("id"),
          missingSumOrZero: missing.sum("id").coalesce(0),
          pageCountOrZero: db.form.limit(2).count().coalesce(0),
        }),
    )

    expect(aggregates).toEqual({
      min: 1,
      max: 14,
      sum: 210,
      average: 10.5,
      lastSum: 57,
      firstSum: 6,
      every: false,
      some: true,
      remainders: 3,
      ids: "3,2,1",
      lastIds: "20,19,18",
      missingMax: null,
      missingSum: null,
      missingCount: 0,
      missingSumOrZero: 0,
      pageCountOrZero: 2,
    })
  })

  it("decodes the sum of bigint and numeric values exactly, also of a fallback, and the average of bigint values by the type of an expression", async () => {
    const aggregates = await testTransaction(async () => {
      await database.script(`
        CREATE TABLE amount (big bigint, exact numeric);
        INSERT INTO amount VALUES (9007199254740993, 1.10), (2, 2.25);
      `)
      const missing = amountDb.amount.where(amount => amount.big.lt(0))
      return await amountDb.$select({
        bigSum: amountDb.amount.sum("big"),
        bigAverage: amountDb.amount.avg(amount => sql(t.doublePrecision)`${amount.big}`),
        exactSum: amountDb.amount.sum("exact"),
        exactAverage: amountDb.amount.avg("exact"),
        missingBigSum: missing.sum("big").coalesce(0),
        missingExactSum: missing.sum("exact").coalesce(0),
      })
    })

    expect(aggregates).toEqual({
      bigSum: 9007199254740995n,
      // The double nearest to the average, 4503599627370497.5.
      bigAverage: 4503599627370498,
      exactSum: "3.35",
      exactAverage: "1.6750000000000000",
      missingBigSum: 0n,
      missingExactSum: "0",
    })
  })

  it("tells apart two fields of one volatile expression, as the query does", async () => {
    // Every second call returns its argument, and the others return 0, so the first field of each row is 0, and the second one is its ID.
    const draws = db.form.select(form => {
      const draw = sql(t.integer)`draw(${form.id})`
      return {
        zero: draw,
        id: draw,
      }
    })
    const groups = draws.groupBy((_form, selected) => [selected.zero, selected.id])
    const page = draws
      .where(form => form.id.lte(3))
      .orderBy((form, selected) => [selected.zero, selected.id, desc(form.id)])
      .limit(1)
    const read = async (query: PromiseLike<unknown>) => {
      await database.script("ALTER SEQUENCE number_sequence RESTART")
      return await query
    }

    const results = await testTransaction(async () => ({
      rows: await read(groups.orderBy((_form, selected) => selected.id).limit(2)),
      count: await read(groups.count()),
      exists: await read(groups.offset(19).exists()),
      first: await read(page.max("id")),
    }))

    expect(results).toEqual({
      rows: [
        { zero: 0, id: 1 },
        { zero: 0, id: 2 },
      ],
      count: 20,
      exists: true,
      first: 1,
    })
  })

  it("aggregates a page of groups sorted by a key that counts related records", async () => {
    const groups = db.form
      .select(form => ({
        fields: form.fields.count(),
      }))
      .groupBy((_form, selected) => selected.fields)
      .orderBy({ fields: "desc" })
      .limit(2)

    const results = await testTransaction(async () => ({
      rows: await groups,
      forms: await groups.sum(() => count()),
    }))

    expect(results).toEqual({ rows: [{ fields: 2 }, { fields: 1 }], forms: 3 })
  })
})
