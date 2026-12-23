// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"

let consumer: Consumer

beforeAll(async () => {
  consumer = await createConsumer({
    package: join(import.meta.dirname, "../.."),
    fixtures: join(import.meta.dirname, "fixtures"),
  })
}, 60_000)

afterAll(() => consumer?.dispose())

test.each(["typescript", "typescript-6"])(
  "emits and checks declarations with %s",
  compiler => consumer.checkDeclarations({ compiler }),
  60_000,
)

test("loads in Node.js", () => consumer.run("node", ["reorder.ts"]))
