import { defineBuiltinType } from "../type"

/** IP address with an optional netmask as a string, such as `192.168.0.1`. */
export const inet = /* @__PURE__ */ defineBuiltinType(
  "inet",
  // The cast to `text` always writes the netmask.
  value => `textin(inet_out(${value}))`,
)

/** IP network as a string, such as `10.0.0.0/8`. */
export const cidr = /* @__PURE__ */ defineBuiltinType("cidr")
