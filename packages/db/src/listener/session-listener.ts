// Listener of a driver that owns its listening connection and alone decides the statements that it runs, such as of postgres.js and node-postgres.

import { ConnectionError, QueryError } from "../driver-error"
import { quoteIdentifier } from "../identifier"

import type { SubscriptionState } from "./handlers"
import { reportError, runHandler } from "./handlers"
import type { Listener, RetryDelay } from "./listener"
import { assertListenerOpen, checkChannel, createSubscription, getRetryDelay } from "./listener"

/** Events of a listening connection. */
export interface ListenSessionEvents {
  notification(channel: string, payload: string): void
  /** Reports that the connection was lost; the listener ignores it after it closed the session. */
  lost(error: unknown): void
}

/** One listening connection of a driver, which `createSessionListener` opens and closes. */
export interface ListenSession {
  /** Runs a statement, `LISTEN` or `UNLISTEN`, once the connection is open; the listener runs one at a time. */
  execute(text: string): Promise<void>
  /**
   * Ends the connection at once, also while it is opening or running a statement, and resolves once the client ended.
   *
   * A connection attempt that the client cannot abort, such as a TLS handshake of postgres.js, may hold its socket after that, until the attempt ends.
   */
  close(): Promise<void>
}

/** Options of `createSessionListener`. */
interface SessionListenerOptions {
  /** Opens a session on a new connection; it may connect when it runs its first statement. */
  openSession(events: ListenSessionEvents): ListenSession
  /** Classifies an error of the session as `QueryError` or `ConnectionError`. */
  toError(error: unknown): unknown
  getRetryDelay?: RetryDelay
}

/** State of a session of `createSessionListener`. */
interface SessionState {
  session: ListenSession
  /** Channels whose `LISTEN` completed on the session and whose `UNLISTEN` was not sent. */
  readonly confirmed: Set<string>
  /** Channels whose `LISTEN` PostgreSQL rejected, until their retry. */
  readonly rejected: Set<string>
  /** Whether a statement runs on the session. */
  busy: boolean
  /** Channel whose `UNLISTEN` runs, whose notifications belong to no subscription. */
  unlistening: string | undefined
  retryTimer: ReturnType<typeof setTimeout> | undefined
  retries: number
}

/** State of a subscription of `createSessionListener`. */
interface SessionSubscriptionState extends SubscriptionState {
  /** Session whose `LISTEN` the subscription got `onListening` for. */
  listenedOn: SessionState | undefined
}

/**
 * Creates the listener of a driver that owns its listening connection, a session of `openSession`.
 *
 * It alone decides what the session runs: after every change, it opens a session for the wanted channels, sends `LISTEN` for each wanted channel and `UNLISTEN` for each channel without subscriptions, one at a time, and closes the session after the last subscription.
 * A lost session, a failed attempt to open one, and a `ConnectionError` of its statement end the session, and one reconnection follows after a delay; a `QueryError` of `LISTEN` keeps the session and retries the channel.
 * Events of a session that it ended are ignored, so a late event never reaches the subscriptions of another session.
 */
