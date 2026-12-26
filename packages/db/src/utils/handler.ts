// Calls of the handlers that an application passes, such as `onReleaseError` and `onStatement`, whose failures must not reach the code that calls them.

import { AsyncLocalStorage } from "node:async_hooks"

/**
 * Calls a handler with `run`, and passes what it throws or rejects with to `onFailure`, which must not throw.
 *
 * The caller does not wait for a promise that the handler returns.
 */
export function callHandler(run: () => unknown, onFailure: (error: unknown) => void): void {
  try {
    const result = run()
    // The type of a handler accepts an async function, whose rejection would otherwise be unhandled.
    if ((typeof result === "object" || typeof result === "function") && result !== null) {
      // `Promise.resolve` adopts any thenable as `await` does, including a promise of another realm, such as of `node:vm`, which `instanceof Promise` misses.
      Promise.resolve(result).catch(onFailure)
    }
  } catch (error) {
    onFailure(error)
  }
}

/**
 * Passes `error` to `handler`, which `option` of `createDatabase` configures, or to `console.error` after `message` without one, without throwing or changing the async context of the caller.
 *
 * The error of a handler that throws or rejects goes to `console.error` with `error`.
 */
export function reportError(
  error: unknown,
  message: string,
  handler: ((error: unknown) => void) | undefined,
  option: string,
): void {
  if (!handler) {
    logError(message, error)
    return
  }
  // `enterWith` in the handler would otherwise change the context of the code that reports, such as of the callbacks of `afterCommit` that run after a failed release.
  AsyncLocalStorage.snapshot()(() =>
    callHandler(
      () => handler(error),
      handlerError => {
        logError(`${option} failed`, handlerError)
        logError(message, error)
      },
    ),
  )
}

/**
 * Writes `error` to `console.error` after `message`, without throwing.
 *
 * A console that throws, such as one redirected to a failing logger, leaves nowhere to report to, so its error is ignored.
 */
export function logError(message: string, error: unknown): void {
  try {
    console.error(`kern-db: ${message}`, error)
  } catch {
    // Nothing is left to report to.
  }
}
