// Calls of the handlers of a subscription, which keep a failed handler from reaching other subscriptions or the client of the driver.

import type { ListenHandlers } from "../driver"

/** State of a subscription of `listen`. */
export interface SubscriptionState {
  readonly channel: string
  readonly handlers: ListenHandlers
  closed: boolean
}

/**
 * Calls `onRejected` when `result` of a handler is a thenable that rejects, such as the promise of an async handler, or whose `then` fails.
 *
 * It resolves an object as `await` does, so that a thenable that fulfills is no error.
 */
function catchRejection(result: unknown, onRejected: (error: unknown) => void): void {
  if ((typeof result === "object" || typeof result === "function") && result !== null) {
    Promise.resolve(result).catch(onRejected)
  }
}

/** Passes `error` to `onError` of an open subscription, ignoring what `onError` throws or rejects with. */
export function reportError(subscription: SubscriptionState, error: unknown): void {
  if (subscription.closed) {
    return
  }
  try {
    const { onError } = subscription.handlers
    if (onError) {
      catchRejection(onError.call(subscription.handlers, error), () => {})
    }
  } catch {
    // The driver keeps the subscription whatever its error handler does.
  }
}

/**
 * Runs a handler of an open subscription, passing what it throws or rejects with to `onError` of the subscription.
 *
 * A failed handler of one subscription never reaches another subscription or the client of the driver.
 */
export function runHandler(
  subscription: SubscriptionState,
  run: (handlers: ListenHandlers) => unknown,
) {
  if (subscription.closed) {
    return
  }
  try {
    catchRejection(run(subscription.handlers), error => reportError(subscription, error))
  } catch (error) {
    reportError(subscription, error)
  }
}
