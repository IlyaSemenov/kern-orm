// State of a level of an ambient transaction or of a session: how it is created, and whether it accepts statements.

import type { ExternalSavepoint, IsolationLevel } from "../../database"
import type { Connection, SqlStatement } from "../../driver"
import type { SessionLocks } from "../advisory-lock"
import type { AfterCommitCallback } from "../after-commit"
import { ConnectionWatch } from "../connection-loss"
import type { TurnQueue } from "../test-levels/turns"

import type { Cleanup, Rejection } from "./rejection"

/** Transaction, savepoint nested in it, session, or external transaction, run by one callback in its own async context, a test fixture without a context, or an open test transaction whose context the callbacks of `run` share. */
export interface TransactionLevel {
  /**
   * Connection of the level, which the watch of a transaction of `transaction` or of a session wraps for the levels nested in it too.
   *
   * A savepoint has that of its enclosing level, until its `clientSavepoint` opens and gives one of its own.
   */
  connection: Connection
  /** Opens a savepoint of the client for a nested level; `undefined` except for an external transaction whose connection has `openSavepoint`, and for a level on such a savepoint. */
  openSavepoint: (() => Promise<ExternalSavepoint>) | undefined
  /** Watch of the connection of a session, or of a transaction of `transaction` that is not a savepoint; `undefined` for every other level. */
  readonly watch: ConnectionWatch | undefined
  /** Enclosing level: the transaction or savepoint of a savepoint, or the session of a transaction that runs on its connection. */
  readonly parent: TransactionLevel | undefined
  /** Number of enclosing levels of its transaction, which names the savepoint of a nested level. */
  readonly depth: number
  /** Whether the level is a session rather than a transaction or a savepoint: its statements run on its connection outside a transaction block. */
  readonly session: boolean
  /** Whether the level is a savepoint of its enclosing level rather than a session or a transaction of its own, which a level nested in a session is too. */
  readonly savepoint: boolean
  /** Savepoint of the client of an external transaction that the level opens inside its `SAVEPOINT`; `undefined` until then, and when its enclosing level opens none. */
  clientSavepoint: Promise<ExternalSavepoint> | undefined
  /** Whether the level is an external transaction: code outside the database started it on its connection and ends it, so the level sends no `BEGIN`, `COMMIT`, or `ROLLBACK`, and never releases the connection. */
  readonly external: boolean
  /**
   * Whether the level or an enclosing one is a transaction of `transaction` or an external transaction rather than a test transaction, the seed of a test fixture, or a test fixture.
   *
   * Code under test then starts a transaction of its own where it does in production, which runs as a savepoint of the test level.
   */
  readonly inTransaction: boolean
  /**
   * A level accepts statements only while `open`; it is `starting` until its `BEGIN` or `SAVEPOINT` and its settings complete, and a session until its settings do.
   *
   * A nested level is `reserved` before `starting` while it checks the isolation level of its transaction, before its `SAVEPOINT` is sent, so ending it sends nothing.
   */
  state: "reserved" | "starting" | "open" | "closing" | "closed"
  /** Active nested level, reserved before its `SAVEPOINT` is sent. */
  child: TransactionLevel | undefined
  /** Failure to end a nested level: the statement may not have reached PostgreSQL, so this level can only roll back. */
  rollbackOnly: Rejection | undefined
  /** The single cleanup of the level, started by whoever ends it first. */
  cleanup: Promise<Cleanup> | undefined
  /** Why something other than its callback ended the level, which its rejection reports. */
  endedBy: "enclosing level" | "preemption" | "abort" | undefined
  /** Statement that restores the values that the settings of a savepoint or of a session replaced, sent before the `RELEASE` of the savepoint or before the connection of the session is released. */
  restore: SqlStatement | undefined
  /** Isolation level of the transaction, such as `read committed`, when it is known: given to its `BEGIN`, or read for a nested level. */
  isolation: string | undefined
  /** Advisory locks that a session took with `tryLock`, which it releases before its connection returns to the driver; `undefined` for every other level and for a session before its first `tryLock`. */
  locks: SessionLocks | undefined
  /**
   * Turns on the connection of a level of the test helpers that code runs in, such as a test transaction; `undefined` for every other level.
   *
   * Its statements and nested levels wait for their turn instead of rejecting while it has a nested level.
   */
  turns: TurnQueue | undefined
  /** Callbacks of `afterCommit` that the level holds until it ends, in the order in which they run; `undefined` before the first one, and always for a level outside `transaction` and for an external transaction. */
  afterCommit: AfterCommitCallback[] | undefined
  /** Passes a callback of `afterCommit` to the owner of an external transaction, which commits it; `undefined` when its connection takes none, and for every other level. */
  readonly passToOwner: ((callback: AfterCommitCallback) => void) | undefined
}

/**
 * Creates the state of a `starting` level on `connection`: a savepoint of `parent`, or a transaction, in the session `parent` if given.
 *
 * It sends no SQL and does not reserve the level as the `child` of `parent`; the caller does both.
 * `transaction` tells whether the level is a transaction of `transaction` rather than a level of the test helpers.
 * A transaction of `transaction` that is not a savepoint watches its connection for a `ConnectionError`.
 * `isolation` is the isolation level that a level that is not a savepoint begins with.
 */
