import { defineConfig } from "tsdown"

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/builder.ts",
    "src/bun-sql.ts",
    "src/internal.ts",
    "src/node-postgres.ts",
    "src/postgres-js.ts",
    "src/testing.ts",
    "src/types.ts",
  ],
  format: "esm",
  dts: true,
  // TypeScript names an inferred type only through a module that the program loads, and tsdown drops an empty import of types from the sources.
  // The other entry points export all the types of their values instead.
  // See contributing/decisions/packages/internal-entry-points.md.
  banner: ({ fileName }) =>
    fileName === "index.d.mts" ? { dts: 'import type {} from "./internal.mjs";' } : undefined,
  exports: true,
  publint: true,
  attw: {
    profile: "esm-only",
  },
})
