import type { Database } from "kern-db"

import type { MigrationDirection } from "./error"
import { getErrorMessage, MigrationError, nameMigration } from "./error"
import type { AcceptDifference } from "./verification/structure-check"

/**
 * Database of a migration: its queries, scripts, and statements run in the transaction of the migration, or each in a transaction of its own for a change outside a transaction, and their unqualified names resolve in the target schema.
 *
 * `execute` returns the values of a statement as text, such as for a helper of a package that reads the catalog without the types of `kern-db/types`.
 * It lacks the other members of a `Database`, such as `close`, which a migration must not use.
 */
export type MigrationDatabase = Pick<Database, "query" | "script" | "execute">

/** Change of a step in one direction: a SQL script, or a function that runs statements on the database of the migration. */
export type MigrationChange = string | ((database: MigrationDatabase) => Promise<unknown>)

/** Properties of every step of a migration. */
interface MigrationStepBase {
  /** Change that applies the step, or `null` for a step that runs only on rollback, such as to delete rows that the schema before the migration rejects. */
  readonly up: MigrationChange | null
  /**
   * Changes that `migrate`, `rollback`, and `redo` run instead of `up` and `down` outside a transaction, such as `CREATE INDEX CONCURRENTLY`, which PostgreSQL rejects in a transaction block.
   *
   * Inside a transaction, such as one that creates a tenant, a test transaction, or that of `verifyMigrations`, the step runs `up` and `down` instead, which must build the same objects, with the same names, so each change here requires one in the same direction of the step.
   * A direction without a change here runs in a transaction.
   * In each direction of a migration, either all the steps with a change there have one here, or none does.
   * Each change must be safe to run again: after it or a later step of the migration fails, and after all of them succeed but the record of the migration fails to change.
   */
  readonly outsideTransaction?: {
    readonly up?: MigrationChange
    readonly down?: MigrationChange
  }
  /**
   * When and how `migrate` adopts an existing schema instead of running `up`, as `adoptOrCreate` gives it.
   *
   * A step with it must be the only step of its migration and has no `outsideTransaction`.
   */
  readonly adopt?: SchemaAdoption
}

/** Step that lets its migration roll back: a rollback runs its `down`, or skips the step when `down` is `null`. */
export interface ReversibleMigrationStep extends MigrationStepBase {
  /** Change that undoes `up`, or `null` when a rollback has nothing to undo, such as the values of a column that another step of the migration adds. */
  readonly down: MigrationChange | null
  readonly irreversible?: undefined
}

/** Step that cannot be undone, which keeps its migration from rolling back. */
export interface IrreversibleMigrationStep extends MigrationStepBase {
  readonly down?: undefined
  /**
   * Marks a step that cannot be undone, such as a deletion of rows, instead of `down`.
   *
   * Its migration cannot be undone: `rollback` and `redo` reject before they change anything, and `verifyMigrations` applies it without rolling it back.
   */
  readonly irreversible: true
}

/** Step of a migration: `up` applies it, and `down` undoes it on rollback; a direction with `null` skips the step, and `irreversible: true` marks a step that cannot be undone. */
export type MigrationStep = ReversibleMigrationStep | IrreversibleMigrationStep

/** When and how a first migration adopts an existing schema, such as one that another migrator built, instead of building it. */
export interface SchemaAdoption {
  /**
   * Query of one boolean, such as `SELECT to_regclass('knex_migrations') IS NOT NULL`, or a function: `true` adopts the existing schema, and `false` runs the migration.
   *
   * `migrate` asks only about a schema that lacks the table of versions of the history, so not after a rollback.
   * Its search path leaves out the later schemas of `searchPath` of the history, so that a table of another schema does not count.
   */
  readonly when: string | ((database: MigrationDatabase) => Promise<boolean>)
  /**
   * Query of one boolean, such as `SELECT EXISTS (SELECT FROM knex_migrations WHERE name = '20250314_add_form_slug.js')`, or a function, which tells whether a schema that `when` chose is ready to adopt: with `false`, `migrate` fails and changes nothing.
   *
   * It runs before `up`, with the search path of `when`, also when `checkStructure` is `false`.
   * A function may throw instead, to give an error of its own.
   */
  readonly require?: string | ((database: MigrationDatabase) => Promise<boolean>)
  /**
   * Change that runs on an adopted schema instead of the migration, such as one that drops the tables of the previous migrator or fixes a known difference.
   *
   * It runs before the structure check and rolls back when the check fails.
   */
  readonly up?: MigrationChange
  /**
   * Whether to check that the adopted schema has the structure that the migration builds; `true` by default.
   *
   * With `false`, `migrate` records the migration as applied to a schema of any structure, so a difference may break a later migration or a query.
   * `verifyMigrations` still runs the migration in a temporary schema.
   */
  readonly checkStructure?: boolean
  /**
   * Decides about each difference between the schema and the structure that the migration builds whether to accept it, such as a view that some installations have for reports; by default, `migrate` fails on any difference.
   *
   * The schema keeps an accepted difference, so later migrations must apply with it: an extra view keeps a column that it reads from being dropped.
   */
  readonly acceptDifference?: AcceptDifference
}

