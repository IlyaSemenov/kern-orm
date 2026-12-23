// Test helpers of the node:test scenario.

import { after, before } from "node:test"

import { createTestHelpers } from "kern-db/testing"

import { database } from "../recorded-database"

export const { testTransaction, useTestFixture } = createTestHelpers(database, {
  before,
  after,
})
