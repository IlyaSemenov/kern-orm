import type { Client, CustomTypesConfig, Pool, PoolClient, PoolConfig, QueryArrayConfig } from "pg"

import type {
  Connection,
  Driver,
  DriverColumn,
  DriverResult,
  SqlStatement,
  TextValue,
} from "../driver"
import { ConnectionError, QueryError, toDriverError } from "../driver-error"
import type { Listener } from "../listener/listener"
import { createUnsupportedListener } from "../listener/listener"
import type { ListenSession, ListenSessionEvents } from "../listener/session-listener"
import { createSessionListener } from "../listener/session-listener"

/** Config of a query with its protocol; `pg` reads `queryMode`, though its types omit it. */
interface StatementConfig extends QueryArrayConfig {
  queryMode: "extended"
}

/** Parsers of a query that keep every value as its text, whatever parsers the client has. */
const textTypes = { getTypeParser: () => (value: string) => value } as unknown as CustomTypesConfig

/**
 * Returns why the driver cannot read the values of a client as text, if it cannot.
 *
 * `pg` sets `native` and `binary` on a client, though its types omit them.
 */
function getUnsupportedClientReason(client: Client & { native?: unknown; binary?: boolean }) {
  // The native client ignores `types` of a query, so it parses values.
  if (client.native) {
    return "nodePostgresDriver requires the JavaScript client: create the pool with pg, not pg.native"
  }
  // `binary`, from the options of the pool or `pg.defaults`, requests binary results of the statements of the extended protocol, which a query cannot turn off and whose values would arrive corrupted.
  if (client.binary) {
    return "nodePostgresDriver requires text results: disable binary in the options of the pool and in pg.defaults"
  }
  return undefined
}

/** Listener of the `error` event of a pool or a client, for a connection whose loss needs no handling at the event; an `EventEmitter` throws an `error` event without a listener, which terminates the process. */
function ignoreConnectionError(): void {}

/** Transaction status that `getTransactionStatus` of `pg` gives for a connection outside a transaction block. */
const idleStatus = "I"

/** Query that runs no statement, also in a failed transaction, and completes after the statements sent before it. */
const emptyQuery = { text: "" }

/**
 * Tells whether a client is outside a transaction block after its last statement.
 *
 * `pg` rejects a statement at the ErrorResponse of PostgreSQL, before the ReadyForQuery that reports the status of the transaction, so after a statement that PostgreSQL rejected, which `rejected` tells, an empty query waits for that report.
 * It returns `false` when the empty query fails, since the status cannot be trusted then.
 */
async function isIdle(client: PoolClient, rejected: boolean): Promise<boolean> {
  if (rejected) {
    try {
      // Waiting costs a round trip, while closing the connection makes the next statement reconnect, which takes about 20 times longer.
      await client.query(emptyQuery)
    } catch {
      return false
    }
  }
  return client.getTransactionStatus() === idleStatus
}

/**
 * Classifies an error of a statement of `pg`, which gives the severity only in the language of the server.
 *
 * With translated messages, `toDriverError` tells an error that ends the session by its SQLSTATE.
 */
function toNodePostgresError(error: unknown) {
  const fields = (error ?? {}) as { severity?: unknown; code?: unknown; constraint?: unknown }
  return toDriverError(error, fields)
}

async function execute(client: PoolClient, statement: SqlStatement): Promise<DriverResult> {
  const config: StatementConfig = {
    text: statement.text,
    values: statement.parameters as TextValue[],
    rowMode: "array",
    types: textTypes,
    // `pg` sends a statement without parameters with the simple protocol, which runs several statements of one text; the extended protocol rejects them before running any.
    queryMode: "extended",
  }
  let result
  try {
    result = await client.query<TextValue[]>(config)
  } catch (error) {
    throw toNodePostgresError(error)
  }
  const { fields } = result
  const columns: DriverColumn[] = []
  for (const field of fields) {
    columns.push({ name: field.name, type: field.dataTypeID })
  }
  return {
    command: result.command,
    // `pg` gives `null` for a command tag without a number of rows, such as `BEGIN`.
    count: result.rowCount ?? 0,
    columns,
    rows: result.rows,
  }
}

async function executeScript(client: PoolClient, text: string): Promise<void> {
  try {
    // `pg` sends a query without parameters with the simple protocol, which takes several statements in one query; `textTypes` keeps the parsers of the client from reading the ignored results.
    await client.query({ text, rowMode: "array", types: textTypes })
  } catch (error) {
    throw toNodePostgresError(error)
  }
}

