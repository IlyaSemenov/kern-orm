// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import {
  type Consumer,
  type ConsumerOptions,
  createConsumer,
  pack,
  type PackedPackage,
} from "npm-consumer"
import { rolldown } from "rolldown"

/** Options of the checks of modules that use the types of Bun, whose own declarations have errors. */
const bunOptions = {
  compilerOptions: { types: ["bun"] },
  ignoreDependencyErrors: ["@types/bun", "bun-types", "@types/node"],
}

const fixtures = join(import.meta.dirname, "fixtures")

let packed: PackedPackage
let consumer: Consumer

beforeAll(async () => {
  packed = await pack(join(import.meta.dirname, "../.."))
  consumer = await createConsumer({
    package: packed,
    fixtures,
    dependencies: ["postgres", "pg", "@types/pg", "@types/bun"],
  })
}, 60_000)

afterAll(async () => {
  await consumer?.dispose()
  await packed?.dispose()
})

describe("types", () => {
  test.each(["typescript", "typescript-6"])(
    "emits and checks declarations with %s",
    compiler => consumer.checkDeclarations({ compiler, ignoreDependencyErrors: ["postgres"] }),
    60_000,
  )

  test.each(["typescript", "typescript-6"])(
    "keeps the inferred types in the declarations emitted with %s",
    compiler =>
      consumer.checkDeclarations({
        ...bunOptions,
        compiler,
        include: ["helper.ts", "root-helper.ts", "types-helper.ts"],
        declarationConsumer: "type-tests",
      }),
    60_000,
  )

  test("names the inferred types of a module through the entry points that it imports", async () => {
    // A module of another entry point in the program would name the types that an entry point fails to export or to load from the internal one.
    const files = [
      "root-helper.ts",
      "types-helper.ts",
      "db-helper.ts",
      "db-builder-helper.ts",
      "db-types-helper.ts",
      "node-postgres-helper.ts",
      "postgres-js-helper.ts",
      "testing-helper.ts",
    ]
    await Promise.all(
      files.map(file =>
        consumer.checkDeclarations({ include: [file], ignoreDependencyErrors: ["postgres"] }),
      ),
    )
  }, 60_000)

  // Parts of the state in a declaration of a consumer would have to stay the same in every later 1.x.
  test.each(["typescript", "typescript-6"])(
    "names RelationNameOf and RelatedQueryOf rather than the parts of the state in the declarations emitted with %s",
    async compiler => {
      const project = `relation-names-${compiler}.tsconfig.json`
      const outDir = `relation-names-${compiler}`
      const compilerOptions = {
        module: "nodenext",
        target: "esnext",
        strict: true,
        types: [],
        declaration: true,
        emitDeclarationOnly: true,
        rootDir: ".",
        outDir,
      }
      await writeFile(
        join(consumer.dir, project),
        JSON.stringify({ compilerOptions, files: ["root-helper.ts"] }),
      )
      await consumer.tsc({ compiler, project })

      const declaration = await readFile(join(consumer.dir, outDir, "root-helper.d.ts"), "utf8")
      expect(declaration).toContain("includes: RelationNameOf<Q>[]): RelationNameOf<Q>[];")
      expect(declaration).toContain(
        "change: (related: RelatedQueryOf<Q, Name>) => AnySelectQuery): (related: RelatedQueryOf<Q, Name>) => AnySelectQuery;",
      )
      expect(declaration).not.toContain('["schema"]')
    },
    60_000,
  )

  test("cannot import kern-db, so that the declarations name its types only through kern-orm", async () => {
    const importDb = consumer.run("node", ["--input-type=module", "--eval", 'import "kern-db"'])

    await expect(importDb).rejects.toThrow("Cannot find package 'kern-db'")
  })

  test.each(["typescript", "typescript-6"])(
    "names the types of kern-db through kern-orm in the declarations emitted with %s where kern-db resolves",
    async compiler => {
      const files = [
        "helper",
        "root-helper",
        "types-helper",
        "db-helper",
        "db-builder-helper",
        "db-types-helper",
        "node-postgres-helper",
        "postgres-js-helper",
        "testing-helper",
      ]
      await using consumer = await createConsumer({
        package: packed,
        fixtures,
        dependencies: ["kern-db", "postgres", "pg", "@types/pg", "@types/node"],
      })
      await Promise.all(
        files.map(async file => {
          const project = `${file}.tsconfig.json`
          const compilerOptions = {
            module: "nodenext",
            target: "esnext",
            strict: true,
            // The declarations of postgres.js need the types of Node.js without importing them.
            types: file === "postgres-js-helper" ? ["node"] : [],
            declaration: true,
            emitDeclarationOnly: true,
            rootDir: ".",
            outDir: file,
          }
          await writeFile(
            join(consumer.dir, project),
            JSON.stringify({ compilerOptions, files: [`${file}.ts`] }),
          )
          await consumer.tsc({ compiler, project })
          const declaration = await readFile(join(consumer.dir, file, `${file}.d.ts`), "utf8")
          expect(declaration).not.toMatch(/["']kern-db/)
        }),
      )
    },
    60_000,
  )

  test.each(["typescript", "typescript-6"])(
    "keeps the declarations emitted with %s before built-in types get operators of their own, which their columns then have",
    async compiler => {
      await using consumer = await createConsumer({
        package: packed,
        fixtures: join(fixtures, "added-operators"),
      })
      const compilerOptions = { module: "nodenext", target: "esnext", strict: true, types: [] }
      const configure = (file: string, options: object) =>
        writeFile(
          join(consumer.dir, "tsconfig.json"),
          JSON.stringify({ compilerOptions: { ...compilerOptions, ...options }, files: [file] }),
        )
      await configure("declarations.ts", {
        declaration: true,
        emitDeclarationOnly: true,
        outDir: "emitted",
      })
      await consumer.tsc({ compiler })

      // The copy of the package that the consumer has, extracted from the tarball.
      const dist = dirname(Bun.resolveSync("kern-orm", consumer.dir))
      let added = 0
      for (const file of await readdir(dist)) {
        if (!file.endsWith(".d.mts")) {
          continue
        }
        const declaration = await readFile(join(dist, file), "utf8")
        const changed = declaration.replaceAll(
          /(?<=^export type (\w+)TypeOperators = )[^;]+/gm,
          (operators, name) => {
            added++
            return `MergeOperators<${operators}, { addedTo${name}: (self: any) => Expression<boolean> }>`
          },
        )
        await writeFile(join(dist, file), changed)
      }
      expect(added).toBeGreaterThan(0)

      await configure("consumer.ts", { noEmit: true, allowImportingTsExtensions: true })
      await consumer.tsc({ compiler })
    },
    60_000,
  )

  test(
    "checks the built-in types of kern-db with the lib of ES2022, which lacks AbortSignal",
    () =>
      consumer.checkTypes({
        include: ["db-types-helper.ts"],
        compilerOptions: { target: "es2022", lib: ["es2022"] },
      }),
    60_000,
  )

  test(
    "emits the declaration of the Bun SQL driver with the types of Bun",
    () => consumer.checkDeclarations({ ...bunOptions, include: ["bun/*.ts"] }),
    60_000,
  )

  test(
    "rejects an upsert by the query of another key, a choice of rows of cte with different columns, and a helper with a different effect with strictNullChecks alone",
    () =>
      consumer.checkTypes({
        include: ["found-key/*.ts", "cte-columns.ts", "helper-effects.ts"],
        compilerOptions: {
          strict: false,
          strictNullChecks: true,
          exactOptionalPropertyTypes: false,
        },
      }),
    60_000,
  )

  test("names strictNullChecks in the error of primaryKey() without it", async () => {
    const missing = `Property '"kern-orm requires strictNullChecks"' is missing`

    // One error for the call on a type, and one for the call on a column.
    await expect(
      consumer.checkTypes({
        include: ["without-strict-null-checks/*.ts"],
        compilerOptions: { strictNullChecks: false, exactOptionalPropertyTypes: false },
      }),
    ).rejects.toThrow(new RegExp(`${missing}[^]*${missing}`))
  }, 60_000)
})

describe("runtimes", () => {
  test.each(["node", "bun"])("uses the entry points without a database on %s", async runtime => {
    const { stdout } = await consumer.run(runtime, ["consumer.ts"])

    expect(JSON.parse(stdout)).toEqual({
      text: 'SELECT "form"."id" AS "id" FROM "app"."form" AS "form" WHERE "form"."name" = $1 ORDER BY 1 DESC',
      parameters: ["Survey"],
      record: { id: "form-id" },
      pageText:
        'SELECT (SELECT coalesce(json_agg(json_build_array("form"."name"::text)), \'[]\'::json) AS "rows" FROM "app"."form" AS "form") AS "names"',
      conditionText:
        'SELECT "form"."id" AS "id" FROM "app"."form" AS "form" WHERE "form"."name" = $1',
      statementText: 'DELETE FROM "app"."form" WHERE id = ($1::uuid)',
      compiledQueryText: 'DELETE FROM "app"."form" WHERE id = ($1::uuid)',
      sqlTexts: ['"app"."form"', `COMMENT ON TABLE "form" IS 'it''s ready'`],
      listenError: "TypeError",
    })
  })

  test("uses the driver of kern-orm/db/node-postgres, whose errors are those of kern-orm", async () => {
    const { stdout } = await consumer.run("node", ["node-postgres.ts"])

    expect(JSON.parse(stdout)).toEqual({
      acquireAfterClose: "Cannot acquire a connection: the driver is closed",
      isConnectionError: true,
      queryErrorCode: null,
    })
  })

  test.skipIf(!process.env.DATABASE_URL)(
    "runs a statement with the driver of kern-orm/db/bun-sql on Bun",
    async () => {
      const { stdout } = await consumer.run("bun", ["bun/driver.ts"])

      expect(JSON.parse(stdout)).toEqual([["42"]])
    },
  )

  test("shares the types and the queries of kern-db with an application that also requires it", async () => {
    await using consumer = await createConsumer({
      package: packed,
      fixtures: join(fixtures, "kern-db"),
      dependencies: ["kern-db"],
    })
    await consumer.checkTypes()
    const { stdout } = await consumer.run("node", ["types.ts"])

    const formId = "6f1c1f5e-4e8f-4c2a-9a55-9f5a3c4b2d10"
    expect(JSON.parse(stdout)).toEqual({
      sameBuiltInTypes: true,
      ormTypeIsDbType: true,
      ormDbTypeIsDbType: true,
      dbTypeIsOrmDbType: true,
      record: { id: formId, count: 2 },
      value: formId,
      ormRecord: { id: formId, count: 2 },
      parameter: { text: "SELECT ($1::integer)", parameters: ["7"] },
      ormQuery: {
        text: 'SELECT "form"."path" AS "path" FROM "form" AS "form" WHERE "form"."id" = $1',
        parameters: [formId],
      },
    })
  }, 60_000)
})

/**
 * Registers tests for an application that uses the current kern-orm with a separately built package of tables and helpers.
 *
 * `packageCompiler` selects the TypeScript compiler for the package.
 * `getBuilderOptions` supplies the kern-orm dependency after the package under test has been packed.
 */
function testPublishedPackage(
  packageCompiler: string,
  getBuilderOptions: () => Pick<ConsumerOptions, "package" | "dependencies">,
): void {
  let consumer: Consumer

  beforeAll(async () => {
    consumer = await createConsumer({
      package: packed,
      fixtures: join(fixtures, "published-package"),
      dependencies: ["postgres", "@types/bun"],
    })
    const directory = join(consumer.dir, "node_modules/acme-forms")
    await mkdir(directory)
    await writeFile(
      join(directory, "package.json"),
      JSON.stringify({ name: "acme-forms", type: "module", exports: "./index.js" }),
    )
    await using builder = await createConsumer({
      fixtures: join(fixtures, "published-package/forms-with-kern-orm-1.0"),
      ...getBuilderOptions(),
    })
    await writeFile(
      join(builder.dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          module: "nodenext",
          target: "esnext",
          strict: true,
          types: [],
          declaration: true,
          rootDir: ".",
          outDir: directory,
        },
        files: ["index.ts"],
      }),
    )
    await builder.tsc({ compiler: packageCompiler })
  }, 60_000)

  afterAll(() => consumer?.dispose())

  test.each(["typescript", "typescript-6"])(
    "preserves inferred types when an application extends the schema and emits declarations with %s",
    compiler =>
      consumer.checkDeclarations({
        ...bunOptions,
        ignoreDependencyErrors: [...bunOptions.ignoreDependencyErrors, "postgres"],
        compiler,
        include: ["app.ts", "run.ts"],
        declarationConsumer: "type-tests",
      }),
    60_000,
  )

  test.skipIf(!process.env.DATABASE_URL)(
    "runs its helpers on two schemas of the application",
    async () => {
      const { stdout } = await consumer.run("node", ["run.ts"])

      const surveyCard = {
        id: 1,
        fields: [
          { id: 2, title: "Name" },
          { id: 1, title: "Email" },
        ],
        title: "Survey",
        fieldCount: 2,
      }
      const templateCard = { id: 1, fields: [], title: "Template", fieldCount: 0 }
      expect(JSON.parse(stdout)).toEqual({
        plainForms: [{ id: 1 }],
        tenantCards: [{ ...surveyCard, usedBy: [{ email: "ann@example.com" }] }],
        saasCards: [{ ...templateCard, usedBy: [{ subdomain: "acme" }] }],
        usersWithCards: [
          { email: "ann@example.com", forms: [surveyCard] },
          { email: "bob@example.com", forms: [] },
        ],
        tenantsWithCards: [
          { subdomain: "acme", forms: [templateCard] },
          { subdomain: "unused", forms: [] },
        ],
        formsWithEmail: [{ id: 1, total: 2 }],
        shared: {
          tenant: [surveyCard],
          saas: [templateCard],
          tenantForm: surveyCard,
          saasForm: templateCard,
        },
        renamed: [{ ...surveyCard, title: "Renamed" }],
      })
    },
  )
}

