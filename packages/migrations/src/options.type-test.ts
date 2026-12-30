import { describe, test } from "bun:test"

import { checkOptions } from "./options"

/** Options of a function that runs migrations. */
interface RunOptions {
  count?: number
  schemaName?: string
}

declare const options: RunOptions

describe("checkOptions", () => {
  test("accepts a literal that lists every option", () => {
    checkOptions("migrate", options, { count: true, schemaName: true })
  })

  test("rejects a literal with a missing or an extra option", () => {
    // @ts-expect-error -- schemaName is missing.
    checkOptions("migrate", options, { count: true })
    // @ts-expect-error -- schema is not an option.
    checkOptions("migrate", options, { count: true, schemaName: true, schema: true })
  })
})
