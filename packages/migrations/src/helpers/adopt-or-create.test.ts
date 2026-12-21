import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { adoptOrCreate } from "./adopt-or-create"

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
})
