import { afterAll, beforeAll, describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { Driver, TextValue } from "kern-db"
import { ConnectionError, createStatement, ListenNotSupportedError } from "kern-db"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { describeDriverContract } from "kern-db/testing"
import type { PoolConfig } from "pg"
import { Client, Pool } from "pg"

const { DATABASE_URL } = process.env

/** Creates a pool of the test database. */
function createPool(config?: PoolConfig) {
  return new Pool({ connectionString: DATABASE_URL, ...config })
}

/** Selects the first value of a statement on the pool of `driver`. */
async function selectValue(driver: Driver, text: string, parameters: readonly TextValue[] = []) {
  const { rows } = await driver.execute(createStatement(text, parameters))
  return rows[0]![0]
}

describe.skipIf(!DATABASE_URL)("nodePostgresDriver", () => {
  describeDriverContract(
    {
      createDriver: options => nodePostgresDriver(createPool(options)),
      createDriverWithFailingParsers: () =>
        nodePostgresDriver(
          createPool({
            types: {
              getTypeParser: () => () => {
                throw new Error("parsed")
              },
            },
          }),
        ),
      // Port 1 of the local host refuses connections.
      createUnreachableDriver: () => nodePostgresDriver(new Pool({ host: "127.0.0.1", port: 1 })),
    },
    { describe, it, before: beforeAll, after: afterAll },
  )

  // Runs the statements that terminate the connections of the other drivers.
  const admin = nodePostgresDriver(createPool())
  afterAll(() => admin.close())

  it("rejects a pool with the binary option", async () => {
    // `pg` reads `binary` of a pool, though its types omit it.
    const driver = nodePostgresDriver(createPool({ binary: true } as PoolConfig))
    try {
      await expect(selectValue(driver, "SELECT 1")).rejects.toThrow(
        "nodePostgresDriver requires text results",
      )
    } finally {
      await driver.close()
    }
  })

  it("rejects the next statement of a reserved connection that broke, and replaces the connection", async () => {
    // One pooled connection makes the next statement run on the connection that replaces the lost one.
    const pool = createPool({ max: 1 })
    const { promise: broken, resolve: onBroken } = Promise.withResolvers<void>()
    pool.once("acquire", client => client.once("end", onBroken))
    const driver = nodePostgresDriver(pool)
    try {
      const connection = await driver.acquire()
      const { rows } = await connection.execute(createStatement("SELECT pg_backend_pid()"))
      await selectValue(admin, "SELECT pg_terminate_backend($1)", [rows[0]![0]!])
      // The client emits `error` without a running query, which would terminate the process without a listener.
      await broken

      const error = await connection
        .execute(createStatement("SELECT 1"))
        .catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ConnectionError)
      await connection.release()

      expect(await selectValue(driver, "SELECT 'usable'")).toBe("usable")
    } finally {
      await driver.close()
    }
  })

  it("keeps the connection of a statement on the pool that PostgreSQL rejected", async () => {
    // One pooled connection makes every statement run on the same connection while it stays open.
    const driver = nodePostgresDriver(createPool({ max: 1 }))
    try {
      const pid = await selectValue(driver, "SELECT pg_backend_pid()")
      await expect(selectValue(driver, "SELECT 1/0")).rejects.toThrow("division by zero")

      expect(await selectValue(driver, "SELECT pg_backend_pid()")).toBe(pid)
    } finally {
      await driver.close()
    }
  })

  it("closes the connection of a statement on the pool that timed out in the client", async () => {
    // One pooled connection would make the next statement wait for the running one, were the connection kept.
    const driver = nodePostgresDriver(createPool({ max: 1, query_timeout: 100 }))
    try {
      const pid = await selectValue(driver, "SELECT pg_backend_pid()")
      await expect(selectValue(driver, "SELECT pg_sleep(1)")).rejects.toThrow("Query read timeout")

      expect(await selectValue(driver, "SELECT pg_backend_pid()")).not.toBe(pid)
    } finally {
      await driver.close()
    }
  })

  describe("listen", () => {
    /** Subscribes to a channel of its own and resolves with the first call of a handler: `onListening` or `onError`. */
    function listenOnce(driver: Driver) {
      const { promise, resolve } = Promise.withResolvers<{ listening: true } | { error: unknown }>()
      const subscription = driver.listen(`kern_listen_${crypto.randomUUID().slice(0, 8)}`, {
        onNotification() {},
        onListening: () => resolve({ listening: true }),
        onError: error => resolve({ error }),
      })
      return { first: promise, subscription }
    }

    it("listens on a client of the Client of the pool, with its options and its onConnect hook", async () => {
      const applicationName = `kern_listen_${crypto.randomUUID().slice(0, 8)}`
      const created: unknown[] = []
      // A Client of the application, which the pool creates its clients with.
      class OwnClient extends Client {
        constructor(config: PoolConfig) {
          super(config)
          created.push(this)
        }
      }
      const driver = nodePostgresDriver(
        createPool({
          Client: OwnClient as never,
          application_name: applicationName,
          // Appends to the application name of the options, so that the name tells both apart.
          onConnect: async client => {
            await client.query(
              "SELECT set_config('application_name', current_setting('application_name') || '_hooked', false)",
            )
          },
        } as PoolConfig),
      )
      try {
        const { first } = listenOnce(driver)
        expect(await first).toEqual({ listening: true })

        const query = await selectValue(
          admin,
          "SELECT query FROM pg_stat_activity WHERE application_name = $1",
          [`${applicationName}_hooked`],
        )
        expect(created).toHaveLength(1)
        expect(query).toStartWith("LISTEN")
      } finally {
        await driver.close()
      }
    })

    it("reports a connection that onConnect leaves in a transaction, whose LISTEN would take effect only at its commit", async () => {
      const driver = nodePostgresDriver(
        createPool({
          onConnect: async client => {
            await client.query("BEGIN")
          },
        } as PoolConfig),
      )
      try {
        const { first, subscription } = listenOnce(driver)
        const result = await first
        subscription.close()

        expect(result).toEqual({
          error: new ConnectionError(
            "The onConnect hook of the pool left the listening connection in a transaction",
            { unsent: true },
          ),
        })
      } finally {
        await driver.close()
      }
    })

    it("reports a client that the driver rejects for statements, such as of pg.native, at each attempt without connecting it", async () => {
      let connects = 0
      // A client of the shape of `pg.native`, which the driver tells by its `native`; `pg.native` has no socket of `pg` to close.
      class NativeClient extends Client {
        native = {}
        override connect(): never {
          connects++
          throw new Error("Unexpected connect")
        }
      }
      const driver = nodePostgresDriver(createPool({ Client: NativeClient as never }))
      try {
        const errors: unknown[] = []
        const { promise: retried, resolve: onRetried } = Promise.withResolvers<void>()
        const subscription = driver.listen(`kern_listen_${crypto.randomUUID().slice(0, 8)}`, {
          onNotification() {},
          onError(error) {
            if (errors.push(error) === 2) {
              onRetried()
            }
          },
        })
        await retried
        subscription.close()

        const rejected = new ConnectionError(
          "nodePostgresDriver requires the JavaScript client: create the pool with pg, not pg.native",
          { unsent: true },
        )
        expect(errors).toEqual([rejected, rejected])
        expect(connects).toBe(0)
      } finally {
        await driver.close()
      }
    })

    it.each([
      ["an error", new Error("invalid options")],
      ["a value without a prototype", Object.create(null)],
    ])(
      "reports %s thrown by the Client of the pool as a ConnectionError with unsent, and retries",
      async (_name, thrown) => {
        class ThrowingClient extends Client {
          constructor() {
            super()
            throw thrown
          }
        }
        const driver = nodePostgresDriver(createPool({ Client: ThrowingClient }))
        try {
          const errors: unknown[] = []
          const { promise: retried, resolve: onRetried } = Promise.withResolvers<void>()
          const subscription = driver.listen(`kern_listen_${crypto.randomUUID().slice(0, 8)}`, {
            onNotification() {},
            onError(error) {
              if (errors.push(error) === 2) {
                onRetried()
              }
            },
          })
          await retried
          subscription.close()

          const reported = new ConnectionError("Could not open the listening connection", {
            cause: thrown,
            unsent: true,
          })
          expect(errors).toEqual([reported, reported])
        } finally {
          await driver.close()
        }
      },
    )

    it("throws ListenNotSupportedError from listen for a pool with verify, which takes a client of the pool", async () => {
      const driver = nodePostgresDriver(
        createPool({ verify: (_client, done) => done() } as PoolConfig),
      )
      try {
        expect(getThrownError(() => driver.listen("jobs", { onNotification() {} }))).toEqual(
          new ListenNotSupportedError(
            "Cannot listen with a pool that has verify, which pg calls with a client of the pool",
          ),
        )
      } finally {
        await driver.close()
      }
    })
  })
})
