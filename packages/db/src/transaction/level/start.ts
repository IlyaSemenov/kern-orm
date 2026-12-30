// How a level starts: the statement that begins a transaction, and the start of a nested level.

import type { IsolationLevel } from "../../database"
import type { SqlStatement } from "../../driver"
import { createStatement } from "../../driver"
import { TransactionStatement } from "../control"
import type { LevelSetting } from "../settings"
import { applySettings } from "../settings"

import { openClientSavepoint } from "./client-savepoint"
import { endLevel } from "./end"
import { combineRejections, suppressAbortReason } from "./rejection"
import type { TransactionLevel } from "./state"
import { closeStarting, createLevel, getSavepointName } from "./state"

/** Options of starting a level; the options of a test transaction and of a test fixture pass as they are, so their fields keep these names. */
export interface LevelOptions {
  /** Abort signal of a test level. */
  readonly signal?: AbortSignal
  /** Settings that the level sets until it ends. */
  readonly settings?: readonly LevelSetting[]
  /** Isolation level of the transaction of the level. */
  readonly isolation?: IsolationLevel
  /** Whether the level is read-only. */
  readonly readOnly?: boolean
  /** Whether the transaction of the level is deferrable; a nested level ignores it. */
  readonly deferrable?: boolean
}

/** Options of a level started without options, shared so that such a start allocates none. */
export const noLevelOptions: LevelOptions = {}

const beginStatement = /* @__PURE__ */ new TransactionStatement("BEGIN")
const isolatedBeginStatements: Readonly<Record<IsolationLevel, SqlStatement>> = {
  "read committed": /* @__PURE__ */ new TransactionStatement(
    "BEGIN ISOLATION LEVEL READ COMMITTED",
  ),
  "repeatable read": /* @__PURE__ */ new TransactionStatement(
    "BEGIN ISOLATION LEVEL REPEATABLE READ",
  ),
  serializable: /* @__PURE__ */ new TransactionStatement("BEGIN ISOLATION LEVEL SERIALIZABLE"),
}
// `SELECT` takes the snapshot of the transaction before it changes the mode, unlike `SET TRANSACTION READ ONLY`.
// With a first snapshot taken in the read-only mode, PostgreSQL may skip the tracking of conflicts for the whole serializable transaction, also for the later writes of the enclosing level.
const setReadOnlyStatement = /* @__PURE__ */ createStatement(
  "SELECT set_config('transaction_read_only', 'on', true)",
)
const setReadWriteStatement = /* @__PURE__ */ createStatement(
  "SELECT set_config('transaction_read_only', 'off', true)",
)
const readIsolationStatement = /* @__PURE__ */ createStatement(
  "SELECT current_setting('transaction_isolation')",
)

/**
 * Statement that starts the transaction of a level that is not a savepoint, a transaction of `transaction`, a test transaction, or the first test fixture, at `isolation` and in the modes of `readOnly` and `deferrable`, each if given.
 *
 * `BEGIN` sets them, since PostgreSQL does not let a transaction change its isolation level, leave the read-only mode, or become deferrable after its first query.
 */
export function getBeginStatement({
  isolation,
  readOnly,
  deferrable,
}: Pick<LevelOptions, "isolation" | "readOnly" | "deferrable">): SqlStatement {
  const statement = isolation ? isolatedBeginStatements[isolation] : beginStatement
  if (readOnly === undefined && deferrable === undefined) {
    return statement
  }
  let { text } = statement
  if (readOnly !== undefined) {
    text += readOnly ? " READ ONLY" : " READ WRITE"
  }
  if (deferrable !== undefined) {
    text += deferrable ? " DEFERRABLE" : " NOT DEFERRABLE"
  }
  return new TransactionStatement(text)
}

/**
 * Starts a nested level of `parent` with the settings of `options`, at the isolation level of its transaction, rejecting when it cannot start.
 *
 * `transaction` tells whether the level is a transaction of `transaction` rather than a level of the test helpers.
 * A level whose `isolation` differs from that of its transaction rejects without `SAVEPOINT`, since PostgreSQL sets the isolation level only for a whole transaction.
 * A level with `readOnly` sets its mode after its `SAVEPOINT`, and PostgreSQL rejects `readOnly: false` in a read-only transaction.
 * It ignores `deferrable`, which PostgreSQL sets only for a whole transaction: contributing/decisions/transactions/deferrable-of-nested-transactions.md
 * When opening the savepoint of the client, setting the mode, or applying the settings fails, the level first rolls back to its `SAVEPOINT`.
 * Aborted by `signal` while it checks `isolation`, it rejects with the reason without `SAVEPOINT`.
 * The failure suppresses the reason of `signal` when the signal aborted before it.
 */
