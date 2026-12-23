// Test helpers of the Vitest scenario in PostgreSQL.

import { createTestHelpers } from "kern-db/testing"
import { afterAll, beforeAll } from "vitest"

import { database } from "../../postgres"

export const { testTransaction, useTestFixture } = createTestHelpers(database, {
  before: beforeAll,
  after: afterAll,
})
