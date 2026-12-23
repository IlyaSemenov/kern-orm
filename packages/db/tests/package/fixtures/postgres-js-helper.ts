// Exports a subscription created in a module that imports only `kern-db/postgres-js` of kern-db, as a module of a worker does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-db through `kern-db/postgres-js` alone.

import { postgresJsDriver } from "kern-db/postgres-js"
import postgres from "postgres"

/** Subscription of a driver of postgres.js, whose declaration names the subscription of `listen`; see the file header. */
export const subscription = postgresJsDriver(postgres()).listen("jobs", { onNotification() {} })
