// Checks the packed package as a consumer project installs it; the `test:package` script builds it first.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { join } from "node:path"

import { type Consumer, createConsumer } from "npm-consumer"
import { rolldown } from "rolldown"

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

test("compiles a cursor page on its own and in a nested selection", async () => {
  const { stdout } = await consumer.run("node", ["pagination.ts"])

  expect(JSON.parse(stdout)).toEqual({ parameters: ["1", "2"], nestedParameters: ["1", "2"] })
})

test("lets bundlers drop cursor pagination from a consumer of numbered pages", async () => {
  await using bundle = await rolldown({
    input: join(consumer.dir, "numbered.ts"),
    cwd: consumer.dir,
    platform: "node",
  })
  const { output } = await bundle.generate({ format: "esm" })

  expect(output[0].code).toContain("paginateByPage")
  expect(output[0].code).not.toContain("withSortKeyValues")
  expect(output[0].code).not.toContain("Invalid pagination cursor")
})
