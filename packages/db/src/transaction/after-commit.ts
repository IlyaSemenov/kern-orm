// Callbacks that run after the commit of a transaction: which level holds them until then, and how they run.

import { AsyncLocalStorage } from "node:async_hooks"

import { reportError } from "../utils/handler"

import type { TransactionLevel } from "./level/state"

/** Callback of `afterCommit`; its type rejects an unbound query, which would execute nothing. */
export type AfterCommitCallback = () => void | PromiseLike<unknown>

/** Receives an error of a callback of `afterCommit`, see `onAfterCommitError` of `createDatabase`. */
export type AfterCommitErrorHandler = (error: unknown) => void

/** Tells whether the transaction of `level` can run callbacks after its commit: an external one can only when its owner takes them. */
export function canRunAfterCommit(level: TransactionLevel): boolean {
  let root = level
  while (root.savepoint) {
    root = root.parent!
  }
  return !root.external || root.passToOwner !== undefined
}

/** Makes `level` hold `callback` until it ends, or passes it to the owner of an external transaction at once. */
export function addAfterCommitCallback(
  level: TransactionLevel,
  callback: AfterCommitCallback,
): void {
  if (level.external) {
    level.passToOwner!(callback)
  } else {
    ;(level.afterCommit ??= []).push(callback)
  }
}

/**
 * Passes the callbacks of a released savepoint `level` to its enclosing level, whose end now decides whether they run.
 *
 * A level of the test helpers takes none: there, `level` is the outermost transaction of the code under test, after which its callbacks run as after a commit.
 * `level` keeps no reference to the callbacks that it passed, since late code, such as a timer, may keep the level itself.
 */
export function passAfterCommitCallbacks(level: TransactionLevel): void {
  const parent = level.parent!
  const callbacks = level.afterCommit
  if (!callbacks || !parent.inTransaction) {
    return
  }
  level.afterCommit = undefined
  if (!parent.external && !parent.afterCommit) {
    parent.afterCommit = callbacks
    return
  }
  for (const callback of callbacks) {
    addAfterCommitCallback(parent, callback)
  }
}

/**
 * Takes the callbacks that `level` holds after its transaction has committed, and runs them one after another, each in the current async context, also after one that entered another context.
 *
 * It resolves once all of them settled, and never rejects, see `runAfterCommitCallback`.
 */
export async function runAfterCommitCallbacks(
  level: TransactionLevel,
  onAfterCommitError: AfterCommitErrorHandler | undefined,
): Promise<void> {
  const callbacks = level.afterCommit!
  level.afterCommit = undefined
  for (const callback of callbacks) {
    // `enterWith` in a callback would otherwise change the context of the later ones, such as the tenant whose database they use.
    // A snapshot for each callback, since Node.js with `--no-async-context-frame` keeps such a change in the snapshot.
    await AsyncLocalStorage.snapshot()(() => runAfterCommitCallback(callback, onAfterCommitError))
  }
}

/** Runs `callback` and passes its error to `onAfterCommitError`, or to `console.error` without one, rather than rejecting. */
export async function runAfterCommitCallback(
  callback: AfterCommitCallback,
  onAfterCommitError: AfterCommitErrorHandler | undefined,
): Promise<void> {
  try {
    await callback()
  } catch (error) {
    // Rejecting would look like a transaction that did not commit: contributing/decisions/transactions/after-commit-callbacks.md
    reportError(error, "a callback of afterCommit failed", onAfterCommitError, "onAfterCommitError")
  }
}
