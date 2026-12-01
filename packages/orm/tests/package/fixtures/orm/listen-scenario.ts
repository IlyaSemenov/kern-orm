// Scenarios of a subscription of a driver, whose subscription must keep the process running, and whose closing must let the process exit by itself:
// - `notified`: prints `listening` once the subscription takes effect; the parent then commits a notification, whose payload this process prints before it closes the subscription;
// - `retrying`: subscribes on an address that refuses connections, and closes the driver after the second error.

import type { Driver } from "kern-orm"

const [, scenario, channel] = process.argv.slice(2)

/** Returns the URL of the database of the scenario: port 1 of the local host, which refuses connections, for `retrying`. */
export function getScenarioUrl(): string {
  return scenario === "retrying" ? "postgres://kern@127.0.0.1:1/kern" : process.env.DATABASE_URL!
}

/** Runs the scenario of the arguments with `driver`. */
export function runListenScenario(driver: Driver): void {
  if (scenario === "notified") {
    let listened = false
    const subscription = driver.listen(channel!, {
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
    return
  }
  let errors = 0
  driver.listen(channel!, {
    onNotification() {},
    onError() {
      if (++errors === 2) {
        void driver.close().then(() => console.log("closed"))
      }
    },
  })
}