/** Migration: a step, or steps that apply in their order and roll back in reverse order. */
export type Migration = MigrationStep | readonly MigrationStep[]

/**
 * Defines a migration, the default export of a migration module.
 *
 * A migration is a plain value: it never imports the tables, types, or database of the application, so that it does the same on every target and in every later version of the application.
 */
export function defineMigration(migration: Migration): Migration {
  return migration
}

/** Returns the database of the migrations of `database`, whose members join its ambient transaction or session. */
export function toMigrationDatabase(database: Database): MigrationDatabase {
  return {
    query: database.query.bind(database),
    script: database.script.bind(database),
    execute: database.execute.bind(database),
  }
}

/** Runs a change of a step on the database of the migration: a SQL script, a function of the database, or `null`, which does nothing. */
export async function runChange(
  database: MigrationDatabase,
  change: MigrationChange | null,
): Promise<void> {
  await (typeof change === "string" ? database.script(change) : change?.(database))
}

/** Returns the index of the last irreversible step, which keeps a migration or a baseline of `steps` from being undone, or -1. */
function findIrreversibleStep(steps: readonly MigrationStep[]): number {
  // By the missing `down` rather than by the mark: a step from an earlier copy of the package, such as in the history of a library, has no mark, and rolling it back would do nothing but delete its record.
  return steps.findLastIndex(step => step.down === undefined)
}

/** Checks whether a migration or a baseline of `steps` cannot be undone, since it has an irreversible step. */
export function isIrreversible(steps: readonly MigrationStep[]): boolean {
  return findIrreversibleStep(steps) !== -1
}

/**
 * Throws a `MigrationError` that names the last irreversible step of migration `key`, or of the baseline of a history without `key`.
 *
 * `action` completes the message, such as `roll back the migrations of schema "public"`.
 * Call it before anything runs, so that a rollback never undoes only a part of the migrations.
 */
export function requireReversible(
  key: string | undefined,
  steps: readonly MigrationStep[],
  action: string,
): void {
  const index = findIrreversibleStep(steps)
  // Skipping the step would mark the migration as undone while leaving its change in place: contributing/decisions/migrations/irreversible-steps.md.
  if (index !== -1) {
    throw new MigrationError(
      `Cannot ${action}: step ${index + 1} of ${nameMigration(key)} is irreversible`,
      { key, step: index + 1, direction: "down" },
    )
  }
}

/**
 * Runs the changes of `direction` of the steps of migration `key`, or of the baseline of a history without `key`, in a transaction: `up` in the order of the steps, and `down` in reverse order.
 *
 * Run `down` only of steps that `requireReversible` accepts, or for which `isIrreversible` returns `false`.
 * It rejects with a `MigrationError` that names the step and the direction of a change that fails.
 */
export async function runMigrationSteps(
  database: MigrationDatabase,
  key: string | undefined,
  steps: readonly MigrationStep[],
  direction: MigrationDirection,
): Promise<void> {
  await runChanges(
    database,
    key,
    steps.map(step => step[direction]),
    direction,
  )
}

/** Checks whether the changes of `direction` of migration `steps` run outside a transaction. */
export function isOutsideTransaction(
  steps: readonly MigrationStep[],
  direction: MigrationDirection,
): boolean {
  // Loading a migration requires the other steps to have such a change too, or to change nothing in the direction.
  return steps.some(step => step.outsideTransaction?.[direction] !== undefined)
}

/**
 * Runs the changes of `outsideTransaction` of `direction` of the steps of migration `key`, in the order of `runMigrationSteps`, when `isOutsideTransaction` returns `true` for them.
 *
 * It rejects with a `MigrationError` that names the step and the direction of a change that fails, after which the changes of the steps before it stay.
 */
export async function runStepsOutsideTransaction(
  database: MigrationDatabase,
  key: string | undefined,
  steps: readonly MigrationStep[],
  direction: MigrationDirection,
): Promise<void> {
  await runChanges(
    database,
    key,
    steps.map(step => step.outsideTransaction?.[direction]),
    direction,
    " outside a transaction",
  )
}

