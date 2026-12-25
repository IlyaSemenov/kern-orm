import { expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { count, max } from "../../expression/aggregates"
import { caseWhen, coalesce, greatest, least } from "../../expression/functions"
import { sql } from "../../expression/sql"
import { defineSchema } from "../../schema/schema"
import { declareSequence } from "../../schema/sequence"
import { declareTable } from "../../table/table"
import * as t from "../../types"
import { cte } from "../cte"
import { from } from "../select"

import { requireOrderedRows } from "./ordered-rows"

test("requires an ordered list without a slice, lock or possible ungrouped aggregate", () => {
  const itemsQuery = from(
    declareTable("item", {
      id: t.integer,
    }),
  )
  const sortedQuery = itemsQuery.orderBy("id")
  expect(sortedQuery.use(requireOrderedRows)).toBe(sortedQuery)
  const countsQuery = sortedQuery.select(() => ({
    total: count(),
  }))
  const groupedQuery = countsQuery.groupBy("id")
  expect(requireOrderedRows(groupedQuery)).toBe(groupedQuery)
  expect(getThrownError(() => requireOrderedRows(itemsQuery))).toEqual(
    new Error("Expected an ordered query of many rows"),
  )
  for (const query of [sortedQuery.limit(0), sortedQuery.offset(0), sortedQuery.forUpdate()]) {
    expect(getThrownError(() => requireOrderedRows(query))).toEqual(
      new Error("Expected a query without limit, offset or a row lock"),
    )
  }
  for (const query of [countsQuery, sortedQuery.pluck(() => sql(t.integer)`count(*)`)]) {
    expect(getThrownError(() => requireOrderedRows(query))).toEqual(
      new Error("The query may aggregate its rows without groupBy"),
    )
  }
})

test("accepts scalar expressions in the order and selection but checks their operands", () => {
  const schema = defineSchema({
    form: declareTable("form", {
      id: t.integer,
      name: t.text,
    }),
    formNumber: declareSequence("form_number"),
  })
  const formsQuery = schema.form.orderBy(form => [form.name.lower(), form.id])
  const fieldsQuery = formsQuery.select(form => ({
    name: coalesce(form.name.trim(), "Untitled"),
    length: greatest(least(form.name.length(), 50), 1),
    label: caseWhen(t.text, [[form.id.eq(1), "First"]], form.name),
    number: schema.formNumber.currval(),
  }))
  expect(requireOrderedRows(fieldsQuery)).toBe(fieldsQuery)
  const namesQuery = formsQuery.pluck("name").coalesce("Untitled")
  expect(requireOrderedRows(namesQuery)).toBe(namesQuery)
  for (const query of [
    formsQuery.pluck(() => coalesce(count(), 0)),
    formsQuery.pluck(() => sql(t.text)`max(name)`.lower()),
    formsQuery.orderBy(() => caseWhen(t.integer, [[count().gt(1), 1]], 0)),
  ]) {
    expect(getThrownError(() => requireOrderedRows(query))).toEqual(
      new Error("The query may aggregate its rows without groupBy"),
    )
  }
})

test("accepts a SQL fragment of a nested query that reads only the columns of that query", () => {
  const schema = defineSchema({
    form: declareTable("form", {
      id: t.integer,
    }),
    field: declareTable("field", {
      position: t.integer,
    }),
  })
  const query = schema.form.orderBy("id").select(() => ({
    position: schema.field.take().get(field => sql(t.integer)`abs(${field.position})`),
  }))

  expect(requireOrderedRows(query)).toBe(query)
})

test("accepts an aggregate of a query in the rows of cte, which see no row of the outer query", () => {
  const schema = defineSchema({
    form: declareTable("form", {
      id: t.integer,
    }),
    field: declareTable("field", {
      position: t.integer,
    }),
  })
  const peaks = cte(
    schema.form.select(() => ({
      peak: max(schema.field.count().expr()),
    })),
  )
  const query = schema.form.orderBy("id").select(() => ({
    peak: from(peaks).max("peak"),
  }))

  expect(requireOrderedRows(query)).toBe(query)
})

test("accepts SQL in the join condition of a nested query that reads only its own columns, and rejects SQL that reads a joined column of the outer query", () => {
  const schema = defineSchema({
    form: declareTable("form", {
      id: t.integer,
      published: t.boolean,
    }),
    field: declareTable("field", {
      id: t.integer,
      formId: t.integer,
    }),
  })
  const query = schema.field
    .leftJoin({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
    .orderBy("id")
  const localQuery = query.select(() => ({
    exists: schema.form
      .join(
        { other: schema.form },
        form => sql(t.boolean)`${form.$joined.other.published} AND ${form.published}`,
      )
      .exists(),
  }))
  const outerQuery = query.select(field => ({
    exists: schema.form
      .join({ other: schema.form }, () => sql(t.boolean)`bool_or(${field.$joined.form.published})`)
      .exists(),
  }))

  expect(requireOrderedRows(localQuery)).toBe(localQuery)
  expect(getThrownError(() => requireOrderedRows(outerQuery))).toEqual(
    new Error("The query may aggregate its rows without groupBy"),
  )
})
