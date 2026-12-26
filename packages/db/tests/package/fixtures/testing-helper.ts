// Exports values of inferred types from a module that imports only `kern-db/testing`, as a module of shared test helpers does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-db through `kern-db/testing` alone.

import type { TestHelpers } from "kern-db/testing"
import { createSubscriptionRecorder, openTestTransaction, waitForLock } from "kern-db/testing"

/** Handlers of a subscription recorder, whose declaration names the handlers of `listen`; see the file header. */
export const handlers = createSubscriptionRecorder().handlers

/** Reads the driver of the database of the current test, whose declaration names the driver; see the file header. */
export const readCommitTestDriver = (helpers: TestHelpers) => helpers.getCommitTestDriver()

/** Waits for the lock of a job, whose declaration names what executes the statements of the wait; see the file header. */
export const waitForJobLock = (...args: Parameters<typeof waitForLock>) => {
  const [observer] = args
  return { observer, waiting: waitForLock(...args) }
}

/** Opens a test transaction, whose declaration names the database and the isolation level; see the file header. */
export const openFormTransaction = (...args: Parameters<typeof openTestTransaction>) => {
  const [database, options] = args
  return { database, isolation: options?.isolation, transaction: openTestTransaction(...args) }
}
