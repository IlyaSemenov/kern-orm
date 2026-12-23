import * as t from "kern-db/types"
import { defineMigrationTest } from "kern-migrations/testing"

/** Names of the forms that the migration test read in each run. */
export const readNames: string[][] = []

export default defineMigrationTest("stores forms", {
  assertUp: async database => {
    await database.query`INSERT INTO form (id, name) VALUES (1, 'Survey')`
    readNames.push(await database.query`SELECT name FROM form`.pluck(t.text))
  },
})
