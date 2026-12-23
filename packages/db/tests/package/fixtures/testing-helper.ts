// Exports a value derived in a module that imports only `kern-db/testing`, as a module of shared test helpers does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-db through `kern-db/testing` alone.

import type { TestHelpers } from "kern-db/testing"
import { createSubscriptionRecorder } from "kern-db/testing"

/** Handlers of a subscription recorder, whose declaration names the handlers of `listen`; see the file header. */
export const handlers = createSubscriptionRecorder().handlers

/** Reads the driver of the database of the current test, whose declaration names the driver; see the file header. */
export const readCommitTestDriver = (helpers: TestHelpers) => helpers.getCommitTestDriver()
