import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import type { DatabaseStructure, StructureObject } from "./structure"
import type { AcceptDifference, StructureDifference } from "./structure-check"
import { checkStructure, StructureMismatchError } from "./structure-check"

/** Creates a structure of schema `public` described by PostgreSQL 18. */
function createStructure(...objects: readonly StructureObject[]): DatabaseStructure {
  return { schemaName: "public", serverVersion: 18, objects }
}

/** Creates a table with the names of its columns in order. */
function createTable(name: string, ...columns: readonly string[]): StructureObject {
  return { object: "table", name, table: name, columns, definition: `table ${name}` }
}

/** Creates a column of a table with its type and constraints. */
function createColumn(table: string, name: string, definition: string): StructureObject {
  return {
    object: "column",
    name,
    table,
    definition: `column ${table}.${name} ${definition}`,
  }
}

/** Creates a function `touch` with the types of its arguments. */
function createTouch(args: string, result = "void"): StructureObject {
  return {
    object: "function",
    name: "touch",
    variant: args,
    definition: `function CREATE OR REPLACE FUNCTION public.touch(${args})\n RETURNS ${result}`,
  }
}

/** Creates a collation `nordic` of an encoding, given as its number. */
function createCollation(encoding: string, owner = ""): StructureObject {
  return {
    object: "collation",
    name: "nordic",
    variant: encoding,
    definition: `collation nordic {"collencoding": ${encoding}}${owner}`,
  }
}

const id = createColumn("form", "id", "integer NOT NULL")
const name = createColumn("form", "name", "text NOT NULL")
const form = createTable("form", "id", "name")
const expected = createStructure(id, name, form)

/** Checks a structure of `objects` and returns the differences and the message of the error that it must throw. */
function check(objects: readonly StructureObject[], from = expected) {
  const error = getThrownError(() => checkStructure(createStructure(...objects), from))
  expect(error).toBeInstanceOf(StructureMismatchError)
  const { differences, message } = error as StructureMismatchError
  return { differences, lines: message.split("\n").slice(1) }
}

