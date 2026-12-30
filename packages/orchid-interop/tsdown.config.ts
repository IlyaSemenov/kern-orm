import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/index.ts", "src/codecs/node-postgres.ts", "src/codecs/postgres-js.ts"],
  format: "esm",
  dts: true,
  exports: true,
  publint: true,
  attw: {
    profile: "esm-only",
  },
})
