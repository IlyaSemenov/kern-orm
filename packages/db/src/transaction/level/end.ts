// How a level ends, together with the levels nested in it.

import { passAfterCommitCallbacks } from "../after-commit"
import { TransactionStatement } from "../control"

import { endClientSavepoint } from "./client-savepoint"
import type { Cleanup, Rejection } from "./rejection"
import { combineRejections, suppress } from "./rejection"
import type { TransactionLevel } from "./state"
import { closeStarting, getSavepointName } from "./state"

const commitStatement = /* @__PURE__ */ new TransactionStatement("COMMIT")
const rollbackStatement = /* @__PURE__ */ new TransactionStatement("ROLLBACK")

/**
 * Ends `level` once, whoever ends it: later calls return the cleanup already started.
 *
 * Statements of the level and of all levels nested in it fail from the start of the cleanup, and the nested levels end before it.
 */
export function endLevel(
  level: TransactionLevel,
  commit: boolean,
  endedBy?: TransactionLevel["endedBy"],
): Promise<Cleanup> {
  if (level.cleanup) {
    return level.cleanup
  }
  level.endedBy = endedBy
  // A level reserved before its SAVEPOINT was sent has neither a savepoint nor a nested level to end.
  if (level.state === "reserved") {
    closeStarting(level)
    level.cleanup = Promise.resolve({})
    return level.cleanup
  }
  // Rejecting statements before COMMIT or ROLLBACK keeps late ones from queuing after it and running outside of the level.
  level.state = "closing"
  // Its waiters take their turns at once and reject, since the level no longer accepts statements.
  level.turns?.close()
  const nested = level.child && endLevel(level.child, false, "enclosing level")
  level.cleanup = cleanUpLevel(level, commit, nested)
  return level.cleanup
}

async function cleanUpLevel(
  level: TransactionLevel,
  commit: boolean,
  nested: Promise<Cleanup> | undefined,
): Promise<Cleanup> {
  const nestedCleanup = await nested
  const { parent } = level
  let cleanup: Cleanup
  if (level.session || level.external) {
    // A session ends without a statement of its own; the coordinator restores its settings when it releases its connection.
    // An external transaction ends without one too: its owner commits it or rolls it back.
    cleanup = {}
  } else if (level.savepoint) {
    cleanup = await endSavepoint(level, commit && !level.rollbackOnly)
    // Only a failure of its own statements leaves the parent in an unknown state; a nested failure was rolled back with the level.
    parent!.rollbackOnly ??= cleanup.rejection
  } else {
    // A session whose transaction fails to end keeps accepting statements unless its connection failed: PostgreSQL has ended a transaction whose COMMIT it rejected, such as for a deferred constraint.
    cleanup = await endTransaction(level, commit)
  }
  if (!commit || cleanup.rejection) {
    // Dropped rather than left unused: late code, such as a timer, may keep the level, and with it whatever the callbacks refer to.
    level.afterCommit = undefined
  }
  level.state = "closed"
  if (parent?.child === level) {
    parent.child = undefined
  }
  return { rejection: combineRejections(nestedCleanup?.rejection, cleanup) }
}

/**
 * Ends a transaction with `COMMIT` or `ROLLBACK`.
 *
 * A transaction whose watch recorded a `ConnectionError` rolls back instead of `COMMIT` and rejects with that error, as if its callback had rejected with it.
 */
async function endTransaction(level: TransactionLevel, commit: boolean): Promise<Cleanup> {
  const { connection, watch } = level
  // The statement may not have run, also when the callback caught its error, so COMMIT could commit the transaction without it.
  // Checking next to sending COMMIT, rather than when the callback settles, also covers the rejection of a statement that the callback did not await, which can come in between.
  const lost: Rejection | undefined =
    commit && watch?.failure ? { error: watch.failure.error } : undefined
  try {
    if (commit && !lost) {
      if (watch) {
        watch.phase = "commit"
      }
      const { command } = await connection.execute(commitStatement)
      // PostgreSQL rolls back a transaction with a failed statement on COMMIT, even when the callback caught the error.
      if (command !== "COMMIT") {
        return {
          rejection: { error: new Error("Transaction was rolled back: a statement in it failed") },
        }
      }
      return {}
    }
    await connection.execute(rollbackStatement)
    return lost ? { rejection: lost } : {}
  } catch (error) {
    return { rejection: suppress(error, lost, "Transaction rollback failed") }
  }
}

/**
 * Ends the savepoint of a nested level, releasing it on commit and rolling back to it otherwise.
 *
 * Before a release, it restores the settings that the level changed; a rollback restores them itself.
 * A level with a savepoint of the client of an external transaction ends that savepoint first, so the statements that end the level run on the connection of its enclosing level.
 * After a release, the enclosing level takes the callbacks of `afterCommit`; a rollback drops them.
 */
async function endSavepoint(level: TransactionLevel, commit: boolean): Promise<Cleanup> {
  const name = getSavepointName(level)
  const { connection } = level.parent!
  let rejection: Rejection | undefined
  if (commit && level.restore) {
    try {
      await level.connection.execute(level.restore)
    } catch (error) {
      rejection = { error }
    }
  }
  if (level.clientSavepoint) {
    // Also after a failed restore, so that the client does not wait for the end of its savepoint.
    const cleanup = await endClientSavepoint(level.clientSavepoint, commit && !rejection)
    rejection = combineRejections(rejection, cleanup)
  }
  if (rejection) {
    return { rejection }
  }
  try {
    if (!commit) {
      await connection.execute(new TransactionStatement(`ROLLBACK TO SAVEPOINT ${name}`))
    }
    await connection.execute(new TransactionStatement(`RELEASE SAVEPOINT ${name}`))
    if (commit) {
      // The owner of an external transaction may fail to take a callback; the release then fails, so that the transaction does not commit without it.
      passAfterCommitCallbacks(level)
    }
    return {}
  } catch (error) {
    return { rejection: { error } }
  }
}
