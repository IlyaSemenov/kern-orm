import { describe, expect, it } from "bun:test"
import { AssertionError } from "node:assert"

import { getRejection } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"

import type { Driver } from "../driver"

import { describeDriverContract } from "./driver-contract"

/** Declares the contract for the drivers of `createDriver` with `listens: false`, and returns the tests declared in its group of notifications, also in groups inside it, without running them. */
function declareNotificationTests(createDriver: () => Driver) {
  const tests: (() => Promise<void>)[] = []
  const groups: string[] = []
  describeDriverContract(
    {
      createDriver,
      createDriverWithFailingParsers: createDriver,
      createUnreachableDriver: createDriver,
      listens: false,
    },
    {
      describe(name, body) {
        groups.push(name)
        body()
        groups.pop()
      },
      it(_name, test) {
        if (groups.includes("notifications")) {
          tests.push(test)
        }
      },
      async before() {},
      async after() {},
    },
  )
  return tests
}

/** Runs the only notification test of the contract with `listens: false` for the drivers of `createDriver`. */
function runListenCheck(createDriver: () => Driver): Promise<void> {
  const tests = declareNotificationTests(createDriver)
  expect(tests).toHaveLength(1)
  return tests[0]!()
}

describe("describeDriverContract with listens: false", () => {
  it("declares one test of notifications, which a driver whose listen throws ListenNotSupportedError passes", async () => {
    await runListenCheck(() => createRecordingDriver().driver)
  })

  it("fails a driver whose listen throws another error or is missing", async () => {
    const throwing = () => ({
      ...createRecordingDriver().driver,
      listen(): never {
        throw new TypeError("not supported")
      },
    })
    const missing = () => ({ ...createRecordingDriver().driver, listen: undefined }) as never

    expect(await getRejection(runListenCheck(throwing))).toBeInstanceOf(AssertionError)
    expect(await getRejection(runListenCheck(missing))).toBeInstanceOf(AssertionError)
  })
})
