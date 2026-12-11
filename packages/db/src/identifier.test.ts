import { describe, expect, it } from "bun:test"

import { cutIdentifier, quoteIdentifier } from "./identifier"

describe("quoteIdentifier", () => {
  it("keeps the case and the characters of a name", () => {
    expect(quoteIdentifier("userId")).toBe('"userId"')
    expect(quoteIdentifier("app.v2")).toBe('"app.v2"')
    expect(quoteIdentifier("имя")).toBe('"имя"')
  })

  it("doubles every quote", () => {
    expect(quoteIdentifier('"')).toBe('""""')
    expect(quoteIdentifier('my "form"')).toBe('"my ""form"""')
    expect(quoteIdentifier('a""b')).toBe('"a""""b"')
  })
})

describe("cutIdentifier", () => {
  it("keeps a name that fits", () => {
    expect(cutIdentifier("a".repeat(50), 50)).toBe("a".repeat(50))
  })

  it("cuts a longer name", () => {
    expect(cutIdentifier("a".repeat(51), 50)).toBe("a".repeat(50))
  })

  it("counts a character other than ASCII as 4 bytes, the most it takes in a server encoding", () => {
    expect(cutIdentifier("я".repeat(12), 50)).toBe("я".repeat(12))
    expect(cutIdentifier("я".repeat(13), 50)).toBe("я".repeat(12))
  })

  it("never splits a surrogate pair", () => {
    expect(cutIdentifier("😀".repeat(13), 50)).toBe("😀".repeat(12))
  })
})
