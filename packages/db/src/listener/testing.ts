// Test helpers of the listeners, which their tests share.

import type { ListenHandlers } from "../driver"

/** Waits for the microtasks and for the timers of zero delay that they schedule. */
export async function tick() {
  for (let index = 0; index < 2; index++) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

/** Creates handlers that record the calls of a subscription. */
export function createRecordingHandlers(extra: Partial<ListenHandlers> = {}) {
  const calls: unknown[] = []
  const handlers: ListenHandlers = {
    onNotification: payload => calls.push(["notification", payload]),
    onListening: () => calls.push("listening"),
    onError: error => calls.push(["error", error]),
    ...extra,
  }
  return { calls, handlers }
}
