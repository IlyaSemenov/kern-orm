// Makes a Node.js process that loads this module with `--import` run the modules of the repository from their TypeScript sources, as Bun and Vitest do: it resolves the entry points of kern-db to `src/` and relative imports without extensions, and compiles the syntax that Node.js cannot strip, such as parameter properties.

import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"

import { transformSync } from "rolldown/utils"

registerHooks({
  resolve(specifier, context, nextResolve) {
    const entryPoint = /^kern-db(?:\/(.+))?$/.exec(specifier)
    if (entryPoint) {
      const url = new URL(`../src/${entryPoint[1] ?? "index"}.ts`, import.meta.url)
      return nextResolve(url.href, context)
    }
    if (/^\.\.?\/.*(?<!\.ts)$/.test(specifier) && context.parentURL?.endsWith(".ts")) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".ts")) {
      return nextLoad(url, context)
    }
    const path = fileURLToPath(url)
    const { code, errors } = transformSync(path, readFileSync(path, "utf8"), { tsconfig: false })
    if (errors.length > 0) {
      throw new Error(`Cannot compile ${path}`, { cause: errors[0] })
    }
    return { format: "module", source: code, shortCircuit: true }
  },
})