describe.each(["typescript", "typescript-6"])(
  "a package that exports tables and helpers, built with %s",
  compiler => testPublishedPackage(compiler, () => ({ package: packed })),
)

// An application can upgrade kern-orm without rebuilding the packages that share its tables, so their emitted declarations must work with every later 1.x.
describe("a package built with kern-orm 1.0.0 keeps working with this version", () =>
  testPublishedPackage("typescript", () => ({
    package: false,
    dependencies: { "kern-orm": "kern-orm-1.0" },
  })))

test("lets bundlers drop unused types, query functions, and execution code when only compiling queries", async () => {
  /** Bundles a fixture and returns the code of the bundle. */
  async function bundleFixture(entry: string) {
    await using bundle = await rolldown({
      input: join(consumer.dir, entry),
      cwd: consumer.dir,
      platform: "node",
      external: ["postgres"],
    })
    const { output } = await bundle.generate({ format: "esm" })
    expect(output).toHaveLength(1)
    return output[0].code
  }

  /** Returns the markers of the execution code and of types and query functions that `code` contains. */
  function findMarkers(code: string) {
    const markers = [
      "AsyncLocalStorage",
      "kern-db.QueryError",
      "kern-db.ConnectionError",
      "kern-db.TransactionConnectionError",
      "cidr",
      "jsonb",
      "reverseOrderBy",
      // The error of `includeDeleted` and `onlyDeleted`, whose names the error of `findBy` also has.
      "requires a table with the softDelete option",
      "withSortKeyText",
      "toSortKeyValues",
      "requireOrderedRows",
    ]
    return markers.filter(marker => code.includes(marker))
  }

  const code = await bundleFixture("compile-only.ts")
  expect(findMarkers(code)).toEqual([])
  await writeFile(join(consumer.dir, "compile-only.bundle.mjs"), code)
  const { stdout } = await consumer.run("node", ["compile-only.bundle.mjs"])
  expect(JSON.parse(stdout)).toEqual({
    text: 'SELECT "form"."name" AS "name" FROM "form" AS "form" WHERE "form"."name" = $1 ORDER BY 1',
    parameters: ["Survey"],
  })

  expect(findMarkers(await bundleFixture("consumer.ts"))).toEqual(
    expect.arrayContaining(["AsyncLocalStorage", "reverseOrderBy"]),
  )
})
