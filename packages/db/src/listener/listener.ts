// Contract of the listeners that the drivers of kern-db implement `listen` with, and the checks and retry delays that every listener shares.

import type { ListenHandlers, ListenSubscription } from "../driver"
import { ConnectionError, ListenNotSupportedError } from "../driver-error"
import { cutIdentifier, maxIdentifierBytes } from "../identifier"

/** Listener of the notifications of a driver: `listen` of the driver, and `close`, which the driver calls when it closes. */
export interface Listener {
  listen(channel: string, handlers: ListenHandlers): ListenSubscription
  /** Stops every subscription at once and resolves once the sessions that the listener owns ended; the driver ends a client that listens by itself. */
  close(): Promise<void>
}

/**
 * Throws a `TypeError` for a channel that cannot reach PostgreSQL as the same name.
 *
 * It rejects a name longer than 63 bytes when each character other than ASCII counts 4 bytes, the most that a server encoding takes, so that PostgreSQL never truncates an accepted name, whatever the encoding of the server.
 */
export function checkChannel(channel: string): void {
  if (typeof channel !== "string" || channel === "") {
    throw new TypeError("listen() takes a channel as a non-empty string")
  }
  if (channel.includes("\0")) {
    throw new TypeError("Cannot listen to a channel whose name contains a NUL character")
  }
  // An unpaired surrogate has no encoding, so the client would send another name.
  if (!channel.isWellFormed()) {
    throw new TypeError("Cannot listen to a channel whose name contains an unpaired surrogate")
  }
  if (cutIdentifier(channel, maxIdentifierBytes) !== channel) {
    throw new TypeError(
      `Cannot listen to the channel ${JSON.stringify(channel)}: PostgreSQL may truncate a name longer than ${maxIdentifierBytes} bytes, counted as 1 byte for an ASCII character and 4 for any other`,
    )
  }
}

/** Creates the subscription that `listen` returns, which `close` and `Symbol.dispose` close. */
export function createSubscription(close: () => void): ListenSubscription {
  return { close, [Symbol.dispose]: close }
}

/** Throws the error of `listen` of a closed driver. */
export function assertListenerOpen(closed: boolean): void {
  if (closed) {
    throw new ConnectionError("Cannot listen: the driver is closed", { unsent: true })
  }
}

/** Creates the listener of a driver that cannot listen in its configuration: `listen` throws `ListenNotSupportedError` of `reason`, after the error of a closed driver. */
export function createUnsupportedListener(reason: string): Listener {
  let closed = false
  return {
    listen() {
      assertListenerOpen(closed)
      throw new ListenNotSupportedError(reason)
    },
    async close() {
      closed = true
    },
  }
}

/** Returns the delay in milliseconds before the retry of the given number, from 1, after failures to connect or `LISTEN`. */
export type RetryDelay = (attempt: number) => number

/** Returns a delay that doubles from 250-500 ms up to 15-30 s, with jitter, so that the listeners of many processes do not reconnect at once. */
export function getRetryDelay(attempt: number): number {
  return Math.min(500 * 2 ** (attempt - 1), 30_000) * (0.5 + Math.random() / 2)
}
