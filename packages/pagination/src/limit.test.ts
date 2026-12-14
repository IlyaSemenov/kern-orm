import { expect, test } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { getLimit } from "./limit"

test("allows a client size only under a configured cap", () => {
  expect(getLimit({ limit: 3 }, 1)).toBe(3)
  expect(getLimit({ limit: 3, maxLimit: 2 })).toBe(2)
  expect(getLimit({ limit: 3, maxLimit: 5 }, 9)).toBe(5)
  expect(getLimit({ limit: 3, maxLimit: 5 }, 1)).toBe(1)
})

test("validates the policy and request independently and reserves space for the extra row", () => {
  for (const limit of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(getThrownError(() => getLimit({ limit }))).toEqual(
      new RangeError("limit must be a positive safe integer"),
    )
    expect(getThrownError(() => getLimit({ limit: 1, maxLimit: limit }))).toEqual(
      new RangeError("maxLimit must be a positive safe integer"),
    )
    expect(getThrownError(() => getLimit({ limit: 1, maxLimit: 2 }, limit))).toEqual(
      new RangeError("Requested limit must be a positive safe integer"),
    )
  }
  expect(getThrownError(() => getLimit({ limit: Number.MAX_SAFE_INTEGER }))).toEqual(
    new RangeError("The page size must leave room for one more row"),
  )
})
