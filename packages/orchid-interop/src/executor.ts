// Execution of compiled Orchid statements through a Kern database, with any codecs.

import type { DriverResult } from "kern-db"

/** Fields of a result that Orchid reads, with the nullable count of both postgres.js and node-postgres for commands without a row count. */
export interface OrchidResult<Row = Record<string, unknown>> {
  readonly rowCount: number | null
  readonly rows: Row[]
  readonly fields: { name: string }[]
}

/** Returns the parser of the result values of the PostgreSQL type with the OID `oid`; SQL `NULL` does not reach it. */
export type GetParser = (oid: number) => (value: string) => unknown

/** Runs a statement with the JavaScript values of its parameters, and returns the text result with the parsers of its values. */
export type StatementRunner = (
  text: string,
  values: readonly unknown[],
) => Promise<{ result: DriverResult; getParser: GetParser }>

/** Execution of compiled Orchid statements. */
export interface OrchidExecutor {
  /** Returns object rows. */
  query(text: string, values?: readonly unknown[]): Promise<OrchidResult>
  /** Returns positional rows, preserving repeated column names. */
  arrays(text: string, values?: readonly unknown[]): Promise<OrchidResult<unknown[]>>
}

/** Creates an executor that decodes the text results of `run`. */
export function createExecutor(run: StatementRunner): OrchidExecutor {
  return {
    async query(text, values = []) {
      const { result, getParser } = await run(text, values)
      return decodeResult(result, getParser, false)
    },
    async arrays(text, values = []) {
      const { result, getParser } = await run(text, values)
      return decodeResult(result, getParser, true)
    },
  }
}

/** Decodes each column with the parser of its OID, preserving SQL null without invoking a parser. */
function decodeResult(
  result: DriverResult,
  getParser: GetParser,
  arrays: true,
): OrchidResult<unknown[]>
function decodeResult(result: DriverResult, getParser: GetParser, arrays: false): OrchidResult
function decodeResult(
  result: DriverResult,
  getParser: GetParser,
  arrays: boolean,
): OrchidResult<unknown[] | Record<string, unknown>> {
  const fields: { name: string }[] = []
  const parsers: ((value: string) => unknown)[] = []
  // Resolve one parser per result column, including for empty results.
  for (const column of result.columns) {
    fields.push({ name: column.name })
    parsers.push(getParser(column.type))
  }
  const rows: (unknown[] | Record<string, unknown>)[] = []
  for (const source of result.rows) {
    const row: unknown[] | Record<string, unknown> = arrays ? [] : {}
    for (let index = 0; index < fields.length; index++) {
      const value = source[index]!
      const decoded = value === null ? null : parsers[index]!(value)
      if (arrays) {
        ;(row as unknown[]).push(decoded)
      } else {
        const name = fields[index]!.name
        // A SQL alias must be an own data property, including the inherited __proto__ setter.
        if (name === "__proto__") {
          Object.defineProperty(row, name, {
            value: decoded,
            enumerable: true,
            configurable: true,
            writable: true,
          })
        } else {
          ;(row as Record<string, unknown>)[name] = decoded
        }
      }
    }
    rows.push(row)
  }
  return { rowCount: getRowCount(result), rows, fields }
}

/** Restores the null of postgres.js and node-postgres for commands whose PostgreSQL tag has no count; Kern represents it as zero. */
function getRowCount(result: DriverResult): number | null {
  if (result.count !== 0) return result.count
  // PostgreSQL's counted command tags: https://www.postgresql.org/docs/18/protocol-message-formats.html#PROTOCOL-MESSAGE-FORMATS-COMMANDCOMPLETE
  switch (result.command) {
    case "SELECT":
    case "INSERT":
    case "UPDATE":
    case "DELETE":
    case "MERGE":
    case "COPY":
    case "FETCH":
    case "MOVE":
      return 0
    default:
      return null
  }
}
