import type { ComparisonSignature, JsonNull } from "kern-orm"
import { declareTable, defineGenericOperator, jsonNull, param, sql } from "kern-orm"
import * as t from "kern-orm/types"

const sameValue = defineGenericOperator<ComparisonSignature>(
  (self, value) => sql(t.boolean)`${self} = ${param(self, value)}`,
)
const varchar = t.varchar.withOperators({ sameValue })
/** Text and date columns that have distinct application representations of absence. */
export const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: varchar.nullable().transformWithNull({
    decodeNull: () => "",
    encode: (value: string) => (value === "" ? null : value),
  }),
  deadline: t.date
    .nullable()
    .transformWithNull({ encode: (value: string) => (value === "" ? null : value) }),
  slug: varchar.transformWithNull({
    decode: value => (value === "" ? null : value),
    encodeNull: () => "",
  }),
})

/** Application value for absent field settings. */
export const missing = Symbol("missing")
/** Field settings that distinguish SQL NULL from JSON null. */
export const field = declareTable("field", {
  id: t.integer.primaryKey(),
  settings: t.jsonbWithJsonNull
    .of<{ label: string } | JsonNull>()
    .nullable()
    .transformWithNull({
      decodeNull: (): typeof missing => missing,
      decode: value => (value === jsonNull ? null : value),
      encode: (value: { label: string } | typeof missing) => (value === missing ? null : value),
      encodeNull: () => jsonNull,
    }),
})
