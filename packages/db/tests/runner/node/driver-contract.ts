// Runs the driver contract with node:test, in PostgreSQL at DATABASE_URL.

import { after, before, describe, it } from "node:test"

import { describeDriverContract } from "kern-db/testing"

import { createPostgresJsContractOptions } from "../../../testing/postgres-js-contract"

describeDriverContract(createPostgresJsContractOptions(process.env.DATABASE_URL!), {
  describe,
  it,
  before,
  after,
})
