# Package tests on the sources

The tests import the packages of the repository by their names, and the test configuration resolves each name to the sources: `paths` of the root `tsconfig.json`, which Bun and the type check read and Vitest applies through `resolve.tsconfigPaths`:

```json
{
  "compilerOptions": {
    "paths": {
      "kern-orm": ["./packages/orm/src/index.ts"]
    }
  }
}
```

So the tests of `packages/*/tests/` see only what the entry points export, and the `test` and `test:node` scripts run without a build.
A test of `kern-db` that starts a TypeScript scenario directly with Node.js, which reads no `paths`, loads `packages/db/testing/node-sources.ts` there to resolve and compile the sources.
The package test, `packages/orm/tests/package/consumer.package-test.ts`, which the `test:package` script runs after the build, checks the packed packages instead: consumer projects that install them emit the declarations of their modules, type-check them with the pinned and the minimum TypeScript, and run on Node.js and Bun.
publint and attw of the build of each package check its `package.json` and the resolution of its declarations.

The alternatives:

- All tests of `packages/*/tests/` on the built packages through their real `exports` would check the consumer view without a test of its own.
  But they would need a fresh build of every package before every run, and without one a name resolves to a stale `dist`.
