// Returning reserved connections to the driver at the end of a transaction, so that a failed release never changes the result or error of the transaction.

import type { Connection } from "../driver"
import { callHandler, logError } from "../utils/handler"

/** Receives a failure to return a connection to the driver, see `onReleaseError` of `createDatabase`. */
export type ReleaseErrorHandler = (error: unknown) => void

/**
 * Returns a connection to the driver and passes a failed release to `onReleaseError`, or to `console.error` without one.
 *
 * The result or error of the transaction is decided before its release, so a failed release must not change it: a committed transaction that rejected would be retried.
 * Reporting the failure cannot change it either.
 * The error of a handler that throws or rejects goes to `console.error` with the failure of the release, and a `console.error` that throws is ignored.
 */
export async function releaseConnection(
  connection: Connection,
  onReleaseError: ReleaseErrorHandler | undefined,
): Promise<void> {
  try {
    // The driver decides whether the connection can return to the pool, such as after a failed BEGIN, COMMIT, or ROLLBACK.
    await connection.release()
  } catch (error) {
    reportReleaseError(error, onReleaseError)
  }
}

/** Passes a failed release to `onReleaseError`, or to `console.error` without one, without throwing. */
export function reportReleaseError(
  error: unknown,
  onReleaseError: ReleaseErrorHandler | undefined,
): void {
  const logReleaseError = () => logError("releasing a connection failed", error)
  if (!onReleaseError) {
    logReleaseError()
    return
  }
  callHandler(
    () => onReleaseError(error),
    handlerError => {
      logError("onReleaseError failed", handlerError)
      logReleaseError()
    },
  )
}
