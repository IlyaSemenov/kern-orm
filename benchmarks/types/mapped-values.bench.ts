import { bench } from "@ark/attest"
import { declareTable, from } from "kern-orm"
import * as t from "kern-orm/types"

const plain = declareTable("plain", {
  name: t.varchar.nullable(),
  alias: t.varchar,
})
const mapped = declareTable("mapped", {
  name: t.varchar.nullable().transformWithNull({
    decodeNull: () => "",
    encode: (value: string) => (value === "" ? null : value),
  }),
  alias: t.varchar.transformWithNull({
    decode: value => (value === "" ? null : value),
    encodeNull: () => "",
  }),
})

bench.baseline(() => {
  from(plain).where({ alias: "name" }).get("name")
  from(mapped).where({ alias: "name" }).get("name")
})

bench("filter and comparison of ordinary varchar columns", () => {
  return from(plain)
    .where({ name: null })
    .get(p => p.alias.eq(""))
}).types([685, "instantiations"])

bench("filter and comparison of mapped varchar columns", () => {
  return from(mapped)
    .where({ name: "" })
    .get(p => p.alias.eq(null))
}).types([724, "instantiations"])
