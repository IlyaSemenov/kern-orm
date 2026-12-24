import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import type { AnyRowSource } from "../table/table"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import type { SelectQuery } from "./select"
import type { ListQueryState, RecordListQueryState } from "./state"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
})
const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
})
const schema = defineSchema({ form, field }).$relations({
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

test("queries expose neither their state nor the marker of transform as runtime properties", () => {
  const record = db.$select({
    name: db.form.get("name"),
  })
  const mutation = db.form.delete()
  const count = db.form.transform(rows => rows.length)

  // @ts-expect-error Select query state exists only in types.
  void db.form.types
  // @ts-expect-error Record query state exists only in types.
  void record.types
  // @ts-expect-error Mutation state exists only in types.
  void mutation.types
  // @ts-expect-error Transformed query state exists only in types.
  void count.types
  // @ts-expect-error The marker of transform exists only in types.
  void count.transformed
})

describe("ListQueryState", () => {
  function getRowType<S extends ListQueryState, Binding extends QueryBinding>(
    _query: SelectQuery<S, Binding>,
  ): S["result"] {
    return undefined
  }

  test("takes lists of records, values, and results of map, with either binding", () => {
    expectTypeOf(getRowType(db.form.select("name"))).toEqualTypeOf<{ name: string }>()
    expectTypeOf(getRowType(schema.form.pluck("name"))).toEqualTypeOf<string>()
    expectTypeOf(getRowType(db.form.pluck("name").map(name => name.length))).toEqualTypeOf<number>()
  })

  test("takes only the queries of its table", () => {
    function takeForms(_query: SelectQuery<ListQueryState<typeof form>, QueryBinding>) {}

    takeForms(db.form.pluck("name"))
    // @ts-expect-error A query of another table.
    takeForms(db.field.pluck("id"))
  })

  test("rejects a query of one row, an aggregate, and the result of transform", () => {
    // @ts-expect-error A query of one record.
    getRowType(db.form.select("name").take())
    // @ts-expect-error An aggregate.
    getRowType(db.form.count())
    // @ts-expect-error The whole result is converted.
    getRowType(db.form.select("name").transform(rows => rows))
  })

  test("rejects the row of a required relation", () => {
    schema.field.select(field => {
      // @ts-expect-error A query of the one form of a field.
      getRowType(field.form.select("name"))
      return { form: field.form.select("name") }
    })
  })
})

describe("RecordListQueryState", () => {
  function getTable<T extends AnyRowSource>(
    query: SelectQuery<RecordListQueryState<T>, QueryBinding>,
  ): T {
    return query.table
  }

  test("takes a list of records and tells its table", () => {
    expectTypeOf(getTable(db.form.where({ name: "Survey" }))).toEqualTypeOf<typeof form>()
    expectTypeOf(getTable(schema.field.select("id"))).toEqualTypeOf<typeof field>()
  })

  test("rejects values, results of map, and one record", () => {
    // @ts-expect-error Values.
    getTable(db.form.pluck("name"))
    // @ts-expect-error Results of map.
    getTable(db.form.select("name").map(row => row))
    // @ts-expect-error One record.
    getTable(db.form.find("form-id"))
  })
})
