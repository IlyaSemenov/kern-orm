import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import {
  checkIdentifierLength,
  cutIdentifier,
  quoteIdentifier,
  truncateIdentifier,
} from "./identifier"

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

describe("truncateIdentifier", () => {
  it("keeps a name of up to 63 bytes and cuts a longer one", () => {
    expect(truncateIdentifier("form")).toBe("form")
    expect(truncateIdentifier("a".repeat(63))).toBe("a".repeat(63))
    expect(truncateIdentifier("a".repeat(64))).toBe("a".repeat(63))
  })

  it("counts the bytes of a character in UTF-8 and never splits it", () => {
    expect(truncateIdentifier("я".repeat(31))).toBe("я".repeat(31))
    expect(truncateIdentifier("я".repeat(32))).toBe("я".repeat(31))
    expect(truncateIdentifier("名".repeat(21))).toBe("名".repeat(21))
    expect(truncateIdentifier("名".repeat(22))).toBe("名".repeat(21))
    expect(truncateIdentifier("😀".repeat(15))).toBe("😀".repeat(15))
    expect(truncateIdentifier("😀".repeat(16))).toBe("😀".repeat(15))
  })
})

describe("checkIdentifierLength", () => {
  it("accepts a name that PostgreSQL keeps whole", () => {
    expect(() => checkIdentifierLength("a table", "a".repeat(63))).not.toThrow()
    expect(() => checkIdentifierLength("a table", "я".repeat(31))).not.toThrow()
  })

  it("rejects a longer name, telling what PostgreSQL would keep of it", () => {
    expect(getThrownError(() => checkIdentifierLength("a table", "a".repeat(64)))).toEqual(
      new Error(
        `Cannot use "${"a".repeat(64)}" as the name of a table: it is longer than 63 bytes in UTF-8, so PostgreSQL would truncate it to "${"a".repeat(63)}"; use a shorter name`,
      ),
    )
  })
})
