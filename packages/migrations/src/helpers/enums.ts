import { identifier, joinSql, literal, sql, sqlText } from "kern-db"

import type { MigrationStep } from "../migration"

import { invertStep } from "./step"

/**
 * Builds a step that creates an enum type of `values` in their order, and drops it on rollback.
 *
 * `values` are the labels of the type as they are, which the step quotes.
 */
export function createEnum(name: string, values: readonly string[]): MigrationStep {
  const type = identifier(name)
  const labels = values.length === 0 ? sql`` : joinSql(values.map(literal))
  return {
    up: sqlText`CREATE TYPE ${type} AS ENUM (${labels})`,
    down: sqlText`DROP TYPE ${type}`,
  }
}

/** Builds a step that drops an enum type, and creates it again on rollback as `createEnum` of the same arguments does. */
export function dropEnum(name: string, values: readonly string[]): MigrationStep {
  return invertStep(createEnum(name, values))
}