/** Runs `changes` of `direction` of the steps of migration `key`, skipping a step without one, `down` in reverse order; `place` completes the message of a change that fails. */
async function runChanges(
  database: MigrationDatabase,
  key: string | undefined,
  changes: readonly (MigrationChange | null | undefined)[],
  direction: MigrationDirection,
  place = "",
): Promise<void> {
  for (let position = 0; position < changes.length; position++) {
    const index = direction === "up" ? position : changes.length - 1 - position
    const change = changes[index]
    if (change === undefined || change === null) {
      continue
    }
    try {
      await runChange(database, change)
    } catch (error) {
      throw new MigrationError(
        `${nameMigration(key, true)} failed in ${direction} of step ${index + 1}${place}: ${getErrorMessage(error)}`,
        { key, step: index + 1, direction, cause: error },
      )
    }
  }
}

/**
 * Returns the steps of migration `key`, or of the baseline of a history without `key`, rejecting a value that is not a migration, and a baseline with changes outside a transaction.
 *
 * `requirement` completes the message that rejects a value that is neither a step nor a non-empty array of steps, such as `be a step or a non-empty array of steps`.
 */
export function toMigrationSteps(
  key: string | undefined,
  value: unknown,
  requirement: string,
): readonly MigrationStep[] {
  const steps: readonly unknown[] = Array.isArray(value) ? value : [value]
  // An array without steps is rejected too, so that a migration that forgot its steps is never recorded as applied.
  if (typeof value !== "object" || value === null || steps.length === 0) {
    throw new MigrationError(`${nameMigration(key, true)} must ${requirement}`, { key })
  }
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index]
    const problem =
      findStepProblem(step) ??
      (key === undefined ? findBaselineStepProblem(step as MigrationStep) : undefined) ??
      (steps.length > 1 ? findAdoptingStepProblem(step as MigrationStep) : undefined)
    if (problem !== undefined) {
      throw createStepError(key, index, problem)
    }
  }
  const mixed = findMixedStepProblem(steps as readonly MigrationStep[])
  if (mixed !== undefined) {
    throw createStepError(key, mixed.index, mixed.problem)
  }
  return steps as readonly MigrationStep[]
}

/** Creates the error of the step at `index` of migration `key` that `problem` makes not valid. */
function createStepError(key: string | undefined, index: number, problem: string): MigrationError {
  return new MigrationError(`Step ${index + 1} of ${nameMigration(key)} ${problem}`, {
    key,
    step: index + 1,
  })
}

// A step has only these properties, so that the error of a misspelled one, such as `donw`, names it.
const stepKeys = new Set(["up", "down", "irreversible", "outsideTransaction", "adopt"])
const outsideTransactionKeys = new Set(["up", "down"])
const adoptKeys = new Set(["when", "require", "up", "checkStructure", "acceptDifference"])

/** Returns what makes `value` not a step, such as `has unknown property donw`, or `undefined` for a step. */
export function findStepProblem(value: unknown): string | undefined {
  if (!isNonArrayObject(value)) {
    return "is not an object with up and either down or irreversible"
  }
  const unknownKey = Object.keys(value).find(name => !stepKeys.has(name))
  if (unknownKey !== undefined) {
    return `has unknown property ${unknownKey}`
  }
  const { up, down, irreversible, outsideTransaction, adopt } = value
  if (up !== null && !isChange(up)) {
    return "requires up as a non-blank SQL script or a function, or null when there is nothing to apply"
  }
  if (irreversible !== undefined && irreversible !== true) {
    return "requires irreversible as true, or no irreversible"
  }
  if (down === undefined) {
    // A forgotten `down` must not pass for an irreversible step, which `verifyMigrations` does not roll back.
    if (irreversible === undefined) {
      return "has no down: add down, down: null when there is nothing to undo, or irreversible: true when it cannot be undone"
    }
  } else if (irreversible) {
    return "cannot have both down and irreversible"
  } else if (down !== null && !isChange(down)) {
    return "requires down as a non-blank SQL script or a function, or null when there is nothing to undo"
  }
  if (adopt !== undefined) {
    // `migrate` would run the changes outside a transaction without checking the schema.
    return outsideTransaction === undefined
      ? findAdoptProblem(adopt)
      : "cannot have both adopt and outsideTransaction"
  }
  return outsideTransaction === undefined
    ? undefined
    : findOutsideTransactionProblem(outsideTransaction, isChange(up), isChange(down))
}

