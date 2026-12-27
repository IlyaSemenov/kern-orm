// Results of ending levels, and how the errors of their callbacks and cleanups combine.

/** Error to reject with; a later cleanup error suppresses it instead of replacing it. */
export interface Rejection {
  readonly error: unknown
}

/** Result of ending a level. */
export interface Cleanup {
  readonly rejection?: Rejection
}

/** Result of running the callback of a level and ending the level. */
export interface Outcome<T> extends Cleanup {
  readonly result?: T
}

/** Outcome of a level that something other than its callback ended: a rejection with `error`, which a failed cleanup suppresses. */
export async function getEndedOutcome(cleanup: Promise<Cleanup>, error: unknown): Promise<Cleanup> {
  return { rejection: combineRejections({ error }, await cleanup) }
}

/** Error of a failure to start a test transaction, which suppresses the reason of `signal` when the signal aborted before the failure. */
export function suppressAbortReason(error: unknown, signal: AbortSignal | undefined): unknown {
  return signal?.aborted
    ? suppress(error, { error: signal.reason }, "Starting the test transaction failed").error
    : error
}

/** Rejection with the error of a cleanup, which suppresses the `earlier` rejection if there is one. */
export function combineRejections(
  earlier: Rejection | undefined,
  cleanup: Cleanup,
): Rejection | undefined {
  return cleanup.rejection
    ? suppress(cleanup.rejection.error, earlier, "Transaction rollback failed")
    : earlier
}

/** Rejection with `error`, which suppresses the `earlier` rejection if there is one. */
export function suppress(
  error: unknown,
  earlier: Rejection | undefined,
  message: string,
): Rejection {
  return { error: earlier ? new SuppressedError(error, earlier.error, message) : error }
}
