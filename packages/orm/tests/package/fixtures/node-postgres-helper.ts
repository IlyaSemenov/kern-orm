// Exports values of inferred types from a module that imports only `kern-orm/db/node-postgres` of kern-orm, as a module that connects to the database does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through `kern-orm/db/node-postgres` alone.

import { nodePostgresDriver } from "kern-orm/db/node-postgres"
import { Pool } from "pg"

/** Driver, whose declaration names the contract of drivers; see the file header. */
export const driver = nodePostgresDriver(new Pool())

/** Subscription of the driver, as a module of a worker exports it; see the file header. */
export const subscription = driver.listen("jobs", { onNotification() {} })
