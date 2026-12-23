// Verifies a history with its migration tests, both listed by `import.meta.glob`, as the documentation shows for Vitest.

import { expect, it } from "bun:test"

import { defineMigrations } from "kern-migrations"
import { verifyMigrations } from "kern-migrations/testing"

import { describePostgres } from "../testing/postgres"

import { readNames } from "./migrations/0001_create_form.migration-test"

describePostgres("import.meta.glob", ({ database, testTransaction }) => {
  // Bun has no `import.meta.glob`, which Vitest compiles where a module calls it.
  it.skipIf(!!process.versions.bun)(
    "lists the migrations of a history and their migration tests",
    async () => {
      const history = defineMigrations(
        // @ts-expect-error: only the types of Vite declare `glob`.
        import.meta.glob(["./migrations/*.ts", "!./migrations/*.migration-test.ts"]),
      )
      // @ts-expect-error: only the types of Vite declare `glob`.
      const tests = import.meta.glob("./migrations/*.migration-test.ts")

      await testTransaction(() => verifyMigrations(database, history, { tests }))

      expect(readNames).toEqual([["Survey"]])
    },
  )
})
