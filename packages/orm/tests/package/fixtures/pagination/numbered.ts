import { paginateByPage } from "@kern-orm/pagination"
import { declareTable, from } from "kern-orm"
import * as t from "kern-orm/types"

const item = declareTable("item", {
  id: t.integer,
})
export const pageQuery = paginateByPage(from(item).orderBy("id").pluck("id"), { limit: 20 })
