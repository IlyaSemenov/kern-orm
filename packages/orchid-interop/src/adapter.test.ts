import { expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { assertNoTransactionControl } from "./adapter"

test("assertNoTransactionControl rejects only transaction control", () => {
  expect(getThrownError(() => assertNoTransactionControl("COMMIT"))).toEqual(
    new TypeError(
      "The Kern Orchid adapter does not support transaction control statements; use orchid.$transaction or database.transaction",
    ),
  )
  expect(() => assertNoTransactionControl("SELECT 'COMMIT'")).not.toThrow()
})
