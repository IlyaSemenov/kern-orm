import { describe, expect, it } from "bun:test"

import { defineType, followsSchema, isType } from "../type"

import { array } from "./array"
import { enumOf } from "./enum"
import { text } from "./text"

const status = enumOf("status", ["draft", "open"])

it("takes a name with parentheses, such as a quoted one, as the cast type", () => {
  expect(enumOf('"status(v2)"', ["draft"]).castType).toBe('"status(v2)"')
})

describe("followsSchema", () => {
  it("tells an enum whose name has no PostgreSQL schema from one whose name has it, and from other types", () => {
    expect(followsSchema(status)).toBe(true)
    expect(followsSchema(enumOf('"status.v2"', ["draft"]))).toBe(true)
    expect(followsSchema(enumOf("app.status", ["draft"]))).toBe(false)
    expect(followsSchema(enumOf('"my app"."status"', ["draft"]))).toBe(false)
    expect(followsSchema(text)).toBe(false)
    expect(followsSchema(defineType({ sqlType: "status" }))).toBe(false)
  })

  it("tells an array by its elements", () => {
    expect(followsSchema(array(status))).toBe(true)
    expect(followsSchema(array(text))).toBe(false)
  })

  it("is kept by the types derived from the type and by a copy of its members", () => {
    const copy = { ...status, operators: {} }

    expect(followsSchema(status.of<"draft">().nullable())).toBe(true)
    expect(followsSchema(status.transform({ decode: value => value.length }))).toBe(true)
    expect(followsSchema(status.transformWithNull({ decodeNull: () => "draft" }))).toBe(true)
    expect(isType(copy) && followsSchema(copy)).toBe(true)
    expect(followsSchema(copy.nullable())).toBe(true)
  })
})
