// Reads the pages of a cursor from a driver that answers every statement with the same rows, and prints the parameters of the query of the previous page.

import { paginateByCursor } from "@kern-orm/pagination"
import type { Driver } from "kern-orm"
import { bindSchema, createDatabase, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"

const item = declareTable("item", {
  id: t.integer,
})
const schema = defineSchema({ item })
const reject = (): never => {
  throw new Error("The fixture only executes statements")
}
const driver: Driver = {
  execute: async () => ({
    command: "SELECT",
    count: 2,
    columns: [{ name: "id", type: 23 }],
    rows: [["1"], ["2"]],
  }),
  executeScript: reject,
  acquire: reject,
  listen: reject,
  close: async () => {},
}
const db = bindSchema(schema, createDatabase({ driver }))

const idsQuery = db.item.orderBy("id").pluck("id")
const config = { limit: 1 }
export const firstQuery = paginateByCursor(idsQuery, config)
const secondQuery = paginateByCursor(idsQuery, config, { cursor: (await firstQuery).nextCursor })
const prevQuery = paginateByCursor(idsQuery, config, { cursor: (await secondQuery).prevCursor })
console.log(
  JSON.stringify({
    parameters: prevQuery.toSQL().parameters,
    nestedParameters: db.$select({ prev: prevQuery }).toSQL().parameters,
  }),
)
