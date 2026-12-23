import { describe, expect, it } from "bun:test"

import { sql } from "../expression/sql"
import * as t from "../types"

import type { ColumnDefinitions, TableOptions } from "./table"
import { createTableFactory, declareTable } from "./table"

/** Declares a table with soft delete by its column `deletedAt`, also of definitions that types reject. */
function declare(definitions: ColumnDefinitions, options: object = { softDelete: "deletedAt" }) {
  return () => declareTable("form", definitions, options as TableOptions<string, never>)
}

describe("softDelete", () => {
  it("names the column that marks the deleted records of the table", () => {
    const columns = {
      deletedAt: t.timestamptz.nullable(),
    }

    expect(declareTable("form", columns, { softDelete: "deletedAt" }).softDelete).toBe("deletedAt")
    expect(declareTable("form", columns, {}).softDelete).toBeUndefined()
    expect(declareTable("form", columns).softDelete).toBeUndefined()
  })

  it("takes timestamptz with a precision, timestamptzPortable, and types derived from them", () => {
    const types = [
      t.timestamptz.with(3),
      t.timestamptzPortable,
      t.timestamptz.transform({
        decode: value => new Date(value),
        encode: (value: Date) => value,
      }),
    ]

    for (const type of types) {
      expect(declare({ deletedAt: type.nullable() })().softDelete).toBe("deletedAt")
    }
  })

  it("keeps the key of the column with a naming convention", () => {
    const { declareTable } = createTableFactory({ columnName: () => "deleted_at" })
    const form = declareTable(
      "form",
      {
        deletedAt: t.timestamptz.nullable(),
      },
      { softDelete: "deletedAt" },
    )

    expect(form.softDelete).toBe("deletedAt")
  })

  it("rejects an unknown column", () => {
    const definitions = { deletedAt: t.timestamptz.nullable() }

    for (const softDelete of ["removedAt", "toString", true]) {
      expect(declare(definitions, { softDelete })).toThrow(
        `The softDelete option of table "form" names unknown column "${softDelete}"`,
      )
    }
  })

  it("rejects a column of a type other than timestamptz", () => {
    for (const type of [t.timestamp, t.date, t.boolean]) {
      expect(declare({ deletedAt: type.nullable() })).toThrow(
        `Column "deletedAt" of the softDelete option of table "form" must be of type timestamptz, not ${type.sqlType}`,
      )
    }
  })

  it("rejects a column that is not nullable", () => {
    expect(declare({ deletedAt: t.timestamptz })).toThrow(
      'Column "deletedAt" of the softDelete option of table "form" must be nullable',
    )
  })

  it("rejects a default of inserts or updates, also under another key of the physical column", () => {
    const deletedAt = t.timestamptz.nullable()
    const defaulted = [
      deletedAt.hasDefault(),
      deletedAt.default(null),
      deletedAt.default(sql`now()`),
      deletedAt.defaultOnUpdate(sql`now()`),
    ]

    for (const column of defaulted) {
      expect(declare({ deletedAt: column })).toThrow(
        'Column "deletedAt" of the softDelete option of table "form" must have no default',
      )
      expect(
        declare({
          deletedAt: deletedAt.columnName("deleted_at"),
          archivedAt: column.columnName("deleted_at"),
        }),
      ).toThrow(
        'Column "archivedAt" of table "form", which is the same database column as "deletedAt" of the softDelete option, must have no default',
      )
    }
  })

  it("rejects a singleton table", () => {
    expect(
      declare(
        { deletedAt: t.timestamptz.nullable() },
        { softDelete: "deletedAt", singleton: true },
      ),
    ).toThrow('Singleton table "form" cannot have the softDelete option')
  })
})
