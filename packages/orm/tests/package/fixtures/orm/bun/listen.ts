// Runs a scenario of `listen-scenario.ts` with the Bun SQL driver.

import { bunSqlDriver } from "kern-orm/db/bun-sql"

import { getScenarioUrl, runListenScenario } from "../listen-scenario.ts"

runListenScenario(bunSqlDriver(new Bun.SQL(getScenarioUrl(), { prepare: false })))
