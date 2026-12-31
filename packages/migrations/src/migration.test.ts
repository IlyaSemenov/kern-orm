import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { MigrationError } from "./error"
import type { MigrationStep } from "./migration"
import { requireReversible, toMigrationSteps } from "./migration"

/** End of the message that rejects a value that is not a migration. */
const requirement = "be a step or a non-empty array of steps"

describe("toMigrationSteps", () => {
  it("returns a step as the only step and an array of steps as it is", () => {
    const step = { up: "CREATE TABLE form (id integer)", down: "DROP TABLE form" }
    const steps = [step, { up: async () => {}, down: async () => {} }]

    expect(toMigrationSteps("0001_form", step, requirement)).toEqual([step])
    expect(toMigrationSteps("0001_form", steps, requirement)).toBe(steps)
  })

  it("accepts a step whose down is null, which has nothing to undo, and an irreversible one, which cannot be undone", () => {
    const steps = [
      { up: "SELECT 1", down: null },
      { up: "SELECT 2", irreversible: true },
    ] as const

    expect(toMigrationSteps("0001_form", steps, requirement)).toBe(steps)
  })

  it("accepts a step whose up is null, which has nothing to apply", () => {
    const steps = [{ up: null, down: "SELECT 1" }]

    expect(toMigrationSteps("0001_form", steps, requirement)).toBe(steps)
  })

  it("accepts steps with outsideTransaction for the same directions, beside a step that changes nothing in one of them", () => {
    const createFormIndex = {
      up: "CREATE INDEX form_name_idx ON form (name)",
      down: "DROP INDEX form_name_idx",
      outsideTransaction: {
        up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
        down: "DROP INDEX CONCURRENTLY form_name_idx",
      },
    }
    const vacuum = {
      up: "ANALYZE form",
      down: null,
      outsideTransaction: { up: "VACUUM ANALYZE form" },
    }
    const vacuumOnRollback = {
      up: null,
      down: "ANALYZE form",
      outsideTransaction: { down: "VACUUM ANALYZE form" },
    }
    const addValue = {
      up: "ALTER TYPE status ADD VALUE 'draft'",
      irreversible: true,
      outsideTransaction: { up: "ALTER TYPE status ADD VALUE IF NOT EXISTS 'draft'" },
    } as const

    for (const steps of [
      [createFormIndex],
      [createFormIndex, createFormIndex, vacuum, vacuumOnRollback],
      [createFormIndex, addValue],
    ]) {
      expect(toMigrationSteps("0002_index_form", steps, requirement)).toBe(steps)
    }
  })

  // rake-db 2.37.48 recorded a migration that registered no changes as applied: https://github.com/romeerez/orchid-orm/issues/765
  it.each([
    ["undefined, such as of a module without a default export", undefined],
    ["a string", "CREATE TABLE form (id integer)"],
    ["an empty array", []],
  ])("rejects %s", (_, value) => {
    expect(getThrownError(() => toMigrationSteps("0001_form", value, requirement))).toEqual(
      new MigrationError("Migration 0001_form must be a step or a non-empty array of steps", {
        key: "0001_form",
      }),
    )
  })

  it("rejects a step without down that is not marked as irreversible, whose rollback would stay unchecked", () => {
    const steps = [{ up: "SELECT 1", down: null }, { up: "SELECT 2" }]
    const problem =
      "has no down: add down, down: null when there is nothing to undo, or irreversible: true when it cannot be undone"

    expect(getThrownError(() => toMigrationSteps("0001_form", steps, requirement))).toEqual(
      new MigrationError(`Step 2 of migration 0001_form ${problem}`, { key: "0001_form", step: 2 }),
    )
    expect(getThrownError(() => toMigrationSteps(undefined, steps, requirement))).toEqual(
      new MigrationError(`Step 2 of the baseline ${problem}`, { key: undefined, step: 2 }),
    )
  })

  it("rejects a step with a misspelled down, naming the property", () => {
    const error = getThrownError(() =>
      toMigrationSteps(
        "0001_form",
        [
          { up: "SELECT 1", down: null },
          { up: "SELECT 2", donw: "SELECT 3" },
        ],
        requirement,
      ),
    )

    expect(error).toBeInstanceOf(MigrationError)
    expect(error).toMatchObject({
      message: "Step 2 of migration 0001_form has unknown property donw",
      key: "0001_form",
      step: 2,
    })
  })

  it.each([
    ["is not an object with up and either down or irreversible", null],
    [
      "requires up as a non-blank SQL script or a function, or null when there is nothing to apply",
      { down: "SELECT 1" },
    ],
    [
      "requires down as a non-blank SQL script or a function, or null when there is nothing to undo",
      { up: "SELECT 1", down: 1 },
    ],
    [
      "requires irreversible as true, or no irreversible",
      { up: "SELECT 1", down: "SELECT 2", irreversible: false },
    ],
    ["cannot have both down and irreversible", { up: "SELECT 1", down: null, irreversible: true }],
    [
      "requires outsideTransaction as an object with up, down, or both",
      { up: "SELECT 1", down: null, outsideTransaction: "SELECT 2" },
    ],
    [
      "requires outsideTransaction as an object with up, down, or both",
      { up: "SELECT 1", down: null, outsideTransaction: {} },
    ],
    [
      "has unknown property outsideTransaction.donw",
      {
        up: "SELECT 1",
        down: "SELECT 2",
        outsideTransaction: { up: "SELECT 3", donw: "SELECT 4" },
      },
    ],
    [
      "requires outsideTransaction.up as a non-blank SQL script or a function, or no outsideTransaction.up",
      { up: "SELECT 1", down: null, outsideTransaction: { up: " " } },
    ],
    [
      "requires outsideTransaction.down as a non-blank SQL script or a function, or no outsideTransaction.down",
      { up: "SELECT 1", down: "SELECT 2", outsideTransaction: { down: 1 } },
    ],
    [
      "has outsideTransaction.up without a change in up, which applies the step in a transaction",
      { up: null, down: "SELECT 1", outsideTransaction: { up: "SELECT 2" } },
    ],
    [
      "has outsideTransaction.down without a change in down, which rolls the step back in a transaction",
      { up: "SELECT 1", irreversible: true, outsideTransaction: { down: "SELECT 2" } },
    ],
    [
      "has outsideTransaction.down without a change in down, which rolls the step back in a transaction",
      { up: "SELECT 1", down: null, outsideTransaction: { down: "SELECT 2" } },
    ],
    ["requires adopt as an object with when", { up: "SELECT 1", down: null, adopt: "SELECT true" }],
    [
      "requires adopt.when as a non-blank SQL query or a function",
      { up: "SELECT 1", down: null, adopt: { when: true } },
    ],
    [
      "requires adopt.require as a non-blank SQL query or a function, or no adopt.require",
      { up: "SELECT 1", down: null, adopt: { when: "SELECT true", require: " " } },
    ],
    [
      "requires adopt.up as a non-blank SQL script or a function, or no adopt.up",
      { up: "SELECT 1", down: null, adopt: { when: "SELECT true", up: " " } },
    ],
    [
      "requires adopt.checkStructure as a boolean, or no adopt.checkStructure",
      { up: "SELECT 1", down: null, adopt: { when: "SELECT true", checkStructure: "false" } },
    ],
    [
      "cannot have adopt.acceptDifference when adopt.checkStructure is false",
      {
        up: "SELECT 1",
        down: null,
        adopt: { when: "SELECT true", checkStructure: false, acceptDifference: () => true },
      },
    ],
    [
      "requires adopt.acceptDifference as a function, or no adopt.acceptDifference",
      { up: "SELECT 1", down: null, adopt: { when: "SELECT true", acceptDifference: true } },
    ],
    [
      "has unknown property adopt.acceptDiffernce",
      {
        up: "SELECT 1",
        down: null,
        adopt: { when: "SELECT true", acceptDiffernce: () => true },
      },
    ],
    [
      "cannot have both adopt and outsideTransaction",
      {
        up: "SELECT 1",
        down: null,
        adopt: { when: "SELECT true" },
        outsideTransaction: { up: "SELECT 2" },
      },
    ],
  ])("rejects a step that %s", (problem, step) => {
    expect(() => toMigrationSteps("0001_form", [step], requirement)).toThrow(
      `Step 1 of migration 0001_form ${problem}`,
    )
  })

  it("rejects a step that expects a transaction beside one with a change outside a transaction for the same direction", () => {
    const addName = {
      up: "ALTER TABLE form ADD COLUMN name text",
      down: "ALTER TABLE form DROP COLUMN name",
    }
    const createFormIndex = {
      up: "CREATE INDEX form_name_idx ON form (name)",
      down: "DROP INDEX form_name_idx",
    }
    for (const [steps, step, problem] of [
      [
        [addName, { ...createFormIndex, outsideTransaction: { up: "SELECT 1" } }],
        1,
        "has no outsideTransaction.up, which step 2 has",
      ],
      [
        [{ ...createFormIndex, outsideTransaction: { down: "SELECT 1" } }, addName],
        2,
        "has no outsideTransaction.down, which step 1 has",
      ],
    ] as const) {
      const error = getThrownError(() => toMigrationSteps("0002_index_form", steps, requirement))

      expect(error).toBeInstanceOf(MigrationError)
      expect(error).toMatchObject({
        message: `Step ${step} of migration 0002_index_form ${problem}, so they must be in migrations of their own`,
        key: "0002_index_form",
        step,
      })
    }
  })

  it("rejects a step with adopt beside other steps", () => {
    expect(() =>
      toMigrationSteps(
        "0001_form",
        [
          { up: "SELECT 1", down: null, adopt: { when: "SELECT true" } },
          { up: "SELECT 2", down: null },
        ],
        requirement,
      ),
    ).toThrow(
      "Step 1 of migration 0001_form adopts an existing schema, so it must be the only step of its migration",
    )
  })

  it("rejects blank SQL text of up and down, such as of the template of a new migration", () => {
    expect(() =>
      toMigrationSteps("0001_form", { up: " \n ", down: "DROP TABLE form" }, requirement),
    ).toThrow(
      "Step 1 of migration 0001_form requires up as a non-blank SQL script or a function, or null when there is nothing to apply",
    )
    expect(() =>
      toMigrationSteps(
        "0001_form",
        { up: "CREATE TABLE form (id integer)", down: "" },
        requirement,
      ),
    ).toThrow(
      "Step 1 of migration 0001_form requires down as a non-blank SQL script or a function, or null when there is nothing to undo",
    )
  })
})

