// Log of the statements of a database in the console, see `log` of `createDatabase`.

import { inspect } from "node:util"

import type { StatementEvent } from "./events"

/** Writes the event of a statement to the console, a failed one to `console.error`, without throwing. */
export function logStatement(event: StatementEvent): void {
  try {
    if (event.error) {
      console.error(formatStatement(event, hasColors(process.stderr)))
    } else {
      console.log(formatStatement(event, hasColors(process.stdout)))
    }
  } catch {
    // A console that throws, or an error or a value that cannot be written, must not reach the handler of the application or the statement.
  }
}

/** Tells whether to write colors to `stream`: to a terminal, unless `NO_COLOR` is set to a value that is not empty, see https://no-color.org. */
export function hasColors(stream: { readonly isTTY?: boolean }): boolean {
  return stream.isTTY === true && !process.env.NO_COLOR
}

/** Formats the event of a statement as its duration, its SQL text, its parameters, if any, and its error, if it failed. */
export function formatStatement(event: StatementEvent, colors: boolean): string {
  const { kind, text, parameters, duration, error } = event
  const paint = (codes: string, part: string) =>
    colors ? `\u001b[${codes}m${part}\u001b[0m` : part
  let line = `${paint("36", `(${duration.toFixed(1)}ms)`)} `
  // Dim statements of transactions leave the queries between them easy to find.
  line += paint(error ? "31" : kind === "transaction" ? "2" : "1;34", text)
  if (parameters.length > 0) {
    line += ` ${paint("33", `[${parameters.map(formatValue).join(", ")}]`)}`
  }
  if (error) {
    line += ` ${paint("1;31", `Error: ${error.message}`)}`
  }
  return line
}

/** Formats a parameter on one line: PostgreSQL text in quotes, or a value that the client serializes, such as a `Date`, as the console shows it. */
function formatValue(value: unknown): string {
  return inspect(value, { compact: true, breakLength: Infinity, depth: null })
}
