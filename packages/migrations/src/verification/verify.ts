// Verification of a history: each migration applies, rolls back to the structure before it, and applies again in a temporary schema, and its migration tests check how it changes data.

import type { Database } from "kern-db"

import type { MigrationDirection } from "../error"
import { getErrorMessage, MigrationError, nameMigration } from "../error"
import type { MigrationHistory } from "../history"
import { checkMigrationHistory, listKeysAfterBaseline } from "../history"
import { sessionTransactionOptions } from "../migrate"
import type { MigrationDatabase, MigrationStep } from "../migration"
import {
  isIrreversible,
  isOutsideTransaction,
  runMigrationSteps,
  runStepsOutsideTransaction,
  toMigrationDatabase,
  toMigrationSteps,
} from "../migration"
import { checkOptions } from "../options"
import type { MigrationTarget } from "../target"
import { checkMigrationTarget, getTargetDatabase } from "../target"

import type { MigrationTest, MigrationTestCallback } from "./migration-test"
import type { StructureObject } from "./structure"
import { describeVerifiedSchema } from "./structure"
import { diffStructures, formatStructureDifferences } from "./structure-check"
import type { TemporarySchema } from "./temporary-schema"
import {
  createTemporarySchemaName,
  runInCommittedTemporarySchema,
  runInTemporarySchema,
  runRolledBack,
} from "./temporary-schema"
import type { MigrationTestFile, MigrationTestFiles } from "./test-files"
import { loadMigrationTests } from "./test-files"

/** Options of `verifyMigrations`. */
export interface VerifyMigrationsOptions {
  /** Files of migration tests: their directory, or their modules by path, as `import.meta.glob` returns them. */
  readonly tests?: MigrationTestFiles
  /**
   * Also verifies `outsideTransaction` of the steps, such as of `createIndex` with `concurrently`: that these changes build and undo the same structure as `up` and `down`, and can run again after they succeed; of an irreversible migration, it verifies only `up`.
   *
   * After the verification that rolls back, it applies the migrations again, up to the last one with such changes, and commits them to a schema that it drops at the end.
   * What they change outside the schema stays, so call it outside a transaction on a database that you discard, such as in a test of `wrapTestWithCommits`; a role that they create stays on the server.
   * Migration tests still run the changes in a transaction.
   */
  readonly outsideTransaction?: boolean
}

/** Callbacks of a migration test as `runMigrationTest` calls them; loading a test checks that it has one of the forms of `MigrationTestOptions`. */
interface MigrationTestCallbacks {
  readonly setup?: MigrationTestCallback
  readonly assertUp?: MigrationTestCallback
  readonly assertDown?: MigrationTestCallback
  readonly assertUpError?: (error: MigrationError, database: MigrationDatabase) => unknown
}

/** Migration of a history, or its baseline, with its steps and the files of its migration tests. */
interface VerifiedMigration {
  /** Key of the migration, or `undefined` for the baseline. */
  readonly key: string | undefined
  readonly steps: readonly MigrationStep[]
  readonly testFiles: readonly MigrationTestFile[]
}

/**
 * Verifies the migrations of `history` in a temporary schema of the database of `target`, in a transaction that rolls back, nested in the enclosing transaction of a `Database` or a `Db`, such as a test transaction; a `Driver` runs it in a transaction of its own.
 *
 * In the order of the history, it applies each migration, and then, if the migration can be undone, rolls it back, checks that the structure of the schema is the same as before the migration, runs the migration tests of the migration, and applies it again.
 * It rejects at the first failure with an error that names the migration, and the migration test and its stage for an error of a test.
 * It loads the migrations and the migration tests before it runs any, rejecting a file of migration tests that matches no migration.
 * It applies a migration that has an irreversible step once, after its migration tests, which run no `down`.
 *
 * It verifies the baseline of a history as its first migration, on the empty schema, and then the migrations after those that the baseline replaces, skipping the replaced ones that the history keeps, with their migration tests.
 *
 * With `outsideTransaction`, it then verifies the changes that steps make outside a transaction in a session, which commits, and rejects inside a transaction.
 */
