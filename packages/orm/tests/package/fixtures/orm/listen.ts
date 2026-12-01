// Runs a scenario of `listen-scenario.ts` with the driver of postgres.js or node-postgres that the first argument names.

import { nodePostgresDriver } from "kern-orm/db/node-postgres"
import { postgresJsDriver } from "kern-orm/db/postgres-js"
import { Pool } from "pg"
import postgres from "postgres"

import { getScenarioUrl, runListenScenario } from "./listen-scenario.ts"

const url = getScenarioUrl()
runListenScenario(
  process.argv[2] === "postgres-js"
    ? // Sockets of the pool that do not hold the process, which the listening connection must not take after.
      postgresJsDriver(postgres(url, { unref_sockets: true }))
    : nodePostgresDriver(new Pool({ connectionString: url })),
)
