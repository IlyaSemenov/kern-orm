// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"

const checkOptions = { ignoreDependencyErrors: ["knex", "objection"] }

let consumer: Consumer

beforeAll(async () => {
  consumer = await createConsumer({
    package: join(import.meta.dirname, "../.."),
    fixtures: join(import.meta.dirname, "fixtures"),
    dependencies: ["objection", "postgres", "@types/pg"],
  })
}, 60_000)

afterAll(() => consumer?.dispose())

test("emits and checks declarations", () => consumer.checkDeclarations(checkOptions), 60_000)

test(
  "checks the types with the oldest supported TypeScript",
  () => consumer.checkTypes({ ...checkOptions, compiler: "typescript-6" }),
  60_000,
)

test.skipIf(!process.env.DATABASE_URL)(
  "shares real transactions with Knex and Objection",
  async () => {
    const { stdout } = await consumer.run("node", ["runtime.ts"])

    expect(JSON.parse(stdout)).toEqual({
      rolledBack: true,
      committed: [1, 2],
      unique: true,
    })
  },
)