export async function verifyMigrations(
  target: MigrationTarget,
  history: MigrationHistory,
  options: VerifyMigrationsOptions = {},
): Promise<void> {
  checkMigrationTarget(target)
  checkOptions("verifyMigrations", options, { tests: true, outsideTransaction: true })
  checkMigrationHistory(history)
  const { baseline } = history
  // A history without migrations comes from a pattern or a directory that matches no file, more likely than from a project without migrations.
  if (history.keys.length === 0 && baseline === undefined) {
    throw new Error("Cannot verify a history without migrations")
  }
  const testFiles =
    options.tests === undefined ? undefined : await loadMigrationTests(options.tests, history.keys)
  const migrations: VerifiedMigration[] = []
  if (baseline !== undefined) {
    migrations.push({
      key: undefined,
      steps: checkSteps(undefined, await baseline.load()),
      testFiles: [],
    })
  }
  // The replaced migrations that the history keeps start from a schema that the history cannot build, unless they are all of them, which it cannot tell.
  for (const key of listKeysAfterBaseline(history)) {
    migrations.push({
      key,
      steps: checkSteps(key, await history.load(key)),
      testFiles: testFiles?.get(key) ?? [],
    })
  }
  for (const migration of migrations) {
    checkMigrationTests(migration)
  }
  const database = getTargetDatabase(target)
  if (options.outsideTransaction && database.isInTransactionBlock()) {
    throw new Error(
      "Cannot verify changes outside a transaction inside one; call verifyMigrations with outsideTransaction outside a transaction, such as in a test of wrapTestWithCommits",
    )
  }
  const schemaName = createTemporarySchemaName()
  // Only for the migrations that need them, since the structures of every migration of a long history take much memory.
  const transitions = new Map<VerifiedMigration, StructureTransition>()
  await runInTemporarySchema(database, schemaName, history.searchPath, async schema => {
    let before = await describeVerifiedSchema(database, schema.name, schema.ownerName)
    for (const migration of migrations) {
      const after = await verifyMigration(database, schema, migration, before)
      if (options.outsideTransaction && hasChangesOutsideTransaction(migration.steps)) {
        transitions.set(migration, { before, after })
      }
      before = after
    }
  })
  // A second pass rather than one that commits: contributing/decisions/migrations/verifying-changes-outside-a-transaction.md.
  if (transitions.size > 0) {
    await verifyOutsideTransaction(
      database,
      schemaName,
      history.searchPath,
      migrations,
      transitions,
    )
  }
}

/**
 * Validates the steps returned by the loader of migration `key`, or of the baseline of a history without `key`, and returns them.
 *
 * The history of a library may come from an earlier version of the package, whose loader accepts a step without `down`: the verification would skip its rollback without an error.
 */
function checkSteps(
  key: string | undefined,
  steps: readonly MigrationStep[],
): readonly MigrationStep[] {
  return toMigrationSteps(key, steps, "be a non-empty array of steps")
}

/** Checks whether a migration of `steps` runs changes outside a transaction in `up`, or in `down` unless it is irreversible, since it then never runs `down`. */
function hasChangesOutsideTransaction(steps: readonly MigrationStep[]): boolean {
  return (
    isOutsideTransaction(steps, "up") ||
    (!isIrreversible(steps) && isOutsideTransaction(steps, "down"))
  )
}

/** Rejects a migration test with `assertDown` of an irreversible migration, which never rolls back, so that the check does not pass without running. */
function checkMigrationTests({ steps, testFiles }: VerifiedMigration): void {
  if (!isIrreversible(steps)) {
    return
  }
  for (const file of testFiles) {
    for (const test of file.tests) {
      if (test.assertDown !== undefined) {
        throw new Error(
          `Migration test "${test.name}" in ${file.path} has assertDown, but its migration is irreversible, so it never rolls back`,
        )
      }
    }
  }
}

/** Structures of the schema before and after a migration. */
interface StructureTransition {
  readonly before: readonly StructureObject[]
  readonly after: readonly StructureObject[]
}

/**
 * Applies `migrations` in a session to a new schema `schemaName`, which it drops, and verifies the changes outside a transaction of those in `transitions`, which gives the structures before and after each of them in a transaction.
 *
 * It runs each sequence of the other migrations in one transaction, as a call of `migrate` does.
 * It stops after the last migration of `transitions`.
 */