describe("checkStructure", () => {
  it("accepts structures of the same objects", () => {
    expect(() => checkStructure(createStructure(id, name, form), expected)).not.toThrow()
  })

  it("gives the objects that only one structure has and those that differ, in the order of their definitions", () => {
    const actual = createStructure(
      createColumn("form", "id", "bigint NOT NULL"),
      createColumn("form", "note", "text"),
      createTouch(""),
      createTable("form", "id", "note"),
    )

    expect(getThrownError(() => checkStructure(actual, expected))).toEqual(
      new StructureMismatchError(
        [
          "The structure of schema public differs from the expected one (- expected, + actual):",
          "  - column form.id integer NOT NULL",
          "  + column form.id bigint NOT NULL",
          "  - column form.name text NOT NULL",
          "  + column form.note text",
          "  + function CREATE OR REPLACE FUNCTION public.touch()\n     RETURNS void",
        ].join("\n"),
        [
          {
            type: "changed",
            object: "column",
            name: "id",
            table: "form",
            expected: "column form.id integer NOT NULL",
            actual: "column form.id bigint NOT NULL",
          },
          {
            type: "missing",
            object: "column",
            name: "name",
            table: "form",
            expected: "column form.name text NOT NULL",
          },
          {
            type: "unexpected",
            object: "column",
            name: "note",
            table: "form",
            actual: "column form.note text",
          },
          {
            type: "unexpected",
            object: "function",
            name: "touch",
            table: undefined,
            actual: "function CREATE OR REPLACE FUNCTION public.touch()\n RETURNS void",
          },
        ],
      ),
    )
  })

  it("tells functions of one name by the types of their arguments", () => {
    const from = createStructure(createTouch("integer"), createTouch("text"))

    expect(
      check([createTouch("integer"), createTouch("text", "text")], from).differences,
    ).toMatchObject([{ type: "changed" }])
    expect(check([createTouch("integer"), createTouch("date")], from).differences).toMatchObject([
      { type: "unexpected", actual: createTouch("date").definition },
      { type: "missing", expected: createTouch("text").definition },
    ])
  })

  it("tells collations of one name by their encodings", () => {
    const [latin1, latin9] = [createCollation("8"), createCollation("16")]
    const from = createStructure(latin1, latin9)

    expect(check([latin9], from).differences).toMatchObject([
      { type: "missing", expected: latin1.definition },
    ])
    expect(check([latin1, latin9], createStructure(latin9)).differences).toMatchObject([
      { type: "unexpected", actual: latin1.definition },
    ])
    expect(check([createCollation("8", " OWNER other"), latin9], from).differences).toMatchObject([
      { type: "changed", expected: latin1.definition },
    ])
  })

  it("gives a table that only one structure has as one difference", () => {
    const tag = [
      createColumn("tag", "id", "integer"),
      { object: "index", name: "tag_idx", table: "tag", definition: "index tag_idx" } as const,
      createTable("tag", "id"),
    ]

    expect(check([id, name, form, ...tag]).lines).toEqual(["  + table tag"])
    expect(check([id, name, form], createStructure(id, name, form, ...tag)).lines).toEqual([
      "  - table tag",
    ])
  })

  it("reports only the table and the view when a view replaces a table of the same name", () => {
    const view: StructureObject = {
      object: "view",
      name: "form",
      table: "form",
      columns: ["id"],
      definition: "view form SELECT 1 AS id",
    }

    expect(check([createColumn("form", "id", "integer"), view]).lines).toEqual([
      "  - table form",
      "  + view form SELECT 1 AS id",
    ])
  })

  it("compares the order of the columns that both structures have", () => {
    const note = createColumn("form", "note", "text")

    expect(check([id, name, note, createTable("form", "note", "id", "name")]).lines).toEqual([
      "  + column form.note text",
    ])
    expect(check([id, name, createTable("form", "name", "id")])).toEqual({
      differences: [
        {
          type: "changed",
          object: "column order",
          name: "form",
          table: "form",
          expected: "column order form (id, name)",
          actual: "column order form (name, id)",
        },
      ],
      lines: ["  - column order form (id, name)", "  + column order form (name, id)"],
    })
  })

  it("rejects structures of schemas of different names", () => {
    const actual: DatabaseStructure = { ...expected, schemaName: "app" }

    expect(getThrownError(() => checkStructure(actual, expected))).toEqual(
      new Error(
        "Cannot compare the structures of schemas app and public: definitions name their schemas",
      ),
    )
  })

  it("rejects structures of different major versions of PostgreSQL", () => {
    const actual: DatabaseStructure = { ...expected, serverVersion: 17 }

    expect(getThrownError(() => checkStructure(actual, expected))).toEqual(
      new Error(
        "Cannot compare structures described by PostgreSQL 17 and 18, which format definitions differently",
      ),
    )
  })

  it("rejects an unknown option, such as a misspelled acceptDifference, before comparing the structures", () => {
    const options = { acceptDifferences: () => true } as object

    expect(getThrownError(() => checkStructure(createStructure(), expected, options))).toEqual(
      new TypeError('checkStructure has no option "acceptDifferences"'),
    )
  })

  describe("acceptDifference", () => {
    const backup = createTable("form_backup", "id")
    const actual = createStructure(
      id,
      createColumn("form", "note", "text"),
      createColumn("form", "status", "text NOT NULL"),
      createColumn("form_backup", "id", "integer"),
      form,
      backup,
    )

    /** Checks `actual` with `acceptDifference` and returns the names of the objects of the other differences. */
    function listRejected(acceptDifference: AcceptDifference): string[] {
      const error = getThrownError(() => checkStructure(actual, expected, { acceptDifference }))
      return (error as StructureMismatchError).differences.map(
        ({ table, name }) => `${table}.${name}`,
      )
    }

    it("accepts the differences for which it returns true, such as of an extra table", () => {
      expect(listRejected(difference => difference.table === "form_backup")).toEqual([
        "form.name",
        "form.note",
        "form.status",
      ])
    })

    it("may accept an extra column by its definition", () => {
      expect(
        listRejected(
          difference =>
            difference.type === "unexpected" &&
            difference.object === "column" &&
            !difference.actual.includes("NOT NULL"),
        ),
      ).toEqual(["form.name", "form.status", "form_backup.form_backup"])
    })

    it("passes the check when it accepts every difference", () => {
      const seen: StructureDifference[] = []

      checkStructure(actual, expected, {
        acceptDifference: difference => seen.push(difference) > 0,
      })

      expect(seen).toHaveLength(4)
    })

    it("must return a boolean, not a promise, which would accept every difference", () => {
      const acceptDifference = (async () => false) as unknown as AcceptDifference

      expect(getThrownError(() => checkStructure(actual, expected, { acceptDifference }))).toEqual(
        new TypeError("acceptDifference must return a boolean"),
      )
    })
  })
})