export function createSessionListener(options: SessionListenerOptions): Listener {
  const { openSession, toError, getRetryDelay: getDelay = getRetryDelay } = options
  /** Subscriptions by channel, also of channels not listened to yet. */
  const channels = new Map<string, Set<SessionSubscriptionState>>()
  /** Closings of ended sessions, which `close` waits for. */
  const closings = new Set<Promise<void>>()
  let current: SessionState | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let reconnects = 0
  let closed = false

  /** Ends `state` as the current session and keeps its closing for `close`. */
  function retire(state: SessionState): void {
    if (current === state) {
      current = undefined
    }
    clearTimeout(state.retryTimer)
    const closing = state.session.close().catch(() => {})
    closings.add(closing)
    closing.finally(() => closings.delete(closing))
  }

  /** Ends a failed session, reports the error to every subscription, and reconnects after a delay. */
  function fail(state: SessionState, error: unknown): void {
    retire(state)
    reportFailure(error)
  }

  /**
   * Schedules the reconnection and reports `error` to every subscription of the failure.
   *
   * The reconnection is scheduled first, so that an error handler that subscribes again waits for it rather than opening a session at once, and the subscriptions are taken before any handler runs, so that a subscription that a handler creates does not get the error.
   */
  function reportFailure(error: unknown): void {
    scheduleReconnect()
    const recipients: SessionSubscriptionState[] = []
    for (const subscriptions of channels.values()) {
      for (const subscription of subscriptions) {
        recipients.push(subscription)
      }
    }
    for (const subscription of recipients) {
      reportError(subscription, error)
    }
  }

  function scheduleReconnect(): void {
    if (closed || channels.size === 0 || reconnectTimer) {
      return
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      reconcile()
    }, getDelay(++reconnects))
  }

  function open(): void {
    const state: SessionState = {
      session: undefined as unknown as ListenSession,
      confirmed: new Set(),
      rejected: new Set(),
      busy: false,
      unlistening: undefined,
      retryTimer: undefined,
      retries: 0,
    }
    try {
      state.session = openSession({
        notification(channel, payload) {
          // A notification during `UNLISTEN` belongs to the subscriptions that ended, even when a new one of the channel waits for its `LISTEN`.
          if (current !== state || state.unlistening === channel) {
            return
          }
          const subscriptions = channels.get(channel)
          if (subscriptions) {
            // oxlint-disable-next-line unicorn/no-useless-spread -- a handler may subscribe to the channel while the loop runs
            for (const subscription of [...subscriptions]) {
              runHandler(subscription, handlers => handlers.onNotification(payload))
            }
          }
        },
        lost(error) {
          if (current === state) {
            fail(state, toError(error))
          }
        },
      })
    } catch (error) {
      // A session that fails to open fails its first statement, so that the error reaches `onError` after `listen` returns the subscription, and with `ConnectionError`, so that the next attempt opens a new session.
      // Nothing was sent, whatever the error, which may be any value that a constructor of a client throws.
      const failure =
        error instanceof ConnectionError && error.unsent
          ? error
          : new ConnectionError("Could not open the listening connection", {
              cause: error,
              unsent: true,
            })
      state.session = {
        execute: () => Promise.reject(failure),
        close: () => Promise.resolve(),
      }
    }
    current = state
  }

  /** Runs `onListening` of a subscription that did not get it for the `LISTEN` of `state`. */
  function notifyListening(state: SessionState, subscription: SessionSubscriptionState): void {
    if (subscription.listenedOn !== state) {
      subscription.listenedOn = state
      runHandler(subscription, handlers => handlers.onListening?.())
    }
  }

  function listenTo(state: SessionState, channel: string): void {
    state.busy = true
    state.session.execute(`LISTEN ${quoteIdentifier(channel)}`).then(
      () => {
        if (current !== state) {
          return
        }
        state.busy = false
        state.confirmed.add(channel)
        reconnects = 0
        state.retries = 0
        // oxlint-disable-next-line unicorn/no-useless-spread -- a handler may subscribe to the channel while the loop runs
        for (const subscription of [...(channels.get(channel) ?? [])]) {
          notifyListening(state, subscription)
        }
        reconcile()
      },
      (cause: unknown) => {
        if (current !== state) {
          return
        }
        state.busy = false
        const error = toError(cause)
        if (!(error instanceof QueryError)) {
          fail(state, error)
          return
        }
        // PostgreSQL rejected the channel, such as a name that the server encoding cannot represent: the session keeps its other channels and retries this one.
        state.rejected.add(channel)
        state.retryTimer ??= setTimeout(
          () => {
            state.retryTimer = undefined
            state.rejected.clear()
            reconcile()
          },
          getDelay(++state.retries),
        )
        // oxlint-disable-next-line unicorn/no-useless-spread -- a handler may subscribe to the channel while the loop runs
        for (const subscription of [...(channels.get(channel) ?? [])]) {
          reportError(subscription, error)
        }
        reconcile()
      },
    )
  }

  function unlistenFrom(state: SessionState, channel: string): void {
    state.busy = true
    // From now on, a subscription of the channel waits for the `LISTEN` that follows, so that a late `UNLISTEN` never ends it.
    state.confirmed.delete(channel)
    state.unlistening = channel
    state.session.execute(`UNLISTEN ${quoteIdentifier(channel)}`).then(
      () => {
        if (current !== state) {
          return
        }
        state.busy = false
        state.unlistening = undefined
        reconcile()
      },
      (cause: unknown) => {
        // The channel may still be listened to with nobody to tell, so a new session listens only to the wanted channels; the other subscriptions lose their session, as with a lost connection.
        if (current === state) {
          const error = toError(cause)
          fail(
            state,
            error instanceof QueryError
              ? new ConnectionError(
                  "Could not stop listening to a channel on the listening connection",
                  {
                    cause: error,
                  },
                )
              : error,
          )
        }
      },
    )
  }

  /** Brings the session to the wanted channels, one statement at a time. */
  function reconcile(): void {
    if (closed) {
      return
    }
    if (channels.size === 0) {
      if (current) {
        retire(current)
      }
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
      reconnects = 0
      return
    }
    if (!current) {
      if (reconnectTimer) {
        return
      }
      open()
    }
    const state = current
    if (!state || state.busy) {
      return
    }
    for (const channel of channels.keys()) {
      if (!state.confirmed.has(channel) && !state.rejected.has(channel)) {
        listenTo(state, channel)
        return
      }
    }
    for (const channel of state.confirmed) {
      if (!channels.has(channel)) {
        unlistenFrom(state, channel)
        return
      }
    }
  }

  return {
    listen(channel, handlers) {
      assertListenerOpen(closed)
      checkChannel(channel)
      const subscription: SessionSubscriptionState = {
        channel,
        handlers,
        closed: false,
        listenedOn: undefined,
      }
      let subscriptions = channels.get(channel)
      if (!subscriptions) {
        subscriptions = new Set()
        channels.set(channel, subscriptions)
      }
      subscriptions.add(subscription)
      const state = current
      if (state?.confirmed.has(channel)) {
        // A subscription that joins a channel listened to takes effect at once; `listen` returns before its handlers run.
        queueMicrotask(() => {
          if (current === state && state.confirmed.has(channel)) {
            notifyListening(state, subscription)
          }
        })
      }
      reconcile()
      return createSubscription(() => {
        if (subscription.closed) {
          return
        }
        subscription.closed = true
        const own = channels.get(channel)
        own?.delete(subscription)
        if (own?.size === 0) {
          channels.delete(channel)
        }
        reconcile()
      })
    },
    async close() {
      closed = true
      for (const subscriptions of channels.values()) {
        for (const subscription of subscriptions) {
          subscription.closed = true
        }
      }
      channels.clear()
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
      if (current) {
        retire(current)
      }
      // A session may end after its closing settles, so wait while new ones remain.
      while (closings.size > 0) {
        await Promise.all(closings)
      }
    },
  }
}
