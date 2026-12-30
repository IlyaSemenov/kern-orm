// Hints in the errors of statements that may need a newer PostgreSQL server.

import type { Database, DriverResult } from "kern-db"
import { QueryError } from "kern-db"

import type { CompiledQuery } from "../compiler/postgres/compile"

/** Executes `compiled` on `database`, adding a hint to a grouping error that an older server may give for a nested query that repeats an expression of `groupBy`. */
export function executeStatement(
  database: Database,
  compiled: CompiledQuery,
): Promise<DriverResult> {
  // Other statements run without another promise.
  return compiled.nestsInExpressionGroups
    ? executeExpressionGroups(database, compiled)
    : database.execute(compiled)
}

async function executeExpressionGroups(
  database: Database,
  compiled: CompiledQuery,
): Promise<DriverResult> {
  try {
    return await database.execute(compiled)
  } catch (error) {
    if (error instanceof QueryError && error.code === "42803") {
      // Only a fact about versions, since every version gives this code for other mistakes too, such as a column that is not grouped, and only the parser of PostgreSQL can tell whether an expression repeats a key.
      throw addErrorHint(
        error,
        "PostgreSQL versions older than 19 reject a nested query that repeats an expression of groupBy",
      )
    }
    throw error
  }
}

/** Creates a copy of `error` whose message ends with `hint`. */
export function addErrorHint(error: QueryError, hint: string): QueryError {
  return new QueryError(`${error.message}; ${hint}`, {
    code: error.code,
    constraint: error.constraint,
    cause: error.cause,
  })
}
