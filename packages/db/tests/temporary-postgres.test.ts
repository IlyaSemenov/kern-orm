// Runs `startTemporaryPostgres` in processes of `bun:test`, or of `node:test` under Node.js, that end in different ways, after which nothing of the server may remain.

import { describe, expect, it } from "bun:test"
import { fileURLToPath } from "node:url"

import {
  canStartPostgres,
  processEnds,
  runServerProcess,
} from "@kern-orm/test-harness/temporary-postgres"

import { nodeCommand } from "../testing/runtimes"

const command = process.versions.bun
  ? ["bun", "test", "./temporary-postgres.ts"]
  : [...nodeCommand, "node/temporary-postgres.ts"]

describe.skipIf(!canStartPostgres)("temporary PostgreSQL server of a test run", () => {
  it.concurrent.each(processEnds)(
    "stops and deletes its files when the run %s",
    async (end, outcome) => {
      const servers = await runServerProcess(
        command,
        fileURLToPath(new URL("runner", import.meta.url)),
        end,
        outcome,
      )

      expect(servers).toEqual({ directories: [], running: false })
    },
    60_000,
  )
})
