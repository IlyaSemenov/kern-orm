import { defineConfig } from "tsdown"

/**
 * Declarations that load the internal entry point: those of the entry points whose values have types that they do not export.
 *
 * `types`, `db/types`, `db/builder`, and the drivers export all the types of their values instead; see contributing/decisions/packages/internal-entry-points.md.
 */
const internalConsumers = ["index.d.mts", "db.d.mts", "testing.d.mts"]

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/internal.ts",
    "src/testing.ts",
    "src/types.ts",
    "src/db.ts",
    "src/db/builder.ts",
    "src/db/bun-sql.ts",
    "src/db/node-postgres.ts",
    "src/db/postgres-js.ts",
    "src/db/types.ts",
  ],
  format: "esm",
  dts: true,
  // TypeScript names an inferred type only through a module that the program loads, and tsdown drops an empty import of types from the sources.
  banner: ({ fileName }) =>
    internalConsumers.includes(fileName)
      ? { dts: 'import type {} from "./internal.mjs";' }
      : undefined,
  exports: true,
  publint: true,
  attw: {
    profile: "esm-only",
  },
})
