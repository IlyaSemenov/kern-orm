import type { MigrationDirection } from "../error"
import type { MigrationChange, MigrationStep } from "../migration"
import {
  findAdoptingStepProblem,
  findMixedStepProblem,
  findStepProblem,
  isIrreversible,
  runChange,
} from "../migration"

/**
 * Inverts a step: its `down` becomes `up`, and its `up` becomes `down`, also of its changes outside a transaction, such as to build a helper that drops what another helper creates.
 *
 * A step with `up: null` gives one with `down: null`.
 * It throws for a step whose `down` is missing or `null`, so that a drop helper cannot silently do nothing.
 * It also throws for a step of `adoptOrCreate`, and for a value that is not a step, such as one with a misspelled `down`, which the inverted step would hide.
 */
export function invertStep(step: MigrationStep): MigrationStep {
  const problem = findStepProblem(step)
  if (problem !== undefined) {
    throw new Error(`The step of invertStep ${problem}`)
  }
  if (step.irreversible || step.down === null) {
    throw new Error("Cannot invert a step without a change in down")
  }
  if (step.adopt !== undefined) {
    throw new Error("Cannot invert a step that adopts an existing schema")
  }
  const { outsideTransaction } = step
  if (outsideTransaction === undefined) {
    return { up: step.down, down: step.up }
  }
  const inverted: NonNullable<MigrationStep["outsideTransaction"]> =
    outsideTransaction.down === undefined
      ? { down: outsideTransaction.up! }
      : outsideTransaction.up === undefined
        ? { up: outsideTransaction.down }
        : { up: outsideTransaction.down, down: outsideTransaction.up }
  return { up: step.down, down: step.up, outsideTransaction: inverted }
}

/**
 * Combines steps into one step: its `up` runs the `up` of the steps in order, and its `down` runs the `down` of the steps in reverse order.
 *
 * When all the changes of a direction are SQL scripts, they become one script; otherwise, a function runs them in order.
 * The step is irreversible when one of the steps is, since it then cannot be undone as a whole, and a direction is `null` when every step has `null` there.
 *
 * The changes of `outsideTransaction` run in the same order, each sent on its own, such as those of `createIndex` with `concurrently`.
 * As in a migration, either all the steps with a change in a direction have one there, or none does, apart from `down` when a step is irreversible, and each must be safe to run again after a later one fails.
 *
 * It throws for a value that is not a step, such as one with a misspelled `down`, which the combined step would hide, and for a step of `adoptOrCreate`, which must be the only step of its migration.
 */
export function combineSteps(...steps: readonly MigrationStep[]): MigrationStep {
  if (steps.length === 0) {
    throw new Error("combineSteps requires at least one step")
  }
  requireCombinableSteps(steps, "combineSteps")
  const mixed = findMixedStepProblem(steps)
  if (mixed !== undefined) {
    throw new Error(`Step ${mixed.index + 1} of combineSteps ${mixed.problem}`)
  }
  return combineValidSteps(steps)
}

/** Combines steps as `combineSteps` does, without its checks, for a caller that made them with errors of its own. */
export function combineValidSteps(steps: readonly MigrationStep[]): MigrationStep {
  const up = combineTransactionChanges(steps, "up")
  const outsideUp = combineOutsideTransactionChanges(steps, "up")
  if (isIrreversible(steps)) {
    return {
      up,
      irreversible: true,
      ...(outsideUp && { outsideTransaction: { up: outsideUp } }),
    }
  }
  const outsideDown = combineOutsideTransactionChanges(steps, "down")
  return {
    up,
    down: combineTransactionChanges(steps, "down"),
    ...((outsideUp || outsideDown) && {
      outsideTransaction: {
        ...(outsideUp && { up: outsideUp }),
        ...(outsideDown && { down: outsideDown }),
      },
    }),
  }
}

/**
 * Throws for the first of `steps` that is not a step, or that must be the only step of its migration.
 *
 * `owner` completes the message with what the user passed the steps to, such as `combineSteps`.
 */
export function requireCombinableSteps(steps: readonly MigrationStep[], owner: string): void {
  for (let index = 0; index < steps.length; index++) {
    const problem = findStepProblem(steps[index]) ?? findAdoptingStepProblem(steps[index]!)
    if (problem !== undefined) {
      throw new Error(`Step ${index + 1} of ${owner} ${problem}`)
    }
  }
}

/** Combines the changes of `up` or `down` of `steps`, or returns `null` when no step has one. */
function combineTransactionChanges(
  steps: readonly MigrationStep[],
  direction: MigrationDirection,
): MigrationChange | null {
  const changes = steps
    .map(step => step[direction])
    .filter(change => change !== null && change !== undefined)
  if (changes.length === 0) {
    return null
  }
  return combineChanges(direction === "up" ? changes : changes.reverse())
}

/** Combines the changes of `outsideTransaction` of `steps` for `direction`, or returns `undefined` when no step has one. */
function combineOutsideTransactionChanges(
  steps: readonly MigrationStep[],
  direction: MigrationDirection,
): MigrationChange | undefined {
  const changes = steps
    .map(step => step.outsideTransaction?.[direction])
    .filter(change => change !== undefined)
  if (changes.length === 0) {
    return undefined
  }
  // Not one script of them: PostgreSQL runs a script of several statements in one transaction.
  return createOrderedChange(direction === "up" ? changes : changes.reverse())
}

/** Combines changes into one change that runs them in order. */
function combineChanges(changes: readonly MigrationChange[]): MigrationChange {
  if (changes.every(change => typeof change === "string")) {
    // The semicolon goes on a line of its own, so that a script that ends with a line comment does not comment it out.
    return changes.join("\n;\n")
  }
  return createOrderedChange(changes)
}

/** Returns a change that runs each of `changes` in order, or the only one itself. */
function createOrderedChange(changes: readonly MigrationChange[]): MigrationChange {
  if (changes.length === 1) {
    return changes[0]!
  }
  return async database => {
    for (const change of changes) {
      await runChange(database, change)
    }
  }
}
