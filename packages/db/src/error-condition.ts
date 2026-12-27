// Predicates that tell a `QueryError` by the name of its PostgreSQL condition rather than by its SQLSTATE, including shortcuts for violations of unique constraints and foreign keys.

import { QueryError } from "./driver-error"
import { conditionsByCode } from "./error-condition-codes"

type ConditionsByCode = typeof conditionsByCode

/** Name of a condition of PostgreSQL errors, such as `unique_violation`, or of a class of them, such as `integrity_constraint_violation`. */
export type QueryErrorCondition = ConditionsByCode[keyof ConditionsByCode]

/**
 * SQLSTATE codes of each condition, with every code of its class for the condition of a class.
 *
 * TypeScript computes the map once, whereas a mapped type of the table for each condition would cost a check of another condition about 70 times as many instantiations.
 */
type CodesByCondition = {
  [K in keyof ConditionsByCode as ConditionsByCode[K]]: K extends `${infer Class}000`
    ? `${Class}${string}`
    : K
}

/** SQLSTATE codes of the condition `C`, with every code of its class for the condition of a class. */
export type QueryErrorCode<C extends QueryErrorCondition> = CodesByCondition[C]

/**
 * Tells whether `error` is a `QueryError` of `condition`, including a `QueryError` of another copy of kern-db.
 *
 * The condition of a class, such as `integrity_constraint_violation`, matches every error of its class, as in PL/pgSQL.
 */
export function isQueryError<C extends QueryErrorCondition>(
  error: unknown,
  condition: C,
  // The narrowed `code` keeps a `QueryError` where the check fails: a predicate of `QueryError` alone would narrow it to `never` there.
): error is QueryError & { readonly code: QueryErrorCode<C> } {
  if (!(error instanceof QueryError)) {
    return false
  }
  const conditions: Readonly<Record<string, string>> = conditionsByCode
  // A code that the table lacks, such as of a later version of PostgreSQL, matches only the condition of its class.
  return (
    conditions[error.code] === condition || conditions[`${error.code.slice(0, 2)}000`] === condition
  )
}

/** `QueryError` of a violated unique constraint or index. */
export type UniqueViolation = QueryError & { readonly code: QueryErrorCode<"unique_violation"> }

/**
 * Tells whether `error` is a `QueryError` of a violated unique constraint `constraint`, such as `form_name_key`, including a `QueryError` of another copy of kern-db.
 *
 * The name of a unique index that is not a constraint matches too: PostgreSQL gives it as the name of the constraint.
 */
export function isUniqueViolation<N extends string>(
  error: unknown,
  constraint: N,
  // Narrowing `constraint` keeps an error that a check of the condition narrowed by its code alone where the check of the name fails.
): error is UniqueViolation & { readonly constraint: N }
// Keep the unary overload last so a generic consumer of the predicate infers the guard for any constraint.
/** Tells whether `error` is a `QueryError` of the condition `unique_violation`, of any constraint or index, including a `QueryError` of another copy of kern-db. */
export function isUniqueViolation(error: unknown): error is UniqueViolation
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  // The code rather than `isQueryError`, so that a bundle of an application that calls only this predicate leaves out the table of the conditions.
  return (
    error instanceof QueryError &&
    error.code === "23505" &&
    (constraint === undefined || error.constraint === constraint)
  )
}

/** `QueryError` of a violated foreign key. */
export type ForeignKeyViolation = QueryError & {
  readonly code: QueryErrorCode<"foreign_key_violation" | "restrict_violation">
}

/**
 * Checks whether `error` is a `QueryError` for a violation of the foreign key named `constraint`, such as `form_field_form_id_fkey`.
 *
 * It matches both an insert that references a missing record and a delete blocked by `ON DELETE RESTRICT` or `NO ACTION`.
 * It also recognizes a `QueryError` of another copy of kern-db.
 */
export function isForeignKeyViolation<N extends string>(
  error: unknown,
  constraint: N,
): error is ForeignKeyViolation & { readonly constraint: N }
// The unary overload is last for the same reason as that of `isUniqueViolation`.
/**
 * Checks whether `error` is a `QueryError` for any foreign key violation.
 *
 * It matches the conditions `foreign_key_violation` and `restrict_violation`.
 * It also recognizes a `QueryError` of another copy of kern-db.
 */
export function isForeignKeyViolation(error: unknown): error is ForeignKeyViolation
export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  // PostgreSQL 18 and newer give `RESTRICT` a code of its own, `23001`, and earlier ones give it `23503`; see contributing/decisions/drivers/error-conditions.md.
  // The codes are compared here for the same reason as in `isUniqueViolation`.
  return (
    error instanceof QueryError &&
    (error.code === "23503" || error.code === "23001") &&
    (constraint === undefined || error.constraint === constraint)
  )
}
