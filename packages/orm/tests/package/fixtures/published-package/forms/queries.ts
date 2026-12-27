import type { DbOf } from "kern-orm"

import { onlyPublished, selectFormCard } from "./helpers.js"
import { formsSchema } from "./schema.js"

/** Query of any `Db` whose schema includes `formsSchema`. */
export const publishedCards = formsSchema.form.use(onlyPublished).use(selectFormCard).orderBy("id")

/** Returns the card of a form of the `Db` of an application. */
export async function getFormCard(db: DbOf<typeof formsSchema>, id: number) {
  return await db.form.find(id).optional().use(selectFormCard)
}
