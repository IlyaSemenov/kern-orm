import { declareTable, defineSchema, many, one } from "kern-orm"
import * as t from "kern-orm/types"

export const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
  published: t.boolean,
})

export const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
  position: t.integer,
  label: t.text,
})

export const formsSchema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})
