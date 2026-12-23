// Database of the scenarios of node:test and Vitest, whose driver records every statement and release with its connection in the log of the scenario.

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, createStatement } from "kern-db"

import { record } from "./record"

const { driver, statements, releases } = createRecordingDriver({
  // The driver adds a statement or a release to its list right before it calls these functions.
  respond({ text }) {
    record(`${statements.at(-1)!.connection}: ${text}`)
    return {}
  },
  release: () => record(`${releases.at(-1)!.connection}: release`),
})

export const database = createDatabase({ driver, test: true })

/** Executes a statement named `text`. */
export async function run(text: string): Promise<void> {
  await database.execute(createStatement(text))
}