export async function startNestedLevel(
  parent: TransactionLevel,
  transaction: boolean,
  { signal, settings, isolation, readOnly }: LevelOptions = noLevelOptions,
): Promise<TransactionLevel> {
  // Reserving the level before SAVEPOINT is sent keeps statements of the parent from running inside it.
  const level = createLevel(parent.connection, parent, transaction)
  parent.child = level
  if (isolation) {
    // Ending the level before its SAVEPOINT is sent must not roll back to a savepoint that does not exist.
    level.state = "reserved"
    await checkIsolation(level, isolation, signal)
    // A level that its enclosing level ended during the check must not create its savepoint.
    if (level.cleanup) {
      return level
    }
    if (signal?.aborted) {
      closeStarting(level)
      throw signal.reason
    }
    level.state = "starting"
  }
  try {
    await level.connection.execute(new TransactionStatement(`SAVEPOINT ${getSavepointName(level)}`))
  } catch (error) {
    if (!level.cleanup) {
      closeStarting(level)
      throw suppressAbortReason(error, signal)
    }
    // Its enclosing level ended while SAVEPOINT was running and started its cleanup.
    throw suppressAbortReason(combineRejections({ error }, await level.cleanup)!.error, signal)
  }
  const { openSavepoint } = parent
  if (openSavepoint || readOnly !== undefined || settings) {
    try {
      if (openSavepoint) {
        await openClientSavepoint(level, openSavepoint)
      }
      if (readOnly !== undefined) {
        await setReadOnly(level, readOnly)
      }
      if (settings) {
        await applySettings(level, settings)
      }
    } catch (error) {
      // Its enclosing level may have ended it meanwhile, and then this awaits the cleanup already started.
      throw suppressAbortReason(
        combineRejections({ error }, await endLevel(level, false))!.error,
        signal,
      )
    }
  }
  return level
}

/**
 * Sets the access mode of a nested `level` whose `SAVEPOINT` completed, unless its cleanup has started; PostgreSQL rejects `readOnly: false` in a read-only transaction.
 *
 * PostgreSQL restores the mode of the enclosing level by itself at `RELEASE` and `ROLLBACK TO`, so unlike a setting, the level does not restore it.
 */
async function setReadOnly(level: TransactionLevel, readOnly: boolean): Promise<void> {
  // After the rollback that the cleanup has queued, the statement would change the mode of the enclosing level.
  if (!level.cleanup) {
    await level.connection.execute(readOnly ? setReadOnlyStatement : setReadWriteStatement)
  }
}

/**
 * Checks that the transaction of a `reserved` nested `level` runs at `isolation`, and rejects otherwise, closing the level.
 *
 * A failure suppresses the reason of `signal` when the signal aborted before it.
 * A level that its enclosing level ended during the check returns with its cleanup started.
 */
async function checkIsolation(
  level: TransactionLevel,
  isolation: IsolationLevel,
  signal: AbortSignal | undefined,
): Promise<void> {
  let actual = level.isolation
  if (!actual) {
    try {
      actual = (await level.connection.execute(readIsolationStatement)).rows[0]![0]!
    } catch (error) {
      if (!level.cleanup) {
        closeStarting(level)
      }
      throw suppressAbortReason(error, signal)
    }
    // A transaction keeps its isolation level once its first query runs, so its later nested levels need not read it again.
    level.parent!.isolation = actual
    level.isolation = actual
    if (level.cleanup) {
      return
    }
  }
  if (actual !== isolation) {
    closeStarting(level)
    throw suppressAbortReason(
      new Error(
        `Cannot start a nested transaction at isolation level ${isolation}: its transaction runs at ${actual}, and PostgreSQL sets the isolation level of a whole transaction`,
      ),
      signal,
    )
  }
}
