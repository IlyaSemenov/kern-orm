// Exports values of inferred types from a module that imports only `kern-migrations/cli`, as a module of a shared command line does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-migrations through the modules that `kern-migrations/cli` loads.

import { runMigrationCli } from "kern-migrations/cli"

/** Runs the command line, whose declaration names the target and the history; see the file header. */
export const run = (...args: Parameters<typeof runMigrationCli>) => {
  const [target, history] = args
  return { target, history, finished: runMigrationCli(...args) }
}
