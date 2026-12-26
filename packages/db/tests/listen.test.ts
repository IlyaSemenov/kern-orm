// Notifications of the built-in drivers across failures of the server, which a proxy in front of the server of the tests causes, and of their listening backends, which the tests find by an application name of their own.
// Other tests run a subscription in a process of its own and check that it holds the process until it closes.

import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { spawn } from "node:child_process"
import type { NetConnectOpts, Socket } from "node:net"
import { connect, createServer } from "node:net"
import { fileURLToPath } from "node:url"

import type { Driver } from "kern-db"
import { ConnectionError, createDatabase } from "kern-db"
import { bunSqlDriver } from "kern-db/bun-sql"
import { nodePostgresDriver } from "kern-db/node-postgres"
import { postgresJsDriver } from "kern-db/postgres-js"
import { createSubscriptionRecorder } from "kern-db/testing"
import { Client, Pool } from "pg"
import type { Sql } from "postgres"
import postgres from "postgres"

import { runtimeCommand } from "../testing/runtimes"

const { DATABASE_URL } = process.env

/** Options of a driver of the tests. */
interface DriverOptions {
  /** Application name of its connections, which finds its listening backend. */
  applicationName: string
}

/** Creates a driver of a built-in client over the server of `url`. */
type CreateDriver = (url: string, options: DriverOptions) => Driver

const drivers: [string, CreateDriver][] = [
  [
    "postgresJsDriver",
    (url, { applicationName }) =>
      postgresJsDriver(postgres(url, { connection: { application_name: applicationName } })),
  ],
  [
    "nodePostgresDriver",
    (url, { applicationName }) =>
      nodePostgresDriver(new Pool({ connectionString: url, application_name: applicationName })),
  ],
]
if (process.versions.bun) {
  drivers.push([
    "bunSqlDriver",
    (url, { applicationName }) =>
      bunSqlDriver(
        new Bun.SQL(url, { prepare: false, connection: { application_name: applicationName } }),
      ),
  ])
}

/** Returns a name of its own for a test, of a channel or an application. */
function createUniqueName(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
}

/** Returns the address of the server of `url`: its Unix socket when the `host` parameter is a directory, as PostgreSQL clients read it, or its host and port. */
function getServerAddress(url: string): NetConnectOpts {
  const parsed = new URL(url)
  const port = parsed.port || "5432"
  const host = parsed.searchParams.get("host")
  if (host?.startsWith("/")) {
    return { path: `${host}/.s.PGSQL.${port}` }
  }
  return { host: parsed.hostname, port: Number(port) }
}

/** Creates a message of the PostgreSQL protocol. */
function createMessage(type: string, body: Buffer) {
  const header = Buffer.alloc(5)
  header.write(type)
  header.writeInt32BE(body.length + 4, 1)
  return Buffer.concat([header, body])
}

/** Codes of the requests of TLS and GSS encryption, which a client may send before its startup message. */
const encryptionRequestCodes = new Set([80877103, 80877104])

/**
 * What the proxy does with a new connection:
 *
 * - `forward` passes it to the server;
 * - `reject` answers its startup with `FATAL 57P03`, as a server that is starting up;
 * - `silent` accepts it and never answers.
 */
type ProxyMode = "forward" | "reject" | "silent"

