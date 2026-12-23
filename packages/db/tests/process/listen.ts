// Process run by listen.test.ts, whose arguments name a driver, a scenario of its subscription, and a channel:
// - `notified`: prints `listening` once the subscription takes effect; the parent then commits a notification, whose payload this process prints before it closes the subscription;
// - `retrying`: subscribes on an address that refuses connections, and closes the driver after the second error.

import type { Driver } from "kern-db"
import { bunSqlDriver } from "kern-db/bun-sql"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { postgresJsDriver } from "kern-db/postgres-js"
import { Pool } from "pg"
import postgres from "postgres"

const [driverName, scenario, channel] = process.argv.slice(2) as [string, string, string]

/** Creates the driver that `driverName` names over the server of `url`. */
function createDriver(url: string): Driver {
  switch (driverName) {
    case "postgresJsDriver":
      // The listening connection must hold the process even when the sockets of the pool do not.
      return postgresJsDriver(postgres(url, { unref_sockets: true }))
    case "nodePostgresDriver":
      return nodePostgresDriver(new Pool({ connectionString: url }))
    case "bunSqlDriver":
      return bunSqlDriver(new Bun.SQL(url, { prepare: false }))
    default:
      throw new Error(`Unknown driver ${driverName}`)
  }
}

if (scenario === "notified") {
  let listened = false
  const subscription = createDriver(process.env.DATABASE_URL!).listen(channel, {
    onListening() {
      if (!listened) {
        listened = true
        console.log("listening")
      }
    },
    onNotification(payload) {
      console.log(JSON.stringify(payload))
      subscription.close()
    },
    onError: error => console.error(error),
  })
} else {
  // Port 1 of the local host refuses connections.
  const driver = createDriver("postgres://kern@127.0.0.1:1/kern")
  let errors = 0
  driver.listen(channel, {
    onNotification() {},
    onError() {
      if (++errors === 2) {
        void driver.close().then(() => console.log("closed"))
      }
    },
  })
}
