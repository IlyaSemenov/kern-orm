import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { identifier, literal, sql } from "kern-db"

import { isSqlInput, quoteDollar, toSqlText } from "./sql"

describe("quoteDollar", () => {
  it("quotes a body with the first dollar tag that it does not contain", () => {
    expect([quoteDollar(" x "), quoteDollar(" $$ "), quoteDollar(" $$ $_$ ")]).toEqual([
      "$$ x $$",
      "$_$ $$ $_$",
      "$__$ $$ $_$ $__$",
    ])
  })
})

describe("toSqlText", () => {
  it("keeps a string and renders a fragment", () => {
    expect([
      toSqlText("text NOT NULL"),
      toSqlText(sql`CHECK (${identifier("order")} > ${literal(0)})`),
    ]).toEqual(["text NOT NULL", 'CHECK ("order" > 0)'])
  })

  it("throws for a value other than a string or a fragment, also the strings of a template", () => {
    const templateStrings = Object.assign(["abc"], { raw: ["abc"] })

    expect(getThrownError(() => toSqlText(templateStrings as never))).toEqual(
      new TypeError(
        "Expected SQL as a string or a SQL fragment of the kern-db that kern-migrations imports",
      ),
    )
  })

  it("throws for a fragment with a parameter", () => {
    expect(getThrownError(() => toSqlText(sql`DEFAULT ${"Acme"}`))).toEqual(
      new Error(
        "SQL text has no parameters, also in nested fragments: write a value without a type into it with literal()",
      ),
    )
  })
})

describe("isSqlInput", () => {
  it("tells a string and a fragment from an object of options", () => {
    expect([
      isSqlInput("text"),
      isSqlInput(literal("Acme")),
      isSqlInput({ definition: "text" }),
    ]).toEqual([true, true, false])
  })
})
