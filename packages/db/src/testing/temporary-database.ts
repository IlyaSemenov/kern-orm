// Test helper that creates PostgreSQL databases for tests whose transactions commit.

import type { StatementExecutor } from "../driver"
import { createStatement } from "../driver"
import { quoteIdentifier } from "../identifier"

/** Options of `createTemporaryDatabase`. */
interface TemporaryDatabaseOptions {
  /** Name of the database to copy, to which nothing may be connected; without it, the new database is empty. */
  template?: string
}

/** PostgreSQL database created by `createTemporaryDatabase`. */
export interface TemporaryDatabase extends AsyncDisposable {
  /** Name of the database, to connect to it. */
  readonly name: string
  /** Drops the database, closing the connections that are still open to it; it does nothing when the database is already dropped. */
  drop(): Promise<void>
}

/**
 * Creates a PostgreSQL database with a random name that starts with `kern_test_`, empty or a copy of `template`.
 *
 * `server` creates and drops it outside a transaction, connected to another database of the server by a role with `CREATEDB`.
 */
export async function createTemporaryDatabase(
  server: StatementExecutor,
  options: TemporaryDatabaseOptions = {},
): Promise<TemporaryDatabase> {
  // A random name keeps the test processes that share a server apart.
  const name = `kern_test_${crypto.randomUUID().replaceAll("-", "")}`
  // PostgreSQL copies `template1` by default, which may hold objects that were added to it on the server.
  const template = options.template ?? "template0"
  await server.execute(
    createStatement(
      `CREATE DATABASE ${quoteIdentifier(name)} TEMPLATE ${quoteIdentifier(template)}`,
    ),
  )
  let dropped = false
  const drop = async () => {
    // PostgreSQL sends a notice for a missing database, which some clients print.
    if (dropped) {
      return
    }
    await server.execute(
      createStatement(`DROP DATABASE IF EXISTS ${quoteIdentifier(name)} WITH (FORCE)`),
    )
    dropped = true
  }
  return { name, drop, [Symbol.asyncDispose]: drop }
}
