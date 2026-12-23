// Log of a scenario of node:test or Vitest, which run test files in processes of their own.

import { appendFileSync } from "node:fs"

/** Appends `text` with the process that records it as a JSON line to the file at LOG. */
export function record(text: string): void {
  appendFileSync(process.env.LOG!, `${JSON.stringify({ pid: process.pid, text })}\n`)
}
