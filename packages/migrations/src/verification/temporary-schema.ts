// Temporary schema in which migrations run to check them.

import type { Database, TransactionOptions } from "kern-db"
import { identifier, sqlText } from "kern-db"

import { createMigrationSearchPath } from "../target"

/** Temporary schema that `runInTemporarySchema` or `runInCommittedTemporarySchema` creates. */
export interface TemporarySchema {
  readonly name: string
  /** Role that created the schema, read before the migrations, which may set another role; the objects of the migrations belong to it. */
  readonly ownerName: string
}

/**
 * Creates the random name of a temporary schema.
 *
 * It keeps the checks of parallel processes from waiting for each other's schema, and occurs in no definition other than those that name the schema.
 */
export function createTemporarySchemaName(): string {
  return `kern_verify_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
}

/** Runs `callback` in a new schema `name`, whose search path is that of the migrations of the schema with `laterSchemas`, in a transaction that rolls back, nested in the enclosing one, if any. */
export async function runInTemporarySchema(
  database: Database,
  name: string,
  laterSchemas: readonly string[],
  callback: (schema: TemporarySchema) => Promise<void>,
): Promise<void> {
  await runRolledBack(
    database,
    async () => {
      const ownerName = await readCurrentRole(database)
      await createSchema(database, name)
      await callback({ name, ownerName })
    },
    { searchPath: createMigrationSearchPath(name, laterSchemas) },
  )
}

/**
 * Runs `callback` in a new schema `name` as `runInTemporarySchema` does, but in a session, which commits its changes, and then drops the schema, also when the callback fails.
 *
 * What the callback commits outside the schema stays.
 * A failure to drop the schema suppresses the error of the callback in a `SuppressedError`.
 */
export async function runInCommittedTemporarySchema(
  database: Database,
  name: string,
  laterSchemas: readonly string[],
  callback: (schema: TemporarySchema) => Promise<void>,
): Promise<void> {
  // Role that creates the schema, known once the session has started; a session that rejects leaves nothing to drop.
  let ownerName: string | undefined
  await using _dropped = {
    // It runs after the session, whose connection may be lost.
    async [Symbol.asyncDispose]() {
      if (ownerName !== undefined) {
        await dropSchema(database, name, ownerName)
      }
    },
  }
  await database.session(
    async () => {
      ownerName = await readCurrentRole(database)
      await createSchema(database, name)
      await callback({ name, ownerName })
    },
    { searchPath: createMigrationSearchPath(name, laterSchemas) },
  )
}

/** Reads the role that runs the statements of the current transaction or session. */
async function readCurrentRole(database: Database): Promise<string> {
  const { rows } = await database.execute({ text: "SELECT current_user", parameters: [] })
  return rows[0]![0]!
}

// The target may belong to a different copy of `kern-db`, so `createSchema` and `dropSchema` pass it scripts as text.

/** Creates schema `name`. */
async function createSchema(database: Database, name: string): Promise<void> {
  await database.script(sqlText`CREATE SCHEMA ${identifier(name)}`)
}

/** Drops schema `name` with its objects, if it exists, as role `ownerName`, since a migration may have left another role on a connection of the pool. */
async function dropSchema(database: Database, name: string, ownerName: string): Promise<void> {
  // PostgreSQL runs the script in one transaction, which ends its settings.
  // `client_min_messages` keeps it from sending a notice of each object that the drop cascades to.
  await database.script(sqlText`
    SET LOCAL ROLE ${identifier(ownerName)};
    SET LOCAL client_min_messages = warning;
    DROP SCHEMA IF EXISTS ${identifier(name)} CASCADE;
  `)
}

/** Value that a callback of `runRolledBack` throws to roll back its transaction after it succeeds. */
const rollbackSignal = Symbol("rollback")

/** Runs `callback` in a transaction, nested in the enclosing one, if any, and rolls it back after the callback succeeds too. */
export async function runRolledBack(
  database: Database,
  callback: () => Promise<void>,
  options?: TransactionOptions,
): Promise<void> {
  try {
    await database.transaction(async () => {
      await callback()
      throw rollbackSignal
    }, options)
  } catch (error) {
    if (error !== rollbackSignal) {
      throw error
    }
  }
}
