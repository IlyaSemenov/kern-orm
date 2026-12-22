import { QueryError } from "kern-db"
import pg from "pg"

/** Fields of an error of `pg` with their names in the native errors of the drivers: those of `pg` itself, which Bun SQL shares, and those of postgres.js. */
const errorFields = {
  severity: ["severity"],
  detail: ["detail"],
  hint: ["hint"],
  position: ["position"],
  internalPosition: ["internalPosition", "internal_position"],
  internalQuery: ["internalQuery", "internal_query"],
  where: ["where"],
  schema: ["schema", "schema_name"],
  table: ["table", "table_name"],
  column: ["column", "column_name"],
  dataType: ["dataType", "data_type_name"],
  file: ["file"],
  line: ["line"],
  routine: ["routine"],
} satisfies Partial<Record<keyof pg.DatabaseError, string[]>>

/**
 * Converts the error of a statement that PostgreSQL rejected to the `DatabaseError` of `pg`, whose `cause` is the error of Kern, and returns any other error as it is.
 *
 * It sets every field, also one without a value: Objection recognizes an error of PostgreSQL by the presence of `internalQuery` and `table`.
 */
export function toPgError(error: unknown): unknown {
  if (!(error instanceof QueryError)) {
    return error
  }
  const source = (error.cause ?? {}) as Record<string, unknown>
  const target = new pg.DatabaseError(error.message, 0, "error")
  target.cause = error
  target.code = error.code
  target.constraint = error.constraint
  for (const field in errorFields) {
    // PostgreSQL gives every field as a string, while an `Error` of Bun has numbers of its own in `line` and `column`.
    const name = errorFields[field as keyof typeof errorFields].find(
      name => typeof source[name] === "string",
    )
    ;(target as unknown as Record<string, unknown>)[field] = name && source[name]
  }
  return target
}
