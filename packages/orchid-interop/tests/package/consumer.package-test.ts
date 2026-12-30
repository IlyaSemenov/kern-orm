// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"

let consumer: Consumer

/** Packages whose own declarations have errors. */
const ignoreDependencyErrors = ["orchid-orm", "pqb", "rake-db"]

beforeAll(async () => {
  // Without `pg`, which only the consumers of `nodePostgresCodecs` install.
  consumer = await createConsumer({
    package: join(import.meta.dirname, "../.."),
    fixtures: join(import.meta.dirname, "fixtures"),
    dependencies: ["@types/node"],
  })
}, 60_000)

afterAll(() => consumer?.dispose())

// Orchid ORM declares types that the declaration of its own `BaseTable` cannot name, so the test emits none.
test.each(["typescript", "typescript-6"])(
  "checks the types with %s",
  compiler =>
    consumer.checkTypes({
      compiler,
      // With `exactOptionalPropertyTypes`, the column types of Orchid ORM do not fit its own table type.
      compilerOptions: { types: ["node"], exactOptionalPropertyTypes: false },
      ignoreDependencyErrors,
    }),
  60_000,
)

test.each(["typescript", "typescript-6"])(
  "emits and checks declarations of the codecs of postgres.js with %s",
  compiler =>
    consumer.checkDeclarations({
      compiler,
      include: ["postgres-js-codecs-helper.ts"],
      compilerOptions: { types: ["node"] },
      ignoreDependencyErrors,
    }),
  60_000,
)

test.skipIf(!process.env.DATABASE_URL)("shares real transactions with Orchid ORM", async () => {
  const { stdout } = await consumer.run("node", ["runtime.ts"])

  expect(JSON.parse(stdout)).toEqual({
    rolledBack: true,
    committed: true,
    joined: true,
  })
})

describe("codecs/node-postgres", () => {
  let consumer: Consumer

  beforeAll(async () => {
    consumer = await createConsumer({
      package: join(import.meta.dirname, "../.."),
      fixtures: join(import.meta.dirname, "fixtures/node-postgres-codecs"),
      dependencies: ["@types/node", "pg"],
    })
  }, 60_000)

  afterAll(() => consumer?.dispose())

  test.each(["typescript", "typescript-6"])(
    "checks the types of the codecs passed to createOrchidInterop with %s",
    compiler =>
      consumer.checkTypes({
        compiler,
        compilerOptions: { types: ["node"], exactOptionalPropertyTypes: false },
        ignoreDependencyErrors,
      }),
    60_000,
  )

  test.each(["typescript", "typescript-6"])(
    "emits and checks declarations with %s",
    compiler =>
      consumer.checkDeclarations({
        compiler,
        include: ["helper.ts"],
        compilerOptions: { types: ["node"] },
        ignoreDependencyErrors,
      }),
    60_000,
  )

  test.skipIf(!process.env.DATABASE_URL)(
    "reads JSON text passed to a jsonb parameter as an object",
    async () => {
      const { stdout } = await consumer.run("node", ["runtime.ts"])

      expect(JSON.parse(stdout)).toEqual({ value: { x: 1 } })
    },
  )
})
