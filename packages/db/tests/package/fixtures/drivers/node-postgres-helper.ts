// Exports values of inferred types from a module that imports only `kern-db/node-postgres` of kern-db, as a module that connects to the database does.
// The package test emits its declarations in a program of its own, where they name the types of kern-db through `kern-db/node-postgres` alone.

import { nodePostgresDriver } from "kern-db/node-postgres"
import { Pool } from "pg"

/** Driver, whose declaration names the contract of drivers; see the file header. */
export const driver = nodePostgresDriver(new Pool())

/** Subscription of the driver, as a module of a worker exports it; see the file header. */
export const subscription = driver.listen("jobs", { onNotification() {} })
