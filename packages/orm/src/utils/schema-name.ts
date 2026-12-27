import { checkIdentifierLength } from "kern-db/builder"

import type { KnownOptions } from "./options"

/** Options that the declarations of tables, views, and sequences share. */
export interface DeclarationOptions {
  /**
   * PostgreSQL schema of the object in every statement, whatever that of the `Db`, such as `billing` of a table that an application reads beside its own.
   *
   * Without it, the object is in the PostgreSQL schema of the `Db` that runs the statement.
   */
  readonly schemaName?: string
}

/** Names of the options that the declarations of tables, views, and sequences share. */
export const declarationOptions = { schemaName: true } satisfies KnownOptions<DeclarationOptions>

/** Returns the PostgreSQL schema in the options of the declaration that `subject` names in errors, such as `table "invoice"`, rejecting one that is not a non-empty string or that PostgreSQL would truncate. */
export function getDeclaredSchemaName(
  subject: string,
  options: DeclarationOptions | undefined,
): string | undefined {
  const schemaName = options?.schemaName
  if (schemaName !== undefined && (typeof schemaName !== "string" || schemaName === "")) {
    throw new TypeError(`The schemaName option of ${subject} must be a non-empty string`)
  }
  checkSchemaName(schemaName)
  return schemaName
}

/** Checks the length of the name of a PostgreSQL schema, if it is given. */
export function checkSchemaName(schemaName: string | undefined): void {
  if (schemaName !== undefined) {
    checkIdentifierLength("a PostgreSQL schema", schemaName)
  }
}
