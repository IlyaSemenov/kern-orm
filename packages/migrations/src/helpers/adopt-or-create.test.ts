import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { adoptOrCreate } from "./adopt-or-create"
import { createIndex } from "./indexes"

const createForm = { up: "CREATE TABLE form ()", down: "DROP TABLE form" }

describe("adoptOrCreate", () => {
  it("combines the steps of the migration into one step that adopts", () => {
    const adopt = { when: "SELECT true", up: "SELECT 1", acceptDifference: () => true }

    expect(
      adoptOrCreate({
        migration: [createForm, { up: "CREATE TABLE tag ()", down: "DROP TABLE tag" }],
        adopt,
      }),
    ).toEqual({
      up: "CREATE TABLE form ()\n;\nCREATE TABLE tag ()",
      down: "DROP TABLE tag\n;\nDROP TABLE form",
      adopt,
    })
  })

  it("rejects an empty migration and identifies the first invalid step", () => {
    for (const [migration, message] of [
      [[], "The migration of adoptOrCreate requires at least one step"],
      [
        { up: "CREATE TABLE form ()" },
        "Step 1 of the migration of adoptOrCreate has no down: add down, down: null when there is nothing to undo, or irreversible: true when it cannot be undone",
      ],
      [
        [createForm, { ...createForm, donw: "DROP TABLE form" }],
        "Step 2 of the migration of adoptOrCreate has unknown property donw",
      ],
    ] as const) {
      expect(
        getThrownError(() =>
          adoptOrCreate({ migration: migration as never, adopt: { when: "SELECT true" } }),
        ),
      ).toEqual(new Error(message))
    }
  })

  it("rejects outsideTransaction on any step of the migration", () => {
    const createFormIndex = createIndex("form", ["name"], { concurrently: true })
    const createTagIndex = createIndex("tag", ["name"], { concurrently: true })
    const createIndexInTransaction = {
      up: "CREATE INDEX form_name_idx ON form (name)",
      down: "DROP INDEX form_name_idx",
      outsideTransaction: { down: "DROP INDEX CONCURRENTLY IF EXISTS form_name_idx" },
    }
    const deleteForms = { up: "DELETE FROM form", irreversible: true } as const
    for (const migration of [
      createFormIndex,
      [createFormIndex, createTagIndex],
      [createForm, createFormIndex],
      [createIndexInTransaction, deleteForms],
    ]) {
      expect(
        getThrownError(() => adoptOrCreate({ migration, adopt: { when: "SELECT true" } })),
      ).toEqual(
        new Error("The migration of adoptOrCreate cannot have a step with outsideTransaction"),
      )
    }
  })

  it("rejects adopt that is missing or lacks when", () => {
    for (const [adopt, problem] of [
      [undefined, "requires adopt as an object with when"],
      [{}, "requires adopt.when as a non-blank SQL query or a function"],
    ] as const) {
      expect(
        getThrownError(() => adoptOrCreate({ migration: createForm, adopt: adopt as never })),
      ).toEqual(new Error(`The step of adoptOrCreate ${problem}`))
    }
  })

  it("rejects require outside the adopt object", () => {
    expect(
      getThrownError(() =>
        adoptOrCreate({
          migration: createForm,
          adopt: { when: "SELECT true" },
          require: "SELECT false",
        } as never),
      ),
    ).toEqual(new TypeError('adoptOrCreate has no option "require"'))
  })
})
