import { defineConfig } from "vitest/config"

export default defineConfig({
  // Workspace packages resolve to their sources.
  resolve: { tsconfigPaths: true },
  test: {
    include: ["file-*.ts"],
    setupFiles: ["../setup.ts"],
  },
})