/** Pool with the constructor of its clients, which `pg` sets from the `Client` option or its own client, though its types omit it. */
interface PoolWithClient extends Pool {
  Client: new (config: PoolConfig) => Client
}

/** Classifies a failure to open and prepare a listening connection, which is never a rejection of a statement of the listener. */
function toListenConnectionError(error: unknown): ConnectionError {
  const classified = toDriverError(error, { unsent: true })
  return classified instanceof ConnectionError
    ? classified
    : new ConnectionError("Could not prepare the listening connection", {
        cause: error,
        unsent: true,
      })
}

/**
 * Opens a listening connection on a client that the pool does not manage, created as the pool creates its clients: with its `Client` and options, such as the credentials, TLS, and `connectionTimeoutMillis`.
 *
 * It runs the `onConnect` hook of the pool on the client, and rejects a client that `onConnect` leaves in a transaction, whose `LISTEN` would take effect only at its commit.
 */
function openNodePostgresSession(pool: Pool, events: ListenSessionEvents): ListenSession {
  const { Client: PoolClientClass, options } = pool as PoolWithClient
  const client = new PoolClientClass(options)
  // Before the connection is ready, its failure rejects the first statement with its own error instead.
  let connected = false
  // A connection that breaks emits `error` and then `end`; an `error` event without a listener would terminate the process.
  client.on("error", error => connected && events.lost(error))
  client.on(
    "end",
    () => connected && events.lost(new ConnectionError("The listening connection was lost")),
  )
  client.on("notification", message => events.notification(message.channel, message.payload ?? ""))
  // A client that the driver rejects for statements never connects, so its session has nothing to close.
  const unsupported = getUnsupportedClientReason(client)
  const ready = (async () => {
    if (unsupported) {
      throw new ConnectionError(unsupported, { unsent: true })
    }
    await client.connect()
    await options.onConnect?.(client)
    if (client.getTransactionStatus() !== idleStatus) {
      throw new ConnectionError(
        "The onConnect hook of the pool left the listening connection in a transaction",
        { unsent: true },
      )
    }
    connected = true
  })()
  // A session that closes before its first statement never reads its readiness.
  ready.catch(() => {})
  return {
    async execute(text) {
      try {
        await ready
      } catch (error) {
        throw toListenConnectionError(error)
      }
      try {
        await client.query(text)
      } catch (error) {
        throw toNodePostgresError(error)
      }
    },
    async close() {
      if (unsupported) {
        return
      }
      // `end` waits for the server to close the connection, and for the statements of a client with `pipeline`, and while connecting leaves `connect()` pending, so the listener destroys the socket.
      // A custom client without the socket of `pg` can only be closed through `end()`.
      const stream = (client.connection as Partial<Client["connection"]> | undefined)?.stream
      if (!stream) {
        await client.end()
        return
      }
      if (stream.closed) {
        return
      }
      const closed = new Promise<void>(resolve => stream.once("close", () => resolve()))
      stream.destroy()
      await closed
    },
  }
}

/**
 * Creates the listener of a driver of `pool`, which cannot listen for a pool with `verify`, which takes a client of the pool.
 *
 * The listening connection runs the `onConnect` hook of the pool, but not its `verify`, which `pg` calls with a client that the pool manages.
 */
function createNodePostgresListener(pool: Pool): Listener {
  if (pool.options.verify) {
    return createUnsupportedListener(
      "Cannot listen with a pool that has verify, which pg calls with a client of the pool",
    )
  }
  return createSessionListener({
    openSession: events => openNodePostgresSession(pool, events),
    toError: toNodePostgresError,
  })
}

/**
 * Creates a kern-db driver over a node-postgres pool; the pool keeps managing its connections.
 *
 * Closing the driver ends the supplied pool.
 * Its `listen` listens on a client of its own, which it creates as the pool creates its clients and prepares with the `onConnect` hook of the pool, and throws `ListenNotSupportedError` for a pool with `verify`.
 */
