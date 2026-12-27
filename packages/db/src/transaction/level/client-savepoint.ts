// Savepoints that the client of an external transaction opens for the levels nested in it, see `openSavepoint` of `ExternalConnection`.

import type { ExternalSavepoint } from "../../database"

import type { Cleanup } from "./rejection"
import type { TransactionLevel } from "./state"
import { createExternalLevelConnection } from "./state"

/** Opens the savepoint of the client for a level whose `SAVEPOINT` completed, and moves the level to its connection, unless the cleanup of the level has started. */
export async function openClientSavepoint(
  level: TransactionLevel,
  openSavepoint: () => Promise<ExternalSavepoint>,
): Promise<void> {
  // The cleanup has already sent its statements, so a savepoint opened now would stay open.
  if (level.cleanup) {
    return
  }
  // The `SAVEPOINT` around it stays, since the client may leave its savepoint open, see contributing/decisions/transactions/external-transactions.md.
  // A cleanup that starts meanwhile waits for the savepoint and ends it.
  level.clientSavepoint = openSavepoint()
  const savepoint = await level.clientSavepoint
  Object.assign(level, createExternalLevelConnection(savepoint.connection))
}

/**
 * Ends the savepoint of the client of a level, keeping its changes on `commit` and undoing them otherwise.
 *
 * It returns the failure rather than rejects, and nothing for a savepoint that failed to open, whose error the start of the level reports.
 */
export async function endClientSavepoint(
  opening: Promise<ExternalSavepoint>,
  commit: boolean,
): Promise<Cleanup> {
  let savepoint
  try {
    savepoint = await opening
  } catch {
    return {}
  }
  try {
    await (commit ? savepoint.release() : savepoint.rollback())
    return {}
  } catch (error) {
    return { rejection: { error } }
  }
}
