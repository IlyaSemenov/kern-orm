// Exports values of inferred types from a module that imports only `kern-db/postgres-js` of kern-db, as a module that connects to the database does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-db through `kern-db/postgres-js` alone.

import { postgresJsConnection, postgresJsDriver } from "kern-db/postgres-js"
import type { TransactionSql } from "postgres"
import postgres from "postgres"

/** Driver, whose declaration names the contract of drivers; see the file header. */
export const driver = postgresJsDriver(postgres())

/** Subscription of the driver, as a module of a worker exports it; see the file header. */
export const subscription = driver.listen("jobs", { onNotification() {} })

/** Methods of the driver, whose declarations name the types of their signatures; see the file header. */
export const { acquire, getNativeParameters, listen } = driver

/** Selects the names of forms, whose declaration names the result of a driver; see the file header. */
export const selectNames = () => driver.execute({ text: "SELECT name FROM form", parameters: [] })

/** Returns the columns of the names of forms, whose declaration names the column of a driver; see the file header. */
export const describeNames = async () => (await selectNames()).columns

/** Returns the rows of the names of forms, whose declaration names `TextValue`; see the file header. */
export const readNames = async () => (await selectNames()).rows

/** Creates the connection of an external transaction; see the file header. */
export const createConnection = (sql: TransactionSql) => postgresJsConnection(sql)
