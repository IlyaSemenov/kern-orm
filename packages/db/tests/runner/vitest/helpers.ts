// Test helpers of the Vitest scenario.

import { createTestHelpers } from "kern-db/testing"
import { afterAll, beforeAll } from "vitest"

import { database } from "../recorded-database"

export const { testTransaction, useTestFixture } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
})