/** Returns what makes `value` not the `adopt` of a step, such as `requires adopt.when as a non-blank SQL query or a function`, or `undefined` when it is one. */
function findAdoptProblem(value: unknown): string | undefined {
  if (!isNonArrayObject(value)) {
    return "requires adopt as an object with when"
  }
  const unknownKey = Object.keys(value).find(name => !adoptKeys.has(name))
  if (unknownKey !== undefined) {
    return `has unknown property adopt.${unknownKey}`
  }
  const { when, up, checkStructure, acceptDifference } = value
  if (!isChange(when)) {
    return "requires adopt.when as a non-blank SQL query or a function"
  }
  if (value.require !== undefined && !isChange(value.require)) {
    return "requires adopt.require as a non-blank SQL query or a function, or no adopt.require"
  }
  if (up !== undefined && !isChange(up)) {
    return "requires adopt.up as a non-blank SQL script or a function, or no adopt.up"
  }
  if (checkStructure !== undefined && typeof checkStructure !== "boolean") {
    return "requires adopt.checkStructure as a boolean, or no adopt.checkStructure"
  }
  if (checkStructure === false && acceptDifference !== undefined) {
    return "cannot have adopt.acceptDifference when adopt.checkStructure is false"
  }
  if (acceptDifference !== undefined && typeof acceptDifference !== "function") {
    return "requires adopt.acceptDifference as a function, or no adopt.acceptDifference"
  }
  return undefined
}

/** Returns what keeps `step` from sharing its migration with other steps when it has `adopt`, whose check covers the whole schema, or `undefined` for another step. */
export function findAdoptingStepProblem(step: MigrationStep): string | undefined {
  return step.adopt === undefined
    ? undefined
    : "adopts an existing schema, so it must be the only step of its migration"
}

/**
 * Returns the index and the problem of the first of `steps` that expects a transaction in a direction for which another one has a change outside a transaction, or `undefined` when they can share a migration.
 *
 * After a failure outside a transaction, all the changes of the direction run again, which only those of `outsideTransaction` are written for: contributing/decisions/migrations/outside-transaction-steps.md.
 */
export function findMixedStepProblem(
  steps: readonly MigrationStep[],
): { index: number; problem: string } | undefined {
  // An irreversible migration never runs `down`.
  const directions = isIrreversible(steps) ? (["up"] as const) : (["up", "down"] as const)
  for (const direction of directions) {
    const outside = steps.findIndex(step => step.outsideTransaction?.[direction] !== undefined)
    if (outside === -1) {
      continue
    }
    const index = steps.findIndex(
      step => step[direction] !== null && step.outsideTransaction?.[direction] === undefined,
    )
    if (index !== -1) {
      return {
        index,
        problem: `has no outsideTransaction.${direction}, which step ${outside + 1} has, so they must be in migrations of their own`,
      }
    }
  }
  return undefined
}

/**
 * Returns what keeps `step` out of the baseline of a history, or `undefined` for a step that it can have.
 *
 * A baseline records the keys that it replaces in the transaction that runs it, so that a target never has a part of them, which a change outside a transaction would not join.
 */
function findBaselineStepProblem(step: MigrationStep): string | undefined {
  return step.outsideTransaction === undefined
    ? undefined
    : "has outsideTransaction, which a baseline cannot have, since it records the migrations that it replaces in its transaction"
}

/** Returns what makes `value` not the `outsideTransaction` of a step, or `undefined` when it is one; `hasUp` and `hasDown` tell whether the step has a change in `up` and in `down`. */
function findOutsideTransactionProblem(
  value: unknown,
  hasUp: boolean,
  hasDown: boolean,
): string | undefined {
  if (!isNonArrayObject(value)) {
    return "requires outsideTransaction as an object with up, down, or both"
  }
  const unknownKey = Object.keys(value).find(name => !outsideTransactionKeys.has(name))
  if (unknownKey !== undefined) {
    return `has unknown property outsideTransaction.${unknownKey}`
  }
  const { up, down } = value
  if (up === undefined && down === undefined) {
    return "requires outsideTransaction as an object with up, down, or both"
  }
  for (const [name, change] of [
    ["up", up],
    ["down", down],
  ] as const) {
    if (change !== undefined && !isChange(change)) {
      return `requires outsideTransaction.${name} as a non-blank SQL script or a function, or no outsideTransaction.${name}`
    }
  }
  // In a transaction, the step runs `up` and `down`, which must do what the changes of `outsideTransaction` do outside one.
  if (up !== undefined && !hasUp) {
    return "has outsideTransaction.up without a change in up, which applies the step in a transaction"
  }
  if (down !== undefined && !hasDown) {
    return "has outsideTransaction.down without a change in down, which rolls the step back in a transaction"
  }
  return undefined
}

/** Checks that `value` is an object other than an array, whose properties can be read by name. */
function isNonArrayObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Checks that `value` is a change; blank SQL text is not one, so that a step left blank is never recorded as applied. */
function isChange(value: unknown): value is MigrationChange {
  return typeof value === "string" ? value.trim() !== "" : typeof value === "function"
}
