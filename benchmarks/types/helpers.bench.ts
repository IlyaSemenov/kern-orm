// Instantiations that a query with a chain of helpers adds to a consumer that already runs queries with a helper.
// The chains together tell the cost of each further helper of a chain.
// They have a file of their own, since their helpers warm up the queries of `queries.bench.ts`.

import { bench } from "@ark/attest"
import { defineHelper } from "kern-orm"

import { formsSchema, tenantDb } from "./fixture.ts"

// Each selects related records with a field computed in code.
const withLabels = defineHelper(formsSchema.form, form =>
  form.select(columns => ({
    labels: columns.fields.select("label").map(row => ({ ...row, length: row.label.length })),
  })),
)
const withPlaces = defineHelper(formsSchema.form, form =>
  form.select(columns => ({
    places: columns.fields.select("position").map(row => ({ ...row, place: row.position + 1 })),
  })),
)
const withFields = defineHelper(formsSchema.form, form =>
  form.select(columns => ({
    fields: columns.fields.select("id", "label").map(row => ({ ...row, title: row.label })),
  })),
)

// Also computes a field of the form, so it comes last: a query takes no `select` after `map`.
const withPartCount = defineHelper(formsSchema.form, form =>
  form
    .select(columns => ({
      parts: columns.fields.select("id", "position").map(row => ({ ...row, part: row.id })),
    }))
    .map(row => ({ ...row, partCount: row.parts.length })),
)

const withForm = defineHelper(formsSchema.field, field =>
  field
    .select(columns => ({
      form: columns.form.select("name").map(row => ({ ...row, title: row.name })),
    }))
    .map(row => ({ ...row, formTitle: row.form.title })),
)

bench.baseline(async () => {
  await tenantDb.field.select("id").use(withForm)
})

bench("chain of two helpers of relations and map", async () => {
  await tenantDb.form.select("id").use(withLabels).use(withPartCount)
}).types([5145, "instantiations"])

bench("chain of three helpers of relations and map", async () => {
  await tenantDb.form.select("id").use(withLabels).use(withPlaces).use(withPartCount)
}).types([6587, "instantiations"])

bench("chain of four helpers of relations and map", async () => {
  await tenantDb.form
    .select("id")
    .use(withLabels)
    .use(withPlaces)
    .use(withFields)
    .use(withPartCount)
}).types([8103, "instantiations"])
