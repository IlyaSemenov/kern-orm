// How a started level runs its callback, and the outcome of the level.

import type { AsyncLocalStorage } from "node:async_hooks"

import { settleUnlessAborted } from "../test-levels/abort"

import { endLevel } from "./end"
import type { Outcome, Rejection } from "./rejection"
import { combineRejections, getEndedOutcome } from "./rejection"
import type { TransactionLevel } from "./state"

/**
 * Calls `callback` of a level and returns the promise of its result; called in the async context of the level, such as by `run` of its storage.
 *
 * A callback may return a thenable that is not a promise, such as a query, which sends its statement when its `then` is called.
 * Resolving it here calls its `then` in the context of the level; code that awaits the callback from outside would call it in a context of its own, and the statement would run outside the level.
 */
export function resolveCallback<T>(callback: () => PromiseLike<T>): Promise<T> {
  // `Promise.resolve` returns a promise of the `Promise` constructor of this realm as it is, so a callback that returns one costs nothing more.
  return Promise.resolve(callback())
}

/**
 * Runs `callback` in the context of a started `level` in `storage`, then ends the level.
 *
 * A level that `commits` commits only when the callback resolves with no nested level running and no nested level that failed to end.
 * When `signal` aborts, the level ends at once without waiting for the callback, and its outcome is a rejection with the reason of the signal.
 */
export async function runLevel<T>(
  storage: AsyncLocalStorage<TransactionLevel>,
  level: TransactionLevel,
  callback: () => PromiseLike<T>,
  commits: boolean,
  signal?: AbortSignal,
): Promise<Outcome<T>> {
  if (level.cleanup) {
    // Its enclosing level ended while the level was starting.
    return getEndedOutcome(level.cleanup, createClosedError(level, undefined))
  }
  let result: T | undefined
  let rejection: Rejection | undefined
  if (signal?.aborted) {
    // Aborted while the level was starting: it ends without running the callback.
    void endLevel(level, false, "abort")
  } else {
    level.state = "open"
    try {
      result = await (signal
        ? settleUnlessAborted(
            () => storage.run(level, resolveCallback, callback),
            signal,
            () => {
              // Ending the level at once makes the later statements of the callback fail.
              void endLevel(level, false, "abort")
              return true
            },
          )
        : storage.run(level, resolveCallback, callback))
    } catch (error) {
      rejection = { error }
    }
  }
  if (!rejection && level.turns && !level.cleanup && !level.turns.tryTake()) {
    // A level of the test helpers whose callback resolves ends after the statements and nested levels that the callback started, as a connection runs the statements sent before a rollback; its turn is never released, since ending the level grants the later turns, which reject.
    // A callback that rejects ends the level at once, since the code that awaits it may be what those nested levels wait for.
    // It listens to the signal while it waits, as while its callback runs; when nothing is left to wait for, an abort after the callback settles does nothing.
    try {
      await level.turns.take(signal)
    } catch {
      // Aborted while it waits, the level ends at once, as when aborted while its callback runs.
      void endLevel(level, false, "abort")
    }
  }
  if (level.cleanup) {
    // Its enclosing level or the abort of its test ended it first and started its cleanup.
    return getEndedOutcome(
      level.cleanup,
      level.endedBy === "abort" ? signal?.reason : createClosedError(level, rejection),
    )
  }
  if (!rejection && level.child) {
    rejection = {
      error: new Error(
        level.session
          ? "Session ended with an error: a transaction of it was still running when its callback finished"
          : level.external
            ? "Cannot finish externalTransaction: a nested transaction was still running when its callback finished"
            : "Transaction was rolled back: a nested transaction was still running when its callback finished",
      ),
    }
  }
  if (!rejection && level.rollbackOnly) {
    rejection = {
      error: new Error(
        level.external
          ? "External transaction can only roll back: a nested transaction failed to end"
          : "Transaction was rolled back: a nested transaction failed to end",
        { cause: level.rollbackOnly.error },
      ),
    }
  }
  const cleanup = await endLevel(level, commits && !rejection)
  return { result, rejection: combineRejections(rejection, cleanup) }
}

/** Runs `callback` in a started `level` in `storage` with `runLevel`, returning its result or throwing its rejection. */
export async function runStarted<T>(
  storage: AsyncLocalStorage<TransactionLevel>,
  level: TransactionLevel,
  callback: () => PromiseLike<T>,
  commits: boolean,
  signal?: AbortSignal,
): Promise<T> {
  const { result, rejection } = await runLevel(storage, level, callback, commits, signal)
  if (rejection) {
    throw rejection.error
  }
  return result as T
}

/** Error of a level that another level ended, keeping the rejection of its callback as the cause. */
function createClosedError(level: TransactionLevel, rejection: Rejection | undefined): Error {
  return new Error(
    level.endedBy === "preemption"
      ? "Transaction was rolled back: its test fixture started another level before it finished"
      : level.parent?.session
        ? "Transaction was rolled back: its session ended first"
        : "Transaction was rolled back: its enclosing transaction ended first",
    rejection && { cause: rejection.error },
  )
}
