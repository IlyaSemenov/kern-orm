import {
  declareTable,
  defineSchema,
  defineType,
  many,
  one,
  orderingOperators,
  textOperators,
} from "kern-orm"
import * as t from "kern-orm/types"

/** Custom type for field labels. */
export const labelText = defineType({ sqlType: "text" }).withOperators({
  ...orderingOperators,
  ...textOperators,
})

export const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
  published: t.boolean,
})

export const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
  position: t.integer,
  label: labelText,
})

export const formsSchema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})
