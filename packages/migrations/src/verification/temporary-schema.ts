// Temporary schema in which migrations run to check them.

import type { Database, TransactionOptions } from "kern-db"
import { identifier, sqlText } from "kern-db"

import { createMigrationSearchPath } from "../target"

/** Temporary schema that `runInTemporarySchema` creates. */
export interface TemporarySchema {
  readonly name: string
  /** Role that created the schema, read before the migrations, which may set another role; the objects of the migrations belong to it. */
  readonly ownerName: string
}

/**
 * Runs `callback` in a new schema with a random name, whose search path is that of the migrations of the schema with `laterSchemas`, in a transaction that rolls back, nested in the enclosing one, if any.
 *
 * The random name keeps the checks of parallel processes from waiting for each other's schema, and occurs in no definition other than those that name the schema.
 */
export async function runInTemporarySchema(
  database: Database,
  laterSchemas: readonly string[],
  callback: (schema: TemporarySchema) => Promise<void>,
): Promise<void> {
  const name = `kern_verify_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
  await runRolledBack(
    database,
    async () => {
      const { rows } = await database.execute({ text: "SELECT current_user", parameters: [] })
      // The target may belong to a different copy of `kern-db`, so pass it the script as text.
      await database.script(sqlText`CREATE SCHEMA ${identifier(name)}`)
      await callback({ name, ownerName: rows[0]![0]! })
    },
    { searchPath: createMigrationSearchPath(name, laterSchemas) },
  )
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