/** Creates a TCP proxy in front of the server of the tests, which counts the connections that it accepts and rejects. */
async function createProxy() {
  const target = getServerAddress(DATABASE_URL!)
  const sockets = new Set<Socket>()
  const counts = { accepted: 0, rejected: 0 }
  let waiters: { check: () => boolean; resolve: () => void }[] = []
  const proxy = {
    mode: "forward" as ProxyMode,
    /** Whether the proxy holds the answers of the server from now on, such as to a statement that the test is about to send. */
    holdAnswers: false,
    counts,
    url: "",
    /** Resolves once `check` holds after a connection was accepted or rejected, or at once. */
    until(check: () => boolean): Promise<void> {
      if (check()) {
        return Promise.resolve()
      }
      const { promise, resolve } = Promise.withResolvers<void>()
      waiters.push({ check, resolve })
      return promise
    },
    /** Breaks every connection through the proxy, as a lost network does. */
    breakConnections() {
      for (const socket of sockets) {
        socket.destroy()
      }
    },
    close() {
      proxy.breakConnections()
      return new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
  function update() {
    waiters = waiters.filter(waiter => {
      if (!waiter.check()) {
        return true
      }
      waiter.resolve()
      return false
    })
  }
  function track(socket: Socket) {
    sockets.add(socket)
    socket.on("error", () => {})
    socket.on("close", () => sockets.delete(socket))
  }
  function reject(client: Socket) {
    client.on("data", chunk => {
      if (chunk.length === 8 && encryptionRequestCodes.has(chunk.readInt32BE(4))) {
        client.write("N")
        return
      }
      client.end(
        createMessage(
          "E",
          Buffer.from("SFATAL\0VFATAL\0C57P03\0Mthe database system is starting up\0\0"),
        ),
      )
      counts.rejected++
      update()
    })
  }
  function forward(client: Socket) {
    const server = connect(target)
    track(server)
    client.on("data", chunk => server.write(chunk))
    server.on("data", chunk => {
      if (!proxy.holdAnswers) {
        client.write(chunk)
      }
    })
    client.on("close", () => server.destroy())
    server.on("close", () => client.destroy())
  }
  const server = createServer(client => {
    track(client)
    counts.accepted++
    update()
    if (proxy.mode === "reject") {
      reject(client)
    } else if (proxy.mode === "forward") {
      forward(client)
    }
  })
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as { port: number }
  const url = new URL(DATABASE_URL!)
  url.hostname = "127.0.0.1"
  url.port = String(port)
  url.searchParams.delete("host")
  proxy.url = url.href
  return proxy
}

/**
 * Runs a scenario of `process/listen.ts` in a process and returns its output and how it ends by itself; one that hangs ends with SIGTERM.
 *
 * `onListening` is called once the process prints that it listens.
 */
async function runListeningProcess(
  driverName: string,
  scenario: "notified" | "retrying",
  channel: string,
  onListening?: () => Promise<void>,
) {
  const [command, ...args] = [
    ...runtimeCommand,
    fileURLToPath(new URL("process/listen.ts", import.meta.url)),
    ...[driverName, scenario, channel],
  ]
  const child = spawn(command!, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 10_000 })
  let stdout = ""
  let stderr = ""
  let notified: Promise<void> | undefined
  let failure: { error: unknown } | undefined
  child.stdout.on("data", chunk => {
    stdout += chunk
    if (stdout.includes("listening\n")) {
      notified ??= onListening?.().catch((error: unknown) => {
        // The process would wait for the notification until its timeout.
        failure = { error }
        child.kill()
      })
    }
  })
  child.stderr.on("data", chunk => (stderr += chunk))
  const ending = await new Promise((resolve, reject) => {
    child.once("error", reject)
    child.once("close", (code, signal) => resolve(signal ?? code))
  })
  await notified
  if (failure) {
    throw failure.error
  }
  return { ending, stdout, stderr }
}

describe.skipIf(!DATABASE_URL)("listen", () => {
  /** Client of the tests that commits notifications and finds the listening backends. */
  let admin: Sql
  beforeAll(() => {
    admin = postgres(DATABASE_URL!, { max: 1 })
  })
  afterAll(() => admin?.end())

  async function notify(channel: string, payload: string) {
    await admin`SELECT pg_notify(${channel}, ${payload})`
  }

  describe.each(drivers)("%s", (name, createDriver) => {
    /** Creates a driver over `url` with an application name of its own. */
    function createListeningDriver(url: string) {
      const applicationName = createUniqueName("kern_listen")
      return { driver: createDriver(url, { applicationName }), applicationName }
    }

    it("listens again after its backend is terminated, sharing one backend among its channels, while statements and transactions run", async () => {
      const { driver, applicationName } = createListeningDriver(DATABASE_URL!)
      const database = createDatabase({ driver })
      try {
        const jobs = createUniqueName("jobs")
        const events = createUniqueName("events")
        const recorder = createSubscriptionRecorder()
        const other = createSubscriptionRecorder()
        driver.listen(jobs, recorder.handlers)
        driver.listen(events, other.handlers)
        await recorder.until(() => recorder.listenings === 1)
        await other.until(() => other.listenings === 1)
        const backends = await admin<{ pid: number }[]>`
          SELECT pid FROM pg_stat_activity WHERE application_name = ${applicationName}
        `
        expect(backends).toHaveLength(1)

        await admin`SELECT pg_terminate_backend(${backends[0]!.pid}, 5000)`
        expect((await database.execute({ text: "SELECT 'pool'", parameters: [] })).rows).toEqual([
          ["pool"],
        ])
        expect(
          await database.transaction(
            async () =>
              (await database.execute({ text: "SELECT 'transaction'", parameters: [] })).rows,
          ),
        ).toEqual([["transaction"]])
        await recorder.until(() => recorder.listenings === 2)
        await other.until(() => other.listenings === 2)
        await notify(jobs, "after")
        await recorder.until(() => recorder.payloads.length === 1)

        expect(recorder.payloads).toEqual(["after"])
      } finally {
        await database.close()
      }
    }, 15_000)

    it("keeps the process running while a subscription listens, and lets it exit once the subscription closes", async () => {
      const channel = createUniqueName("jobs")

      // The process would exit before the notification if its subscription did not hold it, and would not exit after closing it if the listener still did.
      expect(
        await runListeningProcess(name, "notified", channel, () => notify(channel, "ready")),
      ).toEqual({ ending: 0, stdout: 'listening\n"ready"\n', stderr: "" })
    }, 15_000)

    it("lets the process exit once the driver closes while a subscription retries", async () => {
      expect(await runListeningProcess(name, "retrying", createUniqueName("jobs"))).toEqual({
        ending: 0,
        stdout: "closed\n",
        stderr: "",
      })
    }, 15_000)

    describe("through a proxy", () => {
      let proxy: Awaited<ReturnType<typeof createProxy>>
      beforeAll(async () => {
        proxy = await createProxy()
      })
      afterAll(() => proxy?.close())

      it("listens once the server accepts connections after failed first attempts", async () => {
        proxy.mode = "reject"
        const { driver } = createListeningDriver(proxy.url)
        try {
          const channel = createUniqueName("jobs")
          const recorder = createSubscriptionRecorder()
          const rejected = proxy.counts.rejected
          driver.listen(channel, recorder.handlers)
          await proxy.until(() => proxy.counts.rejected > rejected)
          await recorder.until(() => recorder.errors.length > 0)

          proxy.mode = "forward"
          await recorder.until(() => recorder.listenings === 1)
          await notify(channel, "ready")
          await recorder.until(() => recorder.payloads.length === 1)

          expect(recorder.payloads).toEqual(["ready"])
          expect(recorder.errors[0]).toBeInstanceOf(ConnectionError)
        } finally {
          proxy.mode = "forward"
          await driver.close()
        }
      }, 15_000)

      it("listens again after a lost connection whose reconnection failed", async () => {
        proxy.mode = "forward"
        const { driver } = createListeningDriver(proxy.url)
        try {
          const channel = createUniqueName("jobs")
          const recorder = createSubscriptionRecorder()
          driver.listen(channel, recorder.handlers)
          await recorder.until(() => recorder.listenings === 1)

          proxy.mode = "reject"
          const rejected = proxy.counts.rejected
          proxy.breakConnections()
          // The barrier makes the reconnection fail at least once, which postgres.js 4.0 did not recover from in its own `sql.listen`.
          await proxy.until(() => proxy.counts.rejected > rejected)
          proxy.mode = "forward"
          await recorder.until(() => recorder.listenings === 2)
          await notify(channel, "after")
          await recorder.until(() => recorder.payloads.length === 1)

          expect(recorder.payloads).toEqual(["after"])
        } finally {
          proxy.mode = "forward"
          await driver.close()
        }
      }, 15_000)

      it("closes while its first connection attempt waits for a server that never answers", async () => {
        proxy.mode = "silent"
        const { driver } = createListeningDriver(proxy.url)
        try {
          const recorder = createSubscriptionRecorder()
          const accepted = proxy.counts.accepted
          const subscription = driver.listen(createUniqueName("jobs"), recorder.handlers)
          await proxy.until(() => proxy.counts.accepted > accepted)

          subscription.close()
          await driver.close()

          expect([recorder.listenings, recorder.payloads, recorder.errors]).toEqual([0, [], []])
        } finally {
          proxy.mode = "forward"
          await driver.close()
        }
      }, 15_000)

      // Bun SQL gives no means to cancel a pending first `LISTEN`, and its later subscriptions wait for it.
      it.skipIf(name === "bunSqlDriver")(
        "listens for a new subscription after the last one closed while connecting to a server that never answers",
        async () => {
          proxy.mode = "silent"
          const { driver } = createListeningDriver(proxy.url)
          try {
            const accepted = proxy.counts.accepted
            const closed = createSubscriptionRecorder()
            const subscription = driver.listen(createUniqueName("jobs"), closed.handlers)
            await proxy.until(() => proxy.counts.accepted > accepted)
            subscription.close()

            proxy.mode = "forward"
            const channel = createUniqueName("jobs")
            const recorder = createSubscriptionRecorder()
            driver.listen(channel, recorder.handlers)
            await recorder.until(() => recorder.listenings === 1)
            await notify(channel, "ready")
            await recorder.until(() => recorder.payloads.length === 1)

            expect(recorder.payloads).toEqual(["ready"])
            expect([closed.listenings, closed.errors]).toEqual([0, []])
          } finally {
            proxy.mode = "forward"
            await driver.close()
          }
        },
        15_000,
      )
    })
  })

  it("closes a driver of node-postgres with pipeline while the server holds the answer to LISTEN", async () => {
    const proxy = await createProxy()
    const { promise: sent, resolve: onSent } = Promise.withResolvers<void>()
    // Holds the answers of the server from the `LISTEN` of the listening client on.
    class HoldingClient extends Client {
      override query(...args: unknown[]): never {
        if (typeof args[0] === "string" && args[0].startsWith("LISTEN")) {
          proxy.holdAnswers = true
          onSent()
        }
        return (super.query as (...args: unknown[]) => never)(...args)
      }
    }
    const driver = nodePostgresDriver(
      new Pool({ connectionString: proxy.url, pipeline: true, Client: HoldingClient }),
    )
    try {
      const recorder = createSubscriptionRecorder()
      driver.listen(createUniqueName("jobs"), recorder.handlers)
      await sent

      await driver.close()

      expect(recorder.listenings).toBe(0)
    } finally {
      await driver.close()
      await proxy.close()
    }
  }, 15_000)

  it("closes a driver of postgres.js while the server never answers its TLS handshake", async () => {
    /** Rejects once `promise` takes longer than the test should, so that the test reaches its cleanup. */
    function withDeadline<T>(promise: Promise<T>): Promise<T> {
      let timer: ReturnType<typeof setTimeout> | undefined
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Timed out")), 5000)
      })
      return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
    }

    // A server that accepts the connection and never answers, also not the TLS handshake that the client starts at once.
    const sockets: Socket[] = []
    const server = createServer(socket => sockets.push(socket))
    const { promise: helloReceived, resolve: onHello } = Promise.withResolvers<void>()
    server.on("connection", socket => socket.once("data", () => onHello()))
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address() as { port: number }
    // Without a timeout, postgres.js keeps waiting for the handshake, which it cannot abort, so closing must not wait for it.
    const driver = postgresJsDriver(
      postgres({
        host: "127.0.0.1",
        port,
        ssl: "require",
        sslnegotiation: "direct",
        connect_timeout: 0,
      }),
    )
    try {
      const recorder = createSubscriptionRecorder()
      driver.listen(createUniqueName("jobs"), recorder.handlers)
      await withDeadline(helloReceived)

      await withDeadline(driver.close())

      expect(sockets.map(socket => socket.destroyed)).toEqual([false])
      expect([recorder.listenings, recorder.payloads]).toEqual([0, []])
    } finally {
      for (const socket of sockets) {
        socket.destroy()
      }
      await withDeadline(driver.close()).catch(() => {})
      await new Promise(resolve => server.close(resolve))
    }
  }, 15_000)
})
