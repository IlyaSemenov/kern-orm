import { describe, expect, it } from "bun:test"

import * as t from "kern-db/types"

import { describePooledPostgres, describePostgres } from "../../testing/postgres"
import type { MigrationChange, MigrationDatabase } from "../migration"
import { runChange } from "../migration"

import { createIndex } from "./indexes"
import { combineSteps, invertStep } from "./step"
import { describeHelperSchema, inHelperSchema, inHelperSession } from "./testing"

/** Creates a database that adds the text of each script to `statements`, and rejects other statements. */
function createScriptRecorder(statements: string[]): MigrationDatabase {
  return {
    query: () => {
      throw new Error("Unexpected query")
    },
    script: async (text: string | TemplateStringsArray) => {
      statements.push(String(text))
    },
    execute: () => {
      throw new Error("Unexpected statement")
    },
  }
}

describe("invertStep", () => {
  it("swaps up and down", () => {
    expect(invertStep({ up: "CREATE TABLE form ()", down: "DROP TABLE form" })).toEqual({
      up: "DROP TABLE form",
      down: "CREATE TABLE form ()",
    })
  })

  it("swaps up and down of the changes outside a transaction too", () => {
    expect(
      invertStep({
        up: "CREATE INDEX form_name_idx ON form (name)",
        down: "DROP INDEX form_name_idx",
        outsideTransaction: {
          up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
          down: "DROP INDEX CONCURRENTLY form_name_idx",
        },
      }),
    ).toStrictEqual({
      up: "DROP INDEX form_name_idx",
      down: "CREATE INDEX form_name_idx ON form (name)",
      outsideTransaction: {
        up: "DROP INDEX CONCURRENTLY form_name_idx",
        down: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
      },
    })
    expect(
      invertStep({
        up: "CREATE INDEX form_name_idx ON form (name)",
        down: "DROP INDEX form_name_idx",
        outsideTransaction: { up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)" },
      }),
    ).toStrictEqual({
      up: "DROP INDEX form_name_idx",
      down: "CREATE INDEX form_name_idx ON form (name)",
      outsideTransaction: { down: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)" },
    })
  })

  it("gives down: null for a step whose up is null", () => {
    const change = "DELETE FROM form WHERE name IS NULL"

    expect(invertStep({ up: null, down: change })).toStrictEqual({ up: change, down: null })
  })

  it("rejects a step without a change in down, whose inverted step would apply nothing", () => {
    const up = "UPDATE form SET slug = ''"

    expect(() => invertStep({ up, irreversible: true })).toThrow(
      "Cannot invert a step without a change in down",
    )
    expect(() => invertStep({ up, down: null })).toThrow(
      "Cannot invert a step without a change in down",
    )
  })

  it("rejects a step that adopts a schema, since its down would adopt nothing", () => {
    const adopt = { when: "SELECT true" }

    expect(() =>
      invertStep({ up: "CREATE TABLE form ()", down: "DROP TABLE form", adopt }),
    ).toThrow("Cannot invert a step that adopts an existing schema")
  })

  it("rejects a step with a misspelled down instead of hiding it", () => {
    const step = { up: "CREATE TABLE form ()", donw: "DROP TABLE form" }

    // @ts-expect-error -- a step needs down
    expect(() => invertStep(step)).toThrow("The step of invertStep has unknown property donw")
  })
})