export function createLevel(
  connection: Connection,
  parent: TransactionLevel | undefined,
  transaction: boolean,
  isolation?: IsolationLevel,
): TransactionLevel {
  const enclosing = parent && !parent.session ? parent : undefined
  const watch = transaction && !enclosing ? new ConnectionWatch(connection) : undefined
  return {
    connection: watch ?? connection,
    openSavepoint: undefined,
    watch,
    parent,
    depth: enclosing ? enclosing.depth + 1 : 0,
    session: false,
    savepoint: enclosing !== undefined,
    clientSavepoint: undefined,
    external: false,
    inTransaction: transaction || (enclosing?.inTransaction ?? false),
    state: "starting",
    child: undefined,
    rollbackOnly: undefined,
    cleanup: undefined,
    endedBy: undefined,
    restore: undefined,
    isolation: enclosing ? enclosing.isolation : isolation,
    locks: undefined,
    turns: undefined,
    afterCommit: undefined,
    passToOwner: undefined,
  }
}

/**
 * Creates the state of a `starting` external transaction: a transaction that code outside the database started on `connection` and ends itself.
 *
 * It sends no SQL, since the transaction has started, and counts as a transaction of `transaction`, since the database cannot tell a transaction of the tests of its owner.
 * It does not watch its connection: its owner decides how the transaction ends, so the level passes a `ConnectionError` as it is.
 * `passToOwner` passes a callback of `afterCommit` to the owner, if the owner takes them.
 */
export function createExternalLevel(
  connection: ExternalSavepoint["connection"],
  passToOwner: TransactionLevel["passToOwner"],
): TransactionLevel {
  return {
    ...createExternalLevelConnection(connection),
    watch: undefined,
    parent: undefined,
    depth: 0,
    session: false,
    savepoint: false,
    clientSavepoint: undefined,
    external: true,
    inTransaction: true,
    state: "starting",
    child: undefined,
    rollbackOnly: undefined,
    cleanup: undefined,
    endedBy: undefined,
    restore: undefined,
    isolation: undefined,
    locks: undefined,
    turns: undefined,
    afterCommit: undefined,
    passToOwner,
  }
}

/** Creates the connection of an external level, or of a level on a savepoint of its client, and the function that opens a savepoint for a level nested in it. */
export function createExternalLevelConnection(
  connection: ExternalSavepoint["connection"],
): Pick<TransactionLevel, "connection" | "openSavepoint"> {
  return {
    connection: {
      execute: statement => connection.execute(statement),
      executeScript: text => connection.executeScript(text),
      // The connection belongs to the owner of the transaction, so no level releases it.
      release() {},
    },
    openSavepoint: connection.openSavepoint && (() => connection.openSavepoint!()),
  }
}

/** Name of the savepoint of a nested level; a level has at most one nested level, so the depth makes it unique. */
export function getSavepointName(level: TransactionLevel): string {
  return `kern_${level.depth}`
}

/** Closes a level whose `SAVEPOINT` or `BEGIN` was not sent or failed, freeing its parent for other statements. */
export function closeStarting(level: TransactionLevel): void {
  level.state = "closed"
  if (level.parent?.child === level) {
    level.parent.child = undefined
  }
}

/**
 * Creates the error of `operation` on a level that rejects statements and nested levels, or returns `undefined` when it accepts them.
 *
 * A level that can only roll back keeps the failure of its nested level as the cause.
 */
export function createUnavailableError(
  level: TransactionLevel,
  operation: string,
): Error | undefined {
  if (level.session) {
    return createSessionUnavailableError(level, operation)
  }
  if (level.state !== "open") {
    return new Error(
      level.external
        ? `Cannot ${operation}: the callback of its external transaction is already finished`
        : `Cannot ${operation}: its transaction is already finished`,
    )
  }
  // PostgreSQL would run them inside the savepoint of the nested level.
  if (level.child) {
    return new Error(`Cannot ${operation}: a nested transaction is running; await it first`)
  }
  if (level.rollbackOnly) {
    return new Error(
      `Cannot ${operation}: a nested transaction failed to end, so the transaction can only roll back`,
      { cause: level.rollbackOnly.error },
    )
  }
  return undefined
}

/** Creates the error of `operation` on a session that rejects statements and transactions, or returns `undefined` when it accepts them. */
function createSessionUnavailableError(
  level: TransactionLevel,
  operation: string,
): Error | undefined {
  if (level.state !== "open") {
    return new Error(`Cannot ${operation}: its session is already finished`)
  }
  // PostgreSQL would run them inside the transaction.
  if (level.child) {
    return new Error(`Cannot ${operation}: a transaction of the session is running; await it first`)
  }
  // The connection may be lost, and a client that reconnected would run the statement without the settings of the session.
  const failure = level.watch?.failure
  if (failure) {
    return new Error(
      `Cannot ${operation}: the connection of the session failed, so the session accepts no more statements`,
      { cause: failure.error },
    )
  }
  return undefined
}
