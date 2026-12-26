// Exports values of inferred types from a module that imports only `kern-migrations/testing`, as a module of shared migration tests does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-migrations through the modules that `kern-migrations/testing` loads.

import { defineMigrationTest, verifyMigrations } from "kern-migrations/testing"

/** Copy of a migration test, whose declaration names the parameters of its callbacks; see the file header. */
export const migrationTest = { ...defineMigrationTest("creates no forms", { assertUp() {} }) }

/** Verifies a history, whose declaration names the target and the history; see the file header. */
export const verify = (...args: Parameters<typeof verifyMigrations>) => {
  const [target, history] = args
  return { target, history, verified: verifyMigrations(...args) }
}
