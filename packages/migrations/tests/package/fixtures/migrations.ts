// Uses the entry point of `kern-migrations` without connecting to a database.

import type { MigrationStep, MigrationTarget } from "kern-migrations"
import {
  addColumn,
  defineMigration,
  defineMigrations,
  literal,
  migrate,
  MigrationError,
} from "kern-migrations"

export const migration = defineMigration({
  up: "CREATE TABLE form (id integer)",
  down: "DROP TABLE form",
})

// `literal` of the entry point is of the copy of `kern-db` whose fragments the helpers take.
export const addName = addColumn("form", "name", {
  definition: "text NOT NULL",
  initialDefault: literal("Acme"),
})

export const migrations = defineMigrations(
  {
    "./migrations/0002_drop_form.ts": async () => ({ up: "DROP TABLE form" }),
    "0001_create_form": migration,
  },
  { searchPath: ["extensions"] },
)

// Its inferred type names a variant of a step.
export function requireDown(step: MigrationStep) {
  if (step.down === undefined) {
    throw new Error("The step has no down")
  }
  return step
}

export const migrateTarget = (target: MigrationTarget) => migrate(target, migrations)

const steps = await migrations.load("0001_create_form")
const error = await migrations.load("0002_drop_form").catch((error: unknown) => error)
if (!(error instanceof MigrationError)) {
  throw new Error("Expected a MigrationError")
}
console.log(
  JSON.stringify({
    keys: migrations.keys,
    steps,
    addName: addName.up,
    loadError: { name: error.name, key: error.key, message: error.message },
  }),
)
