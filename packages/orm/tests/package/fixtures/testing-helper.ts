// Exports values of inferred types from a module that imports only `kern-orm/testing`, as a module of shared test helpers does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through the modules that `kern-orm/testing` loads.

import type { TestHelpers } from "kern-orm/testing"
import { createSubscriptionRecorder, findSchemaMismatches } from "kern-orm/testing"

/** Handlers of a subscription recorder, whose declaration names the handlers of `listen`; see the file header. */
export const handlers = createSubscriptionRecorder().handlers

/** Reads the driver of the database of the current test, whose declaration names the driver; see the file header. */
export const readCommitTestDriver = (helpers: TestHelpers) => helpers.getCommitTestDriver()

/** Finds the mismatches of a `Db`, whose declaration names the `Db`; see the file header. */
export const checkSchema = (...args: Parameters<typeof findSchemaMismatches>) => {
  const [db] = args
  return { db, mismatches: findSchemaMismatches(...args) }
}
