import { describe, expect, it } from "bun:test"

import type { Driver } from "kern-db"
import { createStatement } from "kern-db"
import { bunSqlDriver } from "kern-db/bun-sql"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { postgresJsDriver } from "kern-db/postgres-js"
import { Pool } from "pg"
import postgres from "postgres"

const { DATABASE_URL } = process.env

/** Creators of the built-in drivers over a pool of one connection, whose prepared statements the tests read. */
const drivers: [string, () => Driver][] = [
  ["postgresJsDriver", () => postgresJsDriver(postgres(DATABASE_URL!, { max: 1 }))],
  [
    "nodePostgresDriver",
    () => nodePostgresDriver(new Pool({ connectionString: DATABASE_URL, max: 1 })),
  ],
]
if (process.versions.bun) {
  drivers.push([
    "bunSqlDriver",
    () => bunSqlDriver(new Bun.SQL(DATABASE_URL!, { max: 1, prepare: false })),
  ])
}

for (const [name, createDriver] of drivers) {
  describe.skipIf(!DATABASE_URL)(`prepared statements of ${name}`, () => {
    it("prepares no statement under a name, on the pool and on a reserved connection", async () => {
      const driver = createDriver()
      try {
        const statement = createStatement("SELECT $1::integer", ["1"])
        // Each runs twice, since a client may name a statement that runs again.
        await driver.execute(statement)
        await driver.execute(statement)
        const connection = await driver.acquire()
        try {
          await connection.execute(statement)
          await connection.execute(statement)
          const { rows } = await connection.execute(
            createStatement("SELECT name FROM pg_prepared_statements"),
          )

          expect(rows).toEqual([])
        } finally {
          await connection.release()
        }
      } finally {
        await driver.close()
      }
    })
  })
}
