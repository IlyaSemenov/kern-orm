import { count, cte, defineExpression, defineHelper } from "kern-orm"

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

/** Checks whether a field label of a form contains the given text, ignoring case. */
export const hasField = defineExpression(formsSchema.form, (form, text: string) =>
  form.fields.where(field => field.label.icontains(text)).exists(),
)

/** Field count by form ID. */
export const fieldTotals = cte(
  formsSchema.field.groupBy("formId").select("formId", () => ({
    total: count(),
  })),
)

/** Joins the field count of a form as `$joined.fieldTotals`. */
export const joinFieldTotals = defineHelper(form, query =>
  query.join({ fieldTotals }, form => form.$joined.fieldTotals.formId.eq(form.id)),
)
