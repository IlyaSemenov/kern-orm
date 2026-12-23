// Test file run by temporary-postgres.test.ts with node:test: it starts a temporary PostgreSQL server and ends in the way that END names.

import assert from "node:assert/strict"
import { test } from "node:test"

import { startTemporaryPostgres } from "kern-db/testing"
import postgres from "postgres"

// The server programs of some scenarios kill this process while they run.
process.env.TEST_PID = String(process.pid)
const server = await startTemporaryPostgres({ binDir: process.env.BIN_DIR })

test("uses the server", async () => {
  const sql = postgres(server.getUrl())
  const [row] = await sql`SELECT 1 AS value`
  assert.equal(row?.value, 1)
  // The open connection would keep the process running, unlike the server.
  await sql.end()
  console.log("The server works")

  switch (process.env.END) {
    case "fails":
      throw new Error("The test fails")
    case "is interrupted":
      // Ctrl-C signals the process group.
      process.kill(-process.pid, "SIGINT")
      return new Promise(resolve => setTimeout(resolve, 10_000))
    case "is killed":
      process.kill(process.pid, "SIGKILL")
  }
})