async function verifyOutsideTransaction(
  database: Database,
  // Definitions may name the schema, so they compare only with those of a schema of the same name.
  schemaName: string,
  laterSchemas: readonly string[],
  migrations: readonly VerifiedMigration[],
  transitions: ReadonlyMap<VerifiedMigration, StructureTransition>,
): Promise<void> {
  await runInCommittedTemporarySchema(database, schemaName, laterSchemas, async schema => {
    let batch: VerifiedMigration[] = []
    for (const migration of migrations) {
      const transition = transitions.get(migration)
      if (transition === undefined) {
        batch.push(migration)
        continue
      }
      if (batch.length > 0) {
        await runInOneTransaction(database, batch, "up")
        batch = []
      }
      await verifyOutsideChanges(database, schema, migration, transition)
    }
  })
}

/** Runs the changes of `direction` of `migrations` in order in one transaction of a session. */
async function runInOneTransaction(
  database: Database,
  migrations: readonly VerifiedMigration[],
  direction: MigrationDirection,
): Promise<void> {
  const migrationDatabase = toMigrationDatabase(database)
  await database.transaction(async () => {
    for (const { key, steps } of migrations) {
      await runMigrationSteps(migrationDatabase, key, steps, direction)
    }
  }, sessionTransactionOptions)
}

/**
 * Applies a migration with changes outside a transaction to the schema in a session, rolls it back, and applies it again, requiring after each direction the structure of `transition`, which its `up` and `down` give in one transaction.
 *
 * It applies an irreversible migration without rolling it back.
 * It runs the changes outside a transaction of a direction twice in a row, as `migrate` and `rollback` do after a failure to record the migration, and requires the second run to keep the structure.
 */
async function verifyOutsideChanges(
  database: Database,
  schema: TemporarySchema,
  migration: VerifiedMigration,
  { before, after }: StructureTransition,
): Promise<void> {
  const { key, steps } = migration
  const migrationDatabase = toMigrationDatabase(database)
  const requireStructure = async (expected: readonly StructureObject[], problem: string) =>
    requireSameStructure(
      `${nameMigration(key, true)} ${problem}`,
      expected,
      await describeVerifiedSchema(database, schema.name, schema.ownerName),
    )
  const verifyDirection = async (
    direction: MigrationDirection,
    expected: readonly StructureObject[],
  ) => {
    if (!isOutsideTransaction(steps, direction)) {
      await runInOneTransaction(database, [migration], direction)
      await requireStructure(
        expected,
        `gives different structures in ${direction} in the session and in the verification transaction (- verification transaction, + session)`,
      )
      return
    }
    const name = `outsideTransaction.${direction}`
    const run = () => runStepsOutsideTransaction(migrationDatabase, key, steps, direction)
    await run()
    await requireStructure(
      expected,
      `gives another structure in ${name} than in ${direction} (- ${direction}, + ${name})`,
    )
    try {
      await run()
    } catch (error) {
      throw new Error(
        `${nameMigration(key, true)} fails to run ${name} again after it succeeds, which a failure to record the migration requires: ${getErrorMessage(error)}`,
        { cause: error },
      )
    }
    await requireStructure(
      expected,
      `gives another structure when ${name} runs again after it succeeds (- first run, + second run)`,
    )
  }
  await verifyDirection("up", after)
  if (isIrreversible(steps)) {
    return
  }
  await verifyDirection("down", before)
  await verifyDirection("up", after)
}

/**
 * Applies a migration to the schema and checks its rollback, its migration tests, and its second `up` in a nested transaction that rolls back; returns the structure of the schema after the migration.
 *
 * It runs the migration tests of an irreversible migration before it applies the migration, which it does not roll back.
 * It does not compare the structure after the second `up`, which differs from that after the first one only for an `up` that depends on something other than the structure, such as data.
 */
