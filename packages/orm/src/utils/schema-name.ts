import { checkIdentifierLength } from "kern-db/builder"

/** Checks the length of the name of a PostgreSQL schema, if it is given. */
export function checkSchemaName(schemaName: string | undefined): void {
  if (schemaName !== undefined) {
    checkIdentifierLength("a PostgreSQL schema", schemaName)
  }
}
