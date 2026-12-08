// Moves a record with `@kern-orm/reorder` in a function whose declaration the package test emits, as a module of a consumer does.

import { reorder } from "@kern-orm/reorder"
import type { DbOf } from "kern-orm"
import { declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"

const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  position: t.integer,
})

const schema = defineSchema({ field })

/** Moves field `fieldId` of form `formId` to `index`. */
export function moveField(db: DbOf<typeof schema>, formId: string, fieldId: string, index: number) {
  return reorder(db.field.where({ formId }), { id: fieldId, column: "position", index })
}