export function nodePostgresDriver(pool: Pool): Driver {
  // Statements on the pool and reserved connections that are not returned yet, also while they wait for a connection.
  // `pool.end()` never serves the `pool.connect()` calls waiting for a connection, so closing waits for them before calling it.
  let checkouts = 0
  let drained: PromiseWithResolvers<void> | undefined
  let closing: Promise<void> | undefined

  // The pool emits `error` for an idle connection that breaks, once it has removed the connection.
  pool.on("error", ignoreConnectionError)
  // A client that the pool hands out emits `error` when its connection breaks, also without a running query; the next query on it rejects.
  // The pool emits `acquire` before it removes its own listener of a client and `release` after it restores it, so a client always has a listener, also while the pool verifies it and when the messages that open a connection and report its failure come in one read.
  pool.on("acquire", client => client.on("error", ignoreConnectionError))
  pool.on("release", (_error, client) => client.off("error", ignoreConnectionError))

  function endCheckout(): void {
    if (--checkouts === 0) {
      drained?.resolve()
    }
  }

  /**
   * Gets a client from the pool for `operation`, which names it in the error once closing starts.
   *
   * Its errors have `unsent`: the statement waits for the client, so nothing is sent before it.
   */
  async function checkOut(operation: string): Promise<PoolClient> {
    if (closing) {
      throw new ConnectionError(`Cannot ${operation}: the driver is closed`, { unsent: true })
    }
    checkouts++
    try {
      const client = await pool.connect()
      const unsupported = getUnsupportedClientReason(client)
      if (unsupported) {
        client.release()
        throw new ConnectionError(unsupported, { unsent: true })
      }
      return client
    } catch (error) {
      endCheckout()
      // A failure to get a connection leaves no connection to use, whatever its fields, such as a translated `FATAL` of a server that rejects connecting.
      throw toDriverError(error, { unsent: true })
    }
  }

  /** Returns a client to the pool, which closes it with `destroy` or when its connection is lost. */
  function checkIn(client: PoolClient, destroy: boolean): void {
    client.release(destroy)
    endCheckout()
  }

  /**
   * Runs a statement or a `script` on a client of its own, unlike `pool.query`, which closes the connection of any failed statement.
   *
   * `pg` returns a client to the pool whatever its transaction, so the driver closes a connection that is not idle after it, and rejects a statement or script that leaves a transaction open.
   */
  async function runOnPool<T>(
    operation: string,
    script: boolean,
    run: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await checkOut(operation)
    let result: T
    try {
      result = await run(client)
    } catch (error) {
      // After another failure, such as `query_timeout`, the statement may still run, or the connection is closing.
      // A statement that PostgreSQL rejected ends the implicit transaction of the extended protocol, so its connection stays idle, while a script may have started a transaction block that its failed statement aborted.
      checkIn(client, !(error instanceof QueryError && (!script || (await isIdle(client, true)))))
      throw error
    }
    // `pg` resolves a statement at its ReadyForQuery, so the status of the transaction is current.
    if (client.getTransactionStatus() !== idleStatus) {
      // Closing the connection rolls the transaction back.
      checkIn(client, true)
      throw new ConnectionError(
        `Cannot ${operation} that leaves a transaction open on a pooled connection: the driver closed the connection to roll the transaction back; use $transaction of a Db or transaction of the database instead`,
      )
    }
    checkIn(client, false)
    return result
  }

  async function endPool(): Promise<void> {
    if (checkouts > 0) {
      drained = Promise.withResolvers()
      await drained.promise
    }
    await pool.end()
  }

  const listener = createNodePostgresListener(pool)
  return {
    execute: statement =>
      runOnPool("execute a statement", false, client => execute(client, statement)),
    executeScript: text =>
      runOnPool("execute a script", true, client => executeScript(client, text)),
    async acquire(): Promise<Connection> {
      const client = await checkOut("acquire a connection")
      let last: Promise<void> = Promise.resolve()
      // Whether a statement failed other than by PostgreSQL rejecting it, after which it may still run, such as after `query_timeout`, or the connection may be lost.
      let broken = false
      // Whether PostgreSQL rejected the last statement, so that the status of the transaction may not be read yet.
      let rejected = false
      const onCompleted = () => {
        rejected = false
      }
      const onFailed = (error: unknown) => {
        if (error instanceof QueryError) {
          rejected = true
        } else {
          broken = true
        }
      }

      // `pg` deprecates calling `client.query` while a query runs, and removes it in its next major version, so a connection runs its statements one at a time by itself.
      function enqueue<T>(run: () => Promise<T>): Promise<T> {
        const result = last.then(run)
        // The queue keeps only how a statement ended, so that it does not hold the rows of the last one while a transaction goes on.
        last = result.then(onCompleted, onFailed)
        return result
      }

      return {
        execute: statement => enqueue(() => execute(client, statement)),
        executeScript: text => enqueue(() => executeScript(client, text)),
        async release() {
          // The statements sent before the release complete first.
          await last
          checkIn(client, broken || !(await isIdle(client, rejected)))
        },
      }
    },
    close() {
      closing ??= Promise.all([listener.close(), endPool()]).then(() => {})
      return closing
    },
    listen: listener.listen,
  }
}