describe("requireReversible", () => {
  it("accepts steps with a change in down or null", () => {
    requireReversible(
      "0001_form",
      [
        { up: "SELECT 1", down: "SELECT 2" },
        { up: "SELECT 3", down: null },
      ],
      "roll back",
    )
  })

  it("rejects an irreversible step of a migration or of a baseline", () => {
    const steps = [
      { up: "SELECT 1", down: null },
      { up: "SELECT 2", irreversible: true },
    ] as const

    expect(getThrownError(() => requireReversible("0001_form", steps, "roll back"))).toEqual(
      new MigrationError("Cannot roll back: step 2 of migration 0001_form is irreversible", {
        key: "0001_form",
        step: 2,
        direction: "down",
      }),
    )
    expect(getThrownError(() => requireReversible(undefined, steps, "roll back"))).toEqual(
      new MigrationError("Cannot roll back: step 2 of the baseline is irreversible", {
        key: undefined,
        step: 2,
        direction: "down",
      }),
    )
  })

  it("rejects an unmarked step without down from an earlier version of kern-migrations", () => {
    const steps = [{ up: "SELECT 1" }] as unknown as MigrationStep[]

    expect(() => requireReversible("0001_form", steps, "roll back")).toThrow(
      "Cannot roll back: step 1 of migration 0001_form is irreversible",
    )
  })
})
