// Test file run by temporary-postgres.test.ts under `bun test`: it starts a temporary PostgreSQL server and ends in the way that END names.

import { expect, test } from "bun:test"

import { startTemporaryPostgres } from "kern-db/testing"
import postgres from "postgres"

// The server programs of some scenarios kill this process while they run.
process.env.TEST_PID = String(process.pid)
const server = await startTemporaryPostgres({ binDir: process.env.BIN_DIR })

test("uses the server", async () => {
  // The connection stays open, as in a test that fails before it closes its database.
  const sql = postgres(server.getUrl())
  const [row] = await sql`SELECT 1 AS value`
  expect(row?.value).toBe(1)
  console.log("The server works")

  switch (process.env.END) {
    case "fails":
      throw new Error("The test fails")
    case "is interrupted":
      // Ctrl-C signals the process group.
      process.kill(-process.pid, "SIGINT")
      return Bun.sleep(10_000)
    case "is killed":
      process.kill(process.pid, "SIGKILL")
  }
}, 20_000)
