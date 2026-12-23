import { defineConfig } from "vitest/config"

export default defineConfig({
  // Workspace packages resolve to their sources.
  resolve: { tsconfigPaths: true },
  test: {
    include: ["timeout.ts"],
    setupFiles: ["./setup.ts"],
  },
})
