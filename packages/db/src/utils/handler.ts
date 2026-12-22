// Calls of the handlers that an application passes, such as `onReleaseError` and `onStatement`, whose failures must not reach the code that calls them.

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
