// The flag of `prepare` of queries, which lets a driver run their statements as prepared statements.

/**
 * Checks the argument of `prepare` of a query and returns it.
 *
 * It rejects a value other than a Boolean, such as the string `"false"`, which would otherwise read as `true`.
 */
export function checkPrepareFlag(enabled: unknown): boolean {
  if (typeof enabled !== "boolean") {
    throw new TypeError("prepare takes a Boolean, or no argument to prepare the statement")
  }
  return enabled
}
