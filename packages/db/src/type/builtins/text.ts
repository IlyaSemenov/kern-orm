import { defineBuiltinType, defineTextType } from "../type"
import { formatTypeName } from "../type-name"

/** Variable-length string without a limit. */
export const text = /* @__PURE__ */ defineBuiltinType("text")

/** Variable-length string; `varchar.with(length)` limits its length. */
export const varchar = /* @__PURE__ */ defineBuiltinType("varchar").withParameters(
  (length: number) => formatTypeName("varchar", length),
)

/** Fixed-length string that PostgreSQL pads with spaces; `char` alone has length 1, and `char.with(length)` sets the length. */
export const char = /* @__PURE__ */ defineTextType(
  { sqlType: "char", castType: "bpchar" },
  // The cast to `text` drops the trailing spaces.
  { castToText: value => `textin(bpcharout(${value}))` },
).withParameters((length: number) => formatTypeName("char", length))
