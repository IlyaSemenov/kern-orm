import { expectTypeOf, test } from "bun:test"

import { sql } from "../expression/sql"
import * as t from "../types"

import type { Column } from "./column"

test("types the key that a column forms alone, keeping it after columnName", () => {
  expectTypeOf(t.uuid.primaryKey()).toEqualTypeOf<Column<typeof t.uuid, "primaryKey", false>>()
  expectTypeOf(t.text.unique()).toEqualTypeOf<Column<typeof t.text, "unique", false>>()
  expectTypeOf(t.uuid.columnName("user_id")).toEqualTypeOf<
    Column<typeof t.uuid, undefined, false>
  >()
  expectTypeOf(t.text.columnName("email").unique()).toEqualTypeOf<
    Column<typeof t.text, "unique", false>
  >()
  expectTypeOf(t.uuid.primaryKey().columnName("user_id")).toEqualTypeOf<
    Column<typeof t.uuid, "primaryKey", false>
  >()
})

test("types a column with a default, keeping it after the other attributes", () => {
  expectTypeOf(t.uuid.hasDefault()).toEqualTypeOf<Column<typeof t.uuid, undefined, true>>()
  expectTypeOf(t.uuid.hasDefault().columnName("user_id").primaryKey()).toEqualTypeOf<
    Column<typeof t.uuid, "primaryKey", true>
  >()
  expectTypeOf(t.text.unique().hasDefault()).toEqualTypeOf<Column<typeof t.text, "unique", true>>()
})

test("types a column with a default of kern-orm, keeping its key", () => {
  expectTypeOf(t.text.default("draft")).toEqualTypeOf<Column<typeof t.text, undefined, true>>()
  expectTypeOf(t.doublePrecision.unique().default(() => Math.random())).toEqualTypeOf<
    Column<typeof t.doublePrecision, "unique", true>
  >()
  expectTypeOf(t.timestamptz.default(() => sql`now()`)).toEqualTypeOf<
    Column<typeof t.timestamptz, undefined, true>
  >()
})

test("types a column with a default of updates, keeping its key and whether inserts may omit it", () => {
  expectTypeOf(t.timestamptz.defaultOnUpdate(sql`now()`)).toEqualTypeOf<
    Column<typeof t.timestamptz, undefined, false>
  >()
  expectTypeOf(t.timestamptz.hasDefault().defaultOnUpdate(() => sql`now()`)).toEqualTypeOf<
    Column<typeof t.timestamptz, undefined, true>
  >()
  expectTypeOf(t.integer.unique().defaultOnUpdate(0)).toEqualTypeOf<
    Column<typeof t.integer, "unique", false>
  >()
})

test("rejects a default that the type of the column does not take", () => {
  // @ts-expect-error A default is a value of the type of the column.
  t.integer.default("1")
  // @ts-expect-error A function returns a value of the type of the column.
  t.integer.columnName("count").default(() => "1")
  // @ts-expect-error An expression of a column that is not nullable is not NULL.
  t.text.default(sql(t.text.nullable())`NULL`)
  // @ts-expect-error A default of updates is a value of the type of the column.
  t.integer.defaultOnUpdate("1")
  // @ts-expect-error A function returns a value of the type of the column.
  t.integer.hasDefault().defaultOnUpdate(() => "1")
})

test("rejects marking a column that forms a key or whose type does not tell its key", () => {
  const id: Column<typeof t.uuid> = t.uuid.primaryKey().hasDefault()

  // @ts-expect-error A column forms one key.
  t.uuid.primaryKey().unique()
  // @ts-expect-error A column forms one key.
  t.text.unique().columnName("email").primaryKey()
  // @ts-expect-error The type of the column does not tell its key.
  id.unique()
})

test("rejects a primary key of a type that accepts null", () => {
  t.jsonb.columnName("payload").primaryKey()

  // @ts-expect-error A primary key column is not nullable.
  t.jsonb.nullable().columnName("payload").primaryKey()

  const code = t.text.transform({
    decode: value => value,
    encode: (value: string | null) => value ?? "",
  })
  // An `encode` that takes null does not make the type nullable.
  code.columnName("code").primaryKey()
  // @ts-expect-error A primary key column is not nullable, whatever `encode` takes.
  code.nullable().columnName("code").primaryKey()
})
