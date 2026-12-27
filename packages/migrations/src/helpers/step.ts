import type { MigrationChange, MigrationStep } from "../migration"
import { findSharedStepProblem, findStepProblem, runChange } from "../migration"

/**
 * Inverts a step: its `down` becomes `up`, and its `up` becomes `down`, also of its changes outside a transaction, such as to build a helper that drops what another helper creates.
 *
 * It throws for a step without a change in `down`, which gives nothing to apply, for a step of `adoptOrCreate`, and for a value that is not a step, such as one with a misspelled `down`, which the inverted step would hide.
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
 * A direction whose changes are all SQL scripts is one script of them; otherwise, it is a function that runs them in order.
 * The step is irreversible when one of the steps is, since it then cannot be undone as a whole, and `down` is `null` when every step has `down: null`.
 * It throws for a value that is not a step, such as one with a misspelled `down`, which the combined step would hide, and for a step with changes outside a transaction or of `adoptOrCreate`, which runs alone in its migration.
 */
export function combineSteps(...steps: readonly MigrationStep[]): MigrationStep {
  if (steps.length === 0) {
    throw new Error("combineSteps requires at least one step")
  }
  const ups: MigrationChange[] = []
  const downs: MigrationChange[] = []
  for (let index = 0; index < steps.length; index++) {
    const problem = findStepProblem(steps[index]) ?? findSharedStepProblem(steps[index]!)
    if (problem !== undefined) {
      throw new Error(`Step ${index + 1} of combineSteps ${problem}`)
    }
    ups.push(steps[index]!.up)
  }
  const up = combineChanges(ups)
  for (let index = steps.length - 1; index >= 0; index--) {
    const step = steps[index]!
    if (step.irreversible) {
      return { up, irreversible: true }
    }
    if (step.down !== null) {
      downs.push(step.down)
    }
  }
  return { up, down: downs.length === 0 ? null : combineChanges(downs) }
}

/** Combines changes into one change that runs them in order. */
function combineChanges(changes: readonly MigrationChange[]): MigrationChange {
  if (changes.length === 1) {
    return changes[0]!
  }
  if (changes.every(change => typeof change === "string")) {
    // The semicolon goes on a line of its own, so that a script that ends with a line comment does not comment it out.
    return changes.join("\n;\n")
  }
  return async database => {
    for (const change of changes) {
      await runChange(database, change)
    }
  }
}
