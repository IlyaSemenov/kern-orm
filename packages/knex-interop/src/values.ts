// Conversion between the text values of Kern and the values that Knex gets from `pg`.

import type { DriverResult, TextValue } from "kern-db"
import pg from "pg"

/** Parsers of result values by the type of their column, such as `types` of `pg`. */
export interface TypeParsers {
  /** Returns the parser of the text values of the PostgreSQL type with the OID `oid`. */
  // `any`, since the types of `pg` declare parsers that take a string and parsers that take a number.
  getTypeParser(oid: number, format: "text"): (value: any) => unknown
}

/** Result of a query in the shape of `pg`, which Knex, Objection, and the callers of raw queries read. */
export interface PgResult {
  command: string | null
  /** Number of rows of the command, or `null` for a command without one, such as `CREATE TABLE`. */
  rowCount: number | null
  rows: Record<string, unknown>[]
  fields: { name: string; dataTypeID: number }[]
}

/**
 * `prepareValue` of `pg`, which its types omit.
 *
 * It returns `undefined` when `JSON.stringify` does, such as for an object whose `toJSON` returns `undefined`.
 */
const { prepareValue } = (
  pg as unknown as {
    utils: { prepareValue: (value: unknown) => string | Buffer | null | undefined }
  }
).utils

/**
 * Serializes the bindings of a query as `pg` does.
 *
 * `pg` sends a `Buffer` in the binary format of its parameter, which Kern does not have, so a buffer becomes the text of a `bytea`.
 */
export function encodeBindings(bindings: readonly unknown[] | null | undefined): TextValue[] {
  const parameters: TextValue[] = []
  if (bindings) {
    for (const binding of bindings) {
      // `pg` sends `undefined` as NULL too.
      const value = prepareValue(binding) ?? null
      parameters.push(Buffer.isBuffer(value) ? `\\x${value.toString("hex")}` : value)
    }
  }
  return parameters
}

/** Commands whose tag has a number of rows; `CREATE TABLE AS` completes as `SELECT`. */
const countedCommands: ReadonlySet<string | undefined> = /* @__PURE__ */ new Set([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "FETCH",
  "MOVE",
  "COPY",
])

/** Converts a result of Kern to that of `pg`, with the values that `types` parses. */
export function toPgResult(result: DriverResult, types: TypeParsers): PgResult {
  const { columns } = result
  const fields: PgResult["fields"] = []
  const parsers: ((value: string) => unknown)[] = []
  for (const { name, type } of columns) {
    fields.push({ name, dataTypeID: type })
    parsers.push(types.getTypeParser(type, "text"))
  }
  const rows: PgResult["rows"] = []
  for (const source of result.rows) {
    const row: Record<string, unknown> = {}
    for (let index = 0; index < columns.length; index++) {
      const text = source[index]!
      const value = text === null ? null : parsers[index]!(text)
      const { name } = columns[index]!
      if (name === "__proto__") {
        // Assigning it would change the prototype of the row instead of adding the column.
        Object.defineProperty(row, name, {
          value,
          configurable: true,
          enumerable: true,
          writable: true,
        })
      } else {
        // The last of the columns of one name wins, as in `pg`.
        row[name] = value
      }
    }
    rows.push(row)
  }
  // `pg` gives the first word of a tag of several words, such as `CREATE` of `CREATE TABLE`.
  const command = result.command?.split(" ", 1)[0]
  return {
    command: command ?? null,
    rowCount: countedCommands.has(command) ? result.count : null,
    rows,
    fields,
  }
}
