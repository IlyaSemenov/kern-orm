import { expectTypeOf, test } from "bun:test"

import type { ResultOf } from "../../query/select"
import { from } from "../../query/select"
import { declareTable } from "../../table/table"
import * as t from "../../types"

type Config =
  | { kind: "text"; placeholder?: string | null }
  | { kind: "choice"; choices: string[]; settings: { limit: number } }

const field = declareTable("field", {
  config: t.jsonb.of<Config>(),
  optional: t.jsonb.of<Config>().nullable(),
  plain: t.json.of<Config>(),
  colors: t.jsonb.of<Record<string, string>>(),
  flags: t.jsonb.of<Record<number, boolean>>(),
  mixed: t.jsonb.of<{ a: 1 } | string[] | "b">(),
  tags: t.jsonb.of<string[]>(),
  unknown: t.jsonb,
  any: t.jsonb.of<any>(),
})

const fields = from(field)

test("takes the keys of the objects of the shape", () => {
  const key: string = "red"
  const keys: readonly ("choices" | "settings")[] = ["choices"]

  fields.where(field => field.config.hasKey("placeholder"))
  fields.where(field => field.config.get("settings").hasKey("limit"))
  fields.where(field => field.config.hasAnyKey(["choices", "placeholder"]))
  fields.where(field => field.config.hasAllKeys(keys))
  fields.where(field => field.colors.hasKey(key))
  fields.where(field => field.flags.hasKey("1"))
  fields.where(field => field.mixed.hasKey("a"))
  fields.where(field => field.unknown.hasAnyKey([key]))
  fields.where(field => field.any.hasKey(key))

  // @ts-expect-error No member of the union has the key.
  fields.where(field => field.config.hasKey("choice"))
  // @ts-expect-error No member of the union has the second key.
  fields.where(field => field.config.hasAllKeys(["choices", "limit"]))
  // @ts-expect-error A string may be another key.
  fields.where(field => field.config.hasKey(key))
  // @ts-expect-error `hasAnyKey` takes several keys.
  fields.where(field => field.config.hasAnyKey("choices"))
  // @ts-expect-error A key is a string, unlike an index.
  fields.where(field => field.unknown.hasKey(0))
  // @ts-expect-error An array has no keys.
  fields.where(field => field.tags.hasKey("a"))
  // @ts-expect-error An element of an array is not a key.
  fields.where(field => field.mixed.hasKey("b"))
  // @ts-expect-error `json` has no `?`.
  fields.where(field => field.plain.hasKey("kind"))
})

test("is NULL when the value can be", () => {
  const query = fields.select(field => ({
    value: field.config.hasKey("choices"),
    optional: field.optional.hasAnyKey(["choices"]),
    property: field.config.get("settings").hasAllKeys(["limit"]),
  }))

  expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{
    value: boolean
    optional: boolean | null
    property: boolean | null
  }>()
})
