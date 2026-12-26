// Names of SQL types in statements: the PostgreSQL schema that qualifies them, and whether two types name one SQL type.

import { followsSchema } from "kern-db/builder"

import type { AnyType } from "./type"

// contributing/decisions/schemas/postgresql-schema-of-an-enum.md
/**
 * Returns `name`, the `castType` or `sqlType` of `type`, as a statement names it: a name that follows the schema, such as of an enum named without one, starts with `schemaPrefix`.
 *
 * `schemaPrefix` is that of the statement, whatever the schema of a table, since a cast, such as of `param`, knows no table.
 */
export function qualifyTypeName(
  type: AnyType,
  name: string,
  schemaPrefix: string | undefined,
): string {
  return schemaPrefix !== undefined && followsSchema(type) ? schemaPrefix + name : name
}

/**
 * Tells whether two types are one SQL type in every statement, whatever their type parameters and the JavaScript representation of their values.
 *
 * An enum named without a schema and a type of `defineType` of the same name can be types of two schemas.
 */
export function haveOneSqlType(left: AnyType, right: AnyType): boolean {
  return left.castType === right.castType && followsSchema(left) === followsSchema(right)
}