async function verifyMigration(
  database: Database,
  schema: TemporarySchema,
  migration: VerifiedMigration,
  before: readonly StructureObject[],
): Promise<StructureObject[]> {
  const { key, steps } = migration
  const migrationDatabase = toMigrationDatabase(database)
  if (isIrreversible(steps)) {
    await runMigrationTests(database, migration)
    await runMigrationSteps(migrationDatabase, key, steps, "up")
    return await describeVerifiedSchema(database, schema.name, schema.ownerName)
  }
  await runMigrationSteps(migrationDatabase, key, steps, "up")
  const after = await describeVerifiedSchema(database, schema.name, schema.ownerName)
  await runRolledBack(database, async () => {
    await runMigrationSteps(migrationDatabase, key, steps, "down")
    requireSameStructure(
      `Rolling back ${nameMigration(key)} does not restore the structure of the schema (- before the migration, + after its rollback)`,
      before,
      await describeVerifiedSchema(database, schema.name, schema.ownerName),
    )
    await runMigrationTests(database, migration)
    try {
      await runMigrationSteps(migrationDatabase, key, steps, "up")
    } catch (error) {
      throw new Error(
        `${nameMigration(key, true)} fails to apply again after its rollback: ${getErrorMessage(error)}`,
        { cause: error },
      )
    }
  })
  return after
}

/** Throws an error of `problem` that lists the objects that differ, unless structure `actual` is the same as `expected`. */
function requireSameStructure(
  problem: string,
  expected: readonly StructureObject[],
  actual: readonly StructureObject[],
): void {
  const differences = diffStructures(expected, actual)
  if (differences.length === 0) {
    return
  }
  throw new Error(`${problem}:\n${formatStructureDifferences(differences)}`)
}

/** Runs the migration tests of a migration on the schema before the migration, each in a nested transaction that rolls back. */
async function runMigrationTests(database: Database, migration: VerifiedMigration): Promise<void> {
  for (const file of migration.testFiles) {
    for (const test of file.tests) {
      await runRolledBack(database, () => runMigrationTest(database, migration, file, test))
    }
  }
}

/**
 * Runs a migration test of a migration on the schema before the migration: `setup`, `up`, `assertUp`, `down`, `assertDown`, and `up` again, or `setup`, `up` that must fail, and `assertUpError`.
 *
 * A test of an irreversible migration that applies ends after `assertUp`.
 * It rejects with an error that names the test, its file, and the stage that failed.
 */
async function runMigrationTest(
  database: Database,
  migration: VerifiedMigration,
  file: MigrationTestFile,
  test: MigrationTest,
): Promise<void> {
  const { key, steps } = migration
  const migrationDatabase = toMigrationDatabase(database)
  const name = `Migration test "${test.name}" in ${file.path}`
  const runStage = async (stage: string, callback: () => unknown) => {
    try {
      await callback()
    } catch (error) {
      throw new Error(`${name} failed in ${stage}: ${getErrorMessage(error)}`, { cause: error })
    }
  }
  const { setup, assertUp, assertDown, assertUpError } = test as MigrationTestCallbacks
  await runStage("setup", () => setup?.(migrationDatabase))
  if (assertUpError !== undefined) {
    // A nested transaction keeps the transaction of the test usable after `up` fails, for `assertUpError` to query.
    const upError = await database
      .transaction(() => runMigrationSteps(migrationDatabase, key, steps, "up"))
      .then(
        () => undefined,
        (error: unknown) => error,
      )
    if (upError === undefined) {
      throw new Error(`${name} expects up to fail, but it applied`)
    }
    if (!(upError instanceof MigrationError)) {
      throw new Error(`${name} failed in up: ${getErrorMessage(upError)}`, { cause: upError })
    }
    await runStage("assertUpError", () => assertUpError(upError, migrationDatabase))
    return
  }
  await runStage("up", () => runMigrationSteps(migrationDatabase, key, steps, "up"))
  await runStage("assertUp", () => assertUp?.(migrationDatabase))
  if (isIrreversible(steps)) {
    return
  }
  await runStage("down", () => runMigrationSteps(migrationDatabase, key, steps, "down"))
  await runStage("assertDown", () => assertDown?.(migrationDatabase))
  await runStage("up again", () => runMigrationSteps(migrationDatabase, key, steps, "up"))
}
