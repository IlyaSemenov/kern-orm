import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { checkChannel } from "./listener"

describe("checkChannel", () => {
  it("accepts a name that needs quoting, and the longest name that no server encoding truncates", () => {
    expect(() => checkChannel('Jobs "ready" queue')).not.toThrow()
    expect(() => checkChannel("j".repeat(63))).not.toThrow()
    // 15 characters other than ASCII take at most 60 bytes in any server encoding.
    expect(() => checkChannel("задания".repeat(2) + "ж")).not.toThrow()
  })

  it("rejects a name that cannot reach PostgreSQL as the same name", () => {
    expect(getThrownError(() => checkChannel(""))).toEqual(
      new TypeError("listen() takes a channel as a non-empty string"),
    )
    expect(getThrownError(() => checkChannel("jobs\0"))).toEqual(
      new TypeError("Cannot listen to a channel whose name contains a NUL character"),
    )
    expect(getThrownError(() => checkChannel("jobs\uD800"))).toEqual(
      new TypeError("Cannot listen to a channel whose name contains an unpaired surrogate"),
    )
    expect(getThrownError(() => checkChannel("j".repeat(64)))).toBeInstanceOf(TypeError)
    // 16 characters other than ASCII may take 64 bytes.
    expect(getThrownError(() => checkChannel("задания".repeat(2) + "жж"))).toBeInstanceOf(TypeError)
  })
})
