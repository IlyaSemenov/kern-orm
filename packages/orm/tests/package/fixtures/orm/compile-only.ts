// Compiles a query without executing it, using one built-in type.

import { declareTable, from } from "kern-orm"
import { text } from "kern-orm/types"

const form = declareTable("form", {
  name: text,
})

const { text: sqlText, parameters } = from(form)
  .where({ name: "Survey" })
  .orderBy("name")
  .select("name")
  .toSQL()
console.log(JSON.stringify({ text: sqlText, parameters }))
