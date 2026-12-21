import type { Migration, MigrationStep, SchemaAdoption } from "../migration"
import { findStepProblem } from "../migration"

import { combineSteps } from "./step"

/** Options of `adoptOrCreate`. */
export interface AdoptOrCreateOptions {
  /** Migration that builds the schema. */
  migration: Migration
  /** When to adopt an existing schema instead of running `migration`, and how. */
  adopt: SchemaAdoption
}

/**
 * Builds the step of a first migration that takes over existing schemas, such as those that another migrator built: `migrate` runs `migration` on a new database, and adopts the existing schema when `adopt.when` returns `true`.
 *
 * To adopt a schema, `migrate` runs `adopt.up`, if any, checks that the schema has the structure that `migration` builds, unless `adopt.checkStructure` is `false`, and records the migration as applied; it fails with the differences that `adopt.acceptDifference` does not accept, if any.
 *
 * For the check, it runs `migration` in a temporary schema of that database and rolls it back, so the SQL of `migration` must not name the target schema, and the role must be allowed to create schemas in the database.
 * When the target schema has an extension, `migration` must create each table or sequence of the application before it refers to it, since a name that the temporary schema lacks reaches the target schema.
 * It must not call `setval` or `nextval` on a sequence that it did not create, which a rollback does not undo.
 *
 * Rolling back runs the `down` of `migration`, also on an adopted schema; the next `migrate` then runs `migration`.
 * The step must be the only one of its migration, and `migration` has no step with changes outside a transaction.
 */
export function adoptOrCreate(options: AdoptOrCreateOptions): MigrationStep {
  const { migration, adopt } = options
  const steps: readonly MigrationStep[] = Array.isArray(migration)
    ? migration
    : [migration as MigrationStep]
  const step = { ...combineSteps(...steps), adopt }
  // A missing `adopt` would leave a step that never adopts.
  const problem = findStepProblem({ ...step, adopt: adopt ?? null })
  if (problem !== undefined) {
    throw new Error(`The step of adoptOrCreate ${problem}`)
  }
  return step
}
