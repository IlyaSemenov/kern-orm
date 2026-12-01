// Listener of a driver over a client that listens and reconnects by itself, such as Bun SQL, with a registration of the client for each subscription.

import type { SubscriptionState } from "./handlers"
import { reportError, runHandler } from "./handlers"
import type { Listener, RetryDelay } from "./listener"
import { assertListenerOpen, checkChannel, createSubscription, getRetryDelay } from "./listener"

/** Registration of a client that listens to a channel by itself, such as of `sql.listen` of Bun SQL. */
export interface Registration {
  unlisten(): Promise<unknown>
}

/**
 * Registers handlers of a channel with a client that listens by itself: it resolves once the client listens to the channel, calling `onListening` before then and after each reconnection, and rejects when its first `LISTEN` fails, leaving no registration.
 */
type Register = (
  channel: string,
  onNotification: (payload: string) => void,
  onListening: () => void,
) => Promise<Registration>

/** Options of `createRegistrationListener`. */
interface RegistrationListenerOptions {
  register: Register
  /** Classifies an error of a registration as `QueryError` or `ConnectionError`. */
  toError(error: unknown): unknown
  getRetryDelay?: RetryDelay
}

/** State of a subscription of `createRegistrationListener`. */
interface RegistrationSubscriptionState extends SubscriptionState {
  registration: Registration | undefined
  retryTimer: ReturnType<typeof setTimeout> | undefined
  retries: number
}

/**
 * Creates the listener of a driver over a client that listens and reconnects by itself, with a registration of the client for each subscription.
 *
 * It retries a registration whose first `LISTEN` failed after a delay, and removes a registration that resolves after its subscription closed: the client gives no means to cancel a pending one.
 */
export function createRegistrationListener(options: RegistrationListenerOptions): Listener {
  const { register, toError, getRetryDelay: getDelay = getRetryDelay } = options
  const subscriptions = new Set<RegistrationSubscriptionState>()
  let closed = false

  function attempt(subscription: RegistrationSubscriptionState): void {
    let registering: Promise<Registration>
    try {
      registering = register(
        subscription.channel,
        payload => runHandler(subscription, handlers => handlers.onNotification(payload)),
        () => runHandler(subscription, handlers => handlers.onListening?.()),
      )
    } catch (error) {
      registering = Promise.reject(error)
    }
    registering.then(
      registration => {
        if (subscription.closed) {
          // The driver closes the client itself when it closes.
          if (!closed) {
            registration.unlisten().catch(() => {})
          }
          return
        }
        subscription.registration = registration
        subscription.retries = 0
      },
      (error: unknown) => {
        reportError(subscription, toError(error))
        // `onError` may have closed the subscription.
        if (subscription.closed) {
          return
        }
        subscription.retryTimer = setTimeout(
          () => {
            subscription.retryTimer = undefined
            attempt(subscription)
          },
          getDelay(++subscription.retries),
        )
      },
    )
  }

  /** Stops a subscription; `unlisten` removes its registration, which the driver skips when it closes the client. */
  function stop(subscription: RegistrationSubscriptionState, unlisten: boolean): void {
    subscription.closed = true
    subscriptions.delete(subscription)
    clearTimeout(subscription.retryTimer)
    if (unlisten) {
      subscription.registration?.unlisten().catch(() => {})
    }
  }

  return {
    listen(channel, handlers) {
      assertListenerOpen(closed)
      checkChannel(channel)
      const subscription: RegistrationSubscriptionState = {
        channel,
        handlers,
        closed: false,
        registration: undefined,
        retryTimer: undefined,
        retries: 0,
      }
      subscriptions.add(subscription)
      attempt(subscription)
      return createSubscription(() => {
        if (!subscription.closed) {
          stop(subscription, true)
        }
      })
    },
    async close() {
      closed = true
      for (const subscription of [...subscriptions]) {
        stop(subscription, false)
      }
    },
  }
}
