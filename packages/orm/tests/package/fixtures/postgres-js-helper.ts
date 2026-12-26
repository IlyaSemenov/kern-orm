// Exports values of inferred types from a module that imports only `kern-orm/db/postgres-js` of kern-orm, as a module that connects to the database does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through `kern-orm/db/postgres-js` alone.

import { postgresJsConnection, postgresJsDriver } from "kern-orm/db/postgres-js"
import type { TransactionSql } from "postgres"
import postgres from "postgres"

/** Driver, whose declaration names the contract of drivers; see the file header. */
export const driver = postgresJsDriver(postgres())

/** Subscription of the driver, as a module of a worker exports it; see the file header. */
export const subscription = driver.listen("jobs", { onNotification() {} })

/** Creates the connection of an external transaction; see the file header. */
export const createConnection = (sql: TransactionSql) => postgresJsConnection(sql)
