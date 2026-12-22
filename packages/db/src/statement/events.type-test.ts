import { describe, expectTypeOf, test } from "bun:test"

import type { StatementEvent } from "./events"

describe("StatementEvent", () => {
  test("tells a failed statement by its error", () => {
    const event = {} as StatementEvent

    if (event.error) {
      expectTypeOf(event.error).toEqualTypeOf<Error>()
      expectTypeOf(event.count).toEqualTypeOf<undefined>()
    } else {
      expectTypeOf(event.command).toEqualTypeOf<string | null>()
      expectTypeOf(event.count).toEqualTypeOf<number | null>()
    }
  })
})
