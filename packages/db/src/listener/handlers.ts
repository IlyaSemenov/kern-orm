// Calls of the handlers of a subscription, which keep a failed handler from reaching other subscriptions or the client of the driver.

import type { ListenHandlers } from "../driver"
import { callHandler } from "../utils/handler"

/** State of a subscription of `listen`. */
export interface SubscriptionState {
  readonly channel: string
  readonly handlers: ListenHandlers
  closed: boolean
}

/** Passes `error` to `onError` of an open subscription, ignoring what `onError` throws or rejects with. */
export function reportError(subscription: SubscriptionState, error: unknown): void {
  if (subscription.closed) {
    return
  }
  const { handlers } = subscription
  // The driver keeps the subscription whatever its error handler does.
  callHandler(
    () => handlers.onError?.(error),
    () => {},
  )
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
  callHandler(
    () => run(subscription.handlers),
    error => reportError(subscription, error),
  )
}
