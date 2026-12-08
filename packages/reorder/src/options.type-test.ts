import { describe, expectTypeOf, test } from "bun:test"

import { declareTable } from "kern-orm"
import * as t from "kern-orm/types"

import type { SortColumnKey } from "./options"

const task = declareTable("task", {
  id: t.uuid.primaryKey(),
  position: t.integer,
  rank: t.bigint,
  priority: t.smallint,
  weight: t.real,
  score: t.numeric,
  pinned: t.integer.nullable(),
  title: t.text,
})

const item = declareTable("item", {
  id: t.integer.primaryKey(),
  position: t.integer,
})

describe("SortColumnKey", () => {
  test("includes only keys of non-nullable integer columns outside the primary key", () => {
    expectTypeOf<SortColumnKey<typeof task>>().toEqualTypeOf<"position" | "rank" | "priority">()
    expectTypeOf<SortColumnKey<typeof item>>().toEqualTypeOf<"position">()
  })
})
