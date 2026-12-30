import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { checkNameOption, checkOptions } from "./options"

/** Options of a function that runs migrations. */
interface RunOptions {
  count?: number
  schemaName?: string
}

const known = { count: true, schemaName: true } as const

describe("checkOptions", () => {
  it("accepts an empty object and known options, including undefined values", () => {
    const options: RunOptions[] = [{}, { count: 1 }, { count: 1, schemaName: undefined }]

    for (const value of options) {
      expect(() => checkOptions("migrate", value, known)).not.toThrow()
    }
  })

  it.each([
    ["a misspelled key", { schemaname: "app" }, "schemaname"],
    ["a key with an undefined value", { schema: undefined }, "schema"],
    ["a key inherited from Object.prototype", { toString: "app" }, "toString"],
  ])("names %s in the TypeError of an unknown option", (_, options, key) => {
    expect(getThrownError(() => checkOptions("migrate", options as RunOptions, known))).toEqual(
      new TypeError(`migrate has no option "${key}"`),
    )
  })
})

describe("checkNameOption", () => {
  it("accepts a name and undefined", () => {
    expect(() => checkNameOption("schemaName", "app")).not.toThrow()
    expect(() => checkNameOption("schemaName", undefined)).not.toThrow()
  })

  it.each([5, null, ""])("throws TypeError for %p", value => {
    expect(getThrownError(() => checkNameOption("schemaName", value))).toEqual(
      new TypeError("schemaName must be a string that is not empty"),
    )
  })
})
