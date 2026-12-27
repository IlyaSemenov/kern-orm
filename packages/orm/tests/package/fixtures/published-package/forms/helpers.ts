import { defineHelper } from "kern-orm"

import { form, formsSchema } from "./schema.js"

/** Keeps the published forms; it needs no relations, so it takes the forms of any schema. */
export const onlyPublished = defineHelper(form, query => query.where({ published: true }))

/** Selects a form with the titles of its fields, and converts the records of both in code. */
export const selectFormCard = defineHelper(formsSchema.form, query =>
  query
    .select("id", "name", form => ({
      fields: form.fields
        .orderBy("position")
        .select("id", "label")
        .map(({ label, ...row }) => ({ ...row, title: label })),
    }))
    .map(({ name, ...row }) => ({ ...row, title: name, fieldCount: row.fields.length })),
)
