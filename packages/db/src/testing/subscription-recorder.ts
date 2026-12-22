// Test helper that records the calls of the handlers of a `listen` subscription, so that a test waits for the events of the subscription rather than for time.

import type { ListenHandlers } from "../driver"

/** Options of `createSubscriptionRecorder` and `SubscriptionRecorder.until`. */
export interface SubscriptionWaitOptions {
  /**
   * Milliseconds to wait before rejecting; 2000 by default, shorter than the default timeout of a test, so that the wait rejects with its own error.
   *
   * `Infinity` disables the timeout.
   */
  timeout?: number
}

/** Calls of the handlers of a subscription, which `createSubscriptionRecorder` records. */
export interface SubscriptionRecorder {
  /** Handlers to pass to `listen`, which record their calls. */
  readonly handlers: ListenHandlers
  /** Payloads that `onNotification` received, in order. */
  readonly payloads: readonly string[]
  /** Errors that `onError` received, in order. */
  readonly errors: readonly unknown[]
  /** Number of calls of `onListening`. */
  readonly listenings: number
  /**
   * Resolves once `check` holds, checking it at once and after each call of a handler, and rejects when it does not hold in time or throws.
   *
   * The rejection of the timeout lists the recorded calls, so that a failed test shows what the subscription got.
   * `timeout` overrides that of the recorder.
   */
  until(
    check: (recorder: SubscriptionRecorder) => boolean,
    options?: SubscriptionWaitOptions,
  ): Promise<void>
  /** Resolves once `onListening` has run, as `until` does. */
  listening(options?: SubscriptionWaitOptions): Promise<void>
  /** Resolves once `onNotification` has received `payload`, as `until` does. */
  payload(payload: string, options?: SubscriptionWaitOptions): Promise<void>
}

/** Time that `until` waits by default, in milliseconds. */
const defaultTimeout = 2000

/** Describes a recorded error for the message of a rejection, also a value that cannot be converted to a string, such as an object without a prototype. */
function describeError(error: unknown): string {
  try {
    return String(error)
  } catch {
    return Object.prototype.toString.call(error)
  }
}

/** Wait of `until` for its condition. */
interface Waiter {
  /** Settles the wait when its condition holds or throws, and returns whether it settled. */
  settle(): boolean
}

/**
 * Creates handlers for `listen` that record their calls, and waits for a condition on them.
 *
 * `timeout` sets the time that each `until` of the recorder waits by default.
 *
 * @example
 * const recorder = createSubscriptionRecorder()
 * using subscription = driver.listen("jobs", recorder.handlers)
 * await recorder.listening()
 * await enqueueJob()
 * await recorder.payload("job")
 */
export function createSubscriptionRecorder(
  options: SubscriptionWaitOptions = {},
): SubscriptionRecorder {
  const recorderTimeout = options.timeout ?? defaultTimeout
  const payloads: string[] = []
  const errors: unknown[] = []
  let listenings = 0
  const waiters = new Set<Waiter>()
  function update() {
    // A condition that throws settles only its own wait, so that the other waits keep checking theirs.
    // The waits are taken before any condition runs, and each settled one is removed alone, so that a wait that a condition starts stays, and one that an update from inside a condition settled is skipped.
    // oxlint-disable-next-line unicorn/no-useless-spread -- a condition may start a wait while the loop runs
    for (const waiter of [...waiters]) {
      if (waiters.has(waiter) && waiter.settle()) {
        waiters.delete(waiter)
      }
    }
  }
  const recorder: SubscriptionRecorder = {
    handlers: {
      onNotification(payload) {
        payloads.push(payload)
        update()
      },
      onListening() {
        listenings++
        update()
      },
      onError(error) {
        errors.push(error)
        update()
      },
    },
    payloads,
    errors,
    get listenings() {
      return listenings
    },
    until(check, waitOptions = {}) {
      const timeout = waitOptions.timeout ?? recorderTimeout
      const { promise, resolve, reject } = Promise.withResolvers<void>()
      let timer: ReturnType<typeof setTimeout> | undefined
      const waiter: Waiter = {
        settle() {
          let holds: boolean
          try {
            holds = check(recorder)
          } catch (error) {
            clearTimeout(timer)
            reject(error)
            return true
          }
          if (holds) {
            clearTimeout(timer)
            resolve()
          }
          return holds
        },
      }
      if (waiter.settle()) {
        return promise
      }
      if (timeout !== Infinity) {
        timer = setTimeout(() => {
          waiters.delete(waiter)
          reject(
            new Error(
              `The subscription did not reach the condition within ${timeout} ms, with ${listenings} calls of onListening, the payloads ${JSON.stringify(payloads)}, and the errors [${errors.map(describeError).join(", ")}]`,
            ),
          )
        }, timeout)
      }
      waiters.add(waiter)
      return promise
    },
    listening: options => recorder.until(recorder => recorder.listenings > 0, options),
    payload: (payload, options) =>
      recorder.until(recorder => recorder.payloads.includes(payload), options),
  }
  return recorder
}
