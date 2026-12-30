import type { Driver } from "kern-db"

/** Creates a driver that rejects every statement and connection request, for tests of a call that must fail before it reaches the database. */
export function createRejectingDriver(): Driver {
  const reject = () => Promise.reject(new Error("The test must send no statement"))
  return {
    execute: reject,
    executeScript: reject,
    acquire: reject,
    close: async () => {},
    listen() {
      throw new Error("The test must send no statement")
    },
  }
}