describe("combineSteps", () => {
  it("joins the scripts of up in order and those of down in reverse order, skipping a step without a change in the direction", () => {
    expect(
      combineSteps(
        { up: "CREATE TABLE form ()", down: "DROP TABLE form" },
        { up: "UPDATE app SET version = 2", down: null },
        { up: "CREATE TABLE tag ()", down: "DROP TABLE tag" },
        { up: null, down: "DELETE FROM app" },
      ),
    ).toEqual({
      up: "CREATE TABLE form ()\n;\nUPDATE app SET version = 2\n;\nCREATE TABLE tag ()",
      down: "DELETE FROM app\n;\nDROP TABLE tag\n;\nDROP TABLE form",
    })
  })

  it("keeps the change of one step", () => {
    const up = async () => {}

    expect(combineSteps({ up, down: "DROP TABLE form" })).toEqual({ up, down: "DROP TABLE form" })
  })

  it("returns null for a direction when every step has null there", () => {
    const update = { up: "UPDATE app SET version = 2", down: null }
    const deleteOnRollback = { up: null, down: "DELETE FROM app" }

    expect(combineSteps(update, update).down).toBeNull()
    expect(combineSteps(deleteOnRollback, deleteOnRollback).up).toBeNull()
  })

  it("is irreversible when a step is, so that a rollback rejects instead of undoing only the other steps", () => {
    const step = combineSteps(
      { up: "CREATE TABLE form ()", down: "DROP TABLE form" },
      { up: "DELETE FROM app", irreversible: true },
    )

    expect(step).toStrictEqual({
      up: "CREATE TABLE form ()\n;\nDELETE FROM app",
      irreversible: true,
    })
  })

  it("runs the functions and scripts of each direction in order, waiting for each", async () => {
    const statements: string[] = []
    let gate = Promise.withResolvers<void>()
    const database = createScriptRecorder(statements)
    const wait = (name: string) => async () => {
      statements.push(`${name} started`)
      await gate.promise
      statements.push(`${name} ended`)
    }
    const step = combineSteps(
      { up: "CREATE TABLE form ()", down: "DROP TABLE form" },
      { up: wait("convert"), down: wait("restore") },
      { up: "CREATE TABLE tag ()", down: "DROP TABLE tag" },
    )
    /** Runs `change` and lists the statements before and after the function of the middle step resolves. */
    const run = async (change: MigrationChange) => {
      statements.length = 0
      gate = Promise.withResolvers<void>()
      const running = runChange(database, change)
      await new Promise(resolve => setTimeout(resolve, 10))
      const waiting = [...statements]
      gate.resolve()
      await running
      return { waiting, done: [...statements] }
    }

    expect(await run(step.up!)).toEqual({
      waiting: ["CREATE TABLE form ()", "convert started"],
      done: ["CREATE TABLE form ()", "convert started", "convert ended", "CREATE TABLE tag ()"],
    })
    expect(await run(step.down!)).toEqual({
      waiting: ["DROP TABLE tag", "restore started"],
      done: ["DROP TABLE tag", "restore started", "restore ended", "DROP TABLE form"],
    })
  })

  it("combines the changes outside a transaction, skipping a step whose down is null", async () => {
    const statements: string[] = []
    const database = createScriptRecorder(statements)
    const step = combineSteps(
      {
        up: "CREATE INDEX form_name_idx ON form (name)",
        down: "DROP INDEX form_name_idx",
        outsideTransaction: {
          up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
          down: "DROP INDEX CONCURRENTLY form_name_idx",
        },
      },
      {
        up: "ANALYZE form",
        down: null,
        outsideTransaction: { up: "VACUUM ANALYZE form" },
      },
      {
        up: "CREATE INDEX tag_name_idx ON tag (name)",
        down: "DROP INDEX tag_name_idx",
        outsideTransaction: {
          up: "CREATE INDEX CONCURRENTLY tag_name_idx ON tag (name)",
          down: "DROP INDEX CONCURRENTLY tag_name_idx",
        },
      },
    )

    expect(step).toStrictEqual({
      up: "CREATE INDEX form_name_idx ON form (name)\n;\nANALYZE form\n;\nCREATE INDEX tag_name_idx ON tag (name)",
      down: "DROP INDEX tag_name_idx\n;\nDROP INDEX form_name_idx",
      outsideTransaction: { up: expect.any(Function), down: expect.any(Function) },
    })
    await runChange(database, step.outsideTransaction!.up!)
    await runChange(database, step.outsideTransaction!.down!)
    expect(statements).toEqual([
      "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)",
      "VACUUM ANALYZE form",
      "CREATE INDEX CONCURRENTLY tag_name_idx ON tag (name)",
      "DROP INDEX CONCURRENTLY tag_name_idx",
      "DROP INDEX CONCURRENTLY form_name_idx",
    ])
  })

  it("combines the changes outside a transaction of one direction with a step that changes nothing in it", () => {
    const dropConcurrently = "DROP INDEX CONCURRENTLY IF EXISTS form_name_idx"
    const step = combineSteps(
      {
        up: "CREATE INDEX form_name_idx ON form (name)",
        down: "DROP INDEX form_name_idx",
        outsideTransaction: { down: dropConcurrently },
      },
      { up: "UPDATE app SET version = 2", down: null },
    )

    expect(step).toStrictEqual({
      up: "CREATE INDEX form_name_idx ON form (name)\n;\nUPDATE app SET version = 2",
      down: "DROP INDEX form_name_idx",
      outsideTransaction: { down: dropConcurrently },
    })
  })

  it("keeps only the changes of up outside a transaction when a step is irreversible", () => {
    const step = combineSteps(createIndex("form", ["name"], { concurrently: true }), {
      up: "ALTER TYPE status ADD VALUE 'draft'",
      irreversible: true,
      outsideTransaction: { up: "ALTER TYPE status ADD VALUE IF NOT EXISTS 'draft'" },
    })

    expect(step).toStrictEqual({
      up: `CREATE INDEX "form_name_idx" ON "form" (name)\n;\nALTER TYPE status ADD VALUE 'draft'`,
      irreversible: true,
      outsideTransaction: { up: expect.any(Function) },
    })
  })

  it("rejects a step with a misspelled down instead of hiding it", () => {
    const step = { up: "CREATE TABLE form ()", donw: "DROP TABLE form" }

    // @ts-expect-error -- a step needs down
    expect(() => combineSteps({ up: "CREATE TABLE tag ()", down: "DROP TABLE tag" }, step)).toThrow(
      "Step 2 of combineSteps has unknown property donw",
    )
  })

  it("rejects a step without the change outside a transaction that another step has for the same direction", () => {
    const createFormIndex = {
      up: "CREATE INDEX form_name_idx ON form (name)",
      down: "DROP INDEX form_name_idx",
      outsideTransaction: { up: "CREATE INDEX CONCURRENTLY form_name_idx ON form (name)" },
    }

    expect(() =>
      combineSteps({ up: "CREATE TABLE tag ()", down: "DROP TABLE tag" }, createFormIndex),
    ).toThrow(
      "Step 1 of combineSteps has no outsideTransaction.up, which step 2 has, so they must be in migrations of their own",
    )
    expect(() =>
      combineSteps(createFormIndex, createIndex("tag", ["name"], { concurrently: true })),
    ).toThrow(
      "Step 1 of combineSteps has no outsideTransaction.down, which step 2 has, so they must be in migrations of their own",
    )
  })

  it("rejects a step that adopts a schema, whose check covers the whole schema", () => {
    const adopt = { when: "SELECT true" }

    expect(() =>
      combineSteps({ up: "CREATE TABLE form ()", down: "DROP TABLE form", adopt }),
    ).toThrow(
      "Step 1 of combineSteps adopts an existing schema, so it must be the only step of its migration",
    )
  })

  it("rejects an empty list of steps", () => {
    expect(() => combineSteps()).toThrow("combineSteps requires at least one step")
  })
})

