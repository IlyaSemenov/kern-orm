import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { bigint, doublePrecision, integer, numeric, real, smallint } from "./numeric"

describe.each([
  ["smallint", smallint],
  ["integer", integer],
  ["real", real],
  ["double precision", doublePrecision],
])("%s", (sqlType, type) => {
  it("decodes a number", () => {
    expect(type.decode("42")).toBe(42)
    expect(type.decode("-7")).toBe(-7)
    expect(type.decode("0")).toBe(0)
    // Integer types also decode fractional results from `avg`.
    expect(type.decode("1.5")).toBe(1.5)
  })

  it("rejects text that is not a number", () => {
    for (const text of ["Alice", "t", "2030-01-01", "{1,2}", "nan", "", "  "]) {
      expect(getThrownError(() => type.decode(text))).toEqual(
        new Error(`Unsupported ${sqlType} value "${text}"`),
      )
    }
  })
})

it("rejects NaN as an integer", () => {
  for (const type of [smallint, integer]) {
    expect(getThrownError(() => type.decode("NaN"))).toEqual(
      new Error(`Unsupported ${type.sqlType} value "NaN"`),
    )
  }
})

it("decodes NaN and infinite values of floating-point types", () => {
  for (const type of [real, doublePrecision]) {
    expect(type.decode("NaN")).toBe(Number.NaN)
    expect(type.decode("Infinity")).toBe(Number.POSITIVE_INFINITY)
    expect(type.decode("-Infinity")).toBe(Number.NEGATIVE_INFINITY)
  }
})

it("rejects text that is not a bigint", () => {
  expect(bigint.decode("0")).toBe(0n)
  for (const text of ["", "  "]) {
    expect(getThrownError(() => bigint.decode(text))).toEqual(
      new Error(`Unsupported bigint value "${text}"`),
    )
  }
  expect(() => bigint.decode("Alice")).toThrow(SyntaxError)
})

it("formats the precision and the optional scale of numeric in its SQL type and not in its cast type", () => {
  expect(numeric.with(10, 2).sqlType).toBe("numeric(10,2)")
  expect(numeric.with(10).sqlType).toBe("numeric(10)")
  expect(numeric.with(10, 2).castType).toBe("numeric")
})
