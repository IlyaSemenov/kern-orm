// Commands of the runtimes that run a TypeScript module on the sources of kern-db in a subprocess.

/** Command of Node.js. */
export const nodeCommand = ["node", "--import", new URL("node-sources.ts", import.meta.url).href]

/** Command of the runtime that runs the tests: Bun for the `test` script, or Node.js for `test:node`. */
export const runtimeCommand = process.versions.bun ? ["bun"] : nodeCommand