describePostgres("combineSteps in PostgreSQL", ({ database, testTransaction }) => {
  it("runs a script after one that ends with a line comment", async () => {
    const step = combineSteps(
      { up: "CREATE TABLE form (id integer) -- forms", irreversible: true },
      { up: "CREATE TABLE tag (id integer)", irreversible: true },
    )

    const tables = await testTransaction(() =>
      inHelperSchema(database, async () => {
        await runChange(database, step.up)
        return await database.query`
          SELECT table_name::text FROM information_schema.tables WHERE table_schema = 'migrations_helpers' ORDER BY table_name
        `.pluck(t.text)
      }),
    )

    expect(tables).toEqual(["form", "tag"])
  })
})

describePooledPostgres("combineSteps outside a transaction", ({ database, recordStatements }) => {
  it("builds indexes concurrently, continues after a failed build with the index that it left, and drops them", async () => {
    const step = combineSteps(
      createIndex("form", ["name"], { concurrently: true }),
      createIndex("tag", ["name"], { unique: true, concurrently: true }),
    )
    const { up, down } = step.outsideTransaction!
    /** Runs `change` and returns the statements that build and drop indexes. */
    const recordChanges = async (change: MigrationChange) => {
      const statements = await recordStatements(() => runChange(database, change))
      return statements.filter(text => text.includes("CONCURRENTLY"))
    }

    const result = await inHelperSession(database, async () => {
      await database.script(
        "CREATE TABLE form (name text); CREATE TABLE tag (name text); INSERT INTO tag VALUES ('a'), ('a')",
      )
      const before = await describeHelperSchema(database)
      const failure = await runChange(database, up!).catch((error: unknown) => error)
      await database.script("DELETE FROM tag")
      const built = await recordChanges(up!)
      const outside = await describeHelperSchema(database)
      const dropped = await recordChanges(down!)
      const after = await describeHelperSchema(database)
      await runChange(database, step.up)
      const inside = await describeHelperSchema(database)
      return { before, failure, built, outside, dropped, after, inside }
    })

    expect(result.failure).toMatchObject({ code: "23505" })
    expect(result.built).toEqual([
      'DROP INDEX CONCURRENTLY "tag_name_idx"',
      'CREATE UNIQUE INDEX CONCURRENTLY "tag_name_idx" ON "tag" (name)',
    ])
    expect(result.outside).toEqual(result.inside)
    expect(result.dropped).toEqual([
      'DROP INDEX CONCURRENTLY "tag_name_idx"',
      'DROP INDEX CONCURRENTLY "form_name_idx"',
    ])
    expect(result.after).toEqual(result.before)
  })
})
