// Runs `startTemporaryPostgres` in processes that end in different ways, after which nothing of the server may remain.

import { describe, expect, it } from "bun:test"
import { fileURLToPath } from "node:url"

import {
  canStartPostgres,
  processEnds,
  runServerProcess,
} from "@kern-orm/test-harness/temporary-postgres"

describe.skipIf(!canStartPostgres)("temporary PostgreSQL server of a test run", () => {
  it.concurrent.each(processEnds)(
    "stops and deletes its files when the run %s",
    async (end, outcome) => {
      const servers = await runServerProcess(
        ["bun", "test", "./temporary-postgres.ts"],
        fileURLToPath(new URL("runner", import.meta.url)),
        end,
        outcome,
      )

      expect(servers).toEqual({ directories: [], running: false })
    },
    60_000,
  )
})
