// Drivers of postgres.js for the driver contract, which each supported test runner runs.

import { postgresJsDriver } from "kern-db/postgres-js"
import type { DriverContractOptions } from "kern-db/testing"
import postgres from "postgres"

/** Creates the options of the driver contract for postgres.js in the database of `url`. */
export function createPostgresJsContractOptions(url: string): DriverContractOptions {
  return {
    createDriver: options => postgresJsDriver(postgres(url, options)),
    createDriverWithFailingParsers: () =>
      postgresJsDriver(
        postgres(url, {
          // postgres.js reads `integer` values with the parsers while it fetches types, which this parser would fail.
          fetch_types: false,
          types: {
            failing: {
              to: 23,
              from: [23],
              serialize: String,
              parse: () => {
                throw new Error("parsed")
              },
            },
          },
        }),
      ),
    // Port 1 of the local host refuses connections.
    createUnreachableDriver: () => postgresJsDriver(postgres({ host: "127.0.0.1", port: 1 })),
  }
}
