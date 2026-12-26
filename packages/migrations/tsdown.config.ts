import { defineConfig } from "tsdown"

/** Declarations that load the root, which exports the types of their values: those of the entry points that do not export them. */
const rootConsumers = ["cli.d.mts", "testing.d.mts"]

export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts", "src/testing.ts"],
  format: "esm",
  dts: true,
  // TypeScript names an inferred type only through a module that the program loads, and tsdown drops an empty import of types from the sources.
  banner: ({ fileName }) =>
    rootConsumers.includes(fileName) ? { dts: 'import type {} from "./index.mjs";' } : undefined,
  exports: true,
  publint: true,
  attw: {
    profile: "esm-only",
  },
})
