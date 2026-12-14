import type { SelectQueryState } from "kern-orm"

/** State of a list of records, values or mapped items. */
export interface ListState extends SelectQueryState {
  readonly rows: "many"
  readonly guaranteed: false
  readonly aggregate: false
}

/** Page size policy shared by both pagination functions. */
export interface PaginationConfig {
  /** Page size when the client cannot choose one or omits it. */
  limit: number
  /** Upper bound on the page size, enabling client overrides. */
  maxLimit?: number
}

/** Rejects numbers that cannot identify a positive page or size exactly. */
export function checkPositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`)
  }
}

/** Resolves a requested size under the server's policy, leaving room for a continuation row. */
export function getLimit({ limit, maxLimit }: PaginationConfig, requested?: number): number {
  checkPositiveInteger("limit", limit)
  if (requested !== undefined) checkPositiveInteger("Requested limit", requested)
  if (maxLimit !== undefined) {
    checkPositiveInteger("maxLimit", maxLimit)
    limit = Math.min(requested ?? limit, maxLimit)
  }
  if (limit === Number.MAX_SAFE_INTEGER) {
    throw new RangeError("The page size must leave room for one more row")
  }
  return limit
}
