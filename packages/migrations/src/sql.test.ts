import { describe, expect, it } from "bun:test"

import { quoteDollar } from "./sql"

describe("quoteDollar", () => {
  it("quotes a body with the first dollar tag that it does not contain", () => {
    expect([quoteDollar(" x "), quoteDollar(" $$ "), quoteDollar(" $$ $_$ ")]).toEqual([
      "$$ x $$",
      "$_$ $$ $_$",
      "$__$ $$ $_$ $__$",
    ])
  })
})
