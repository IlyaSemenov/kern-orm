import { describe, expect, it } from "bun:test"

import { declareTable } from "../../table/table"
import * as t from "../../types"
import { defineHelper } from "../helper"
import { from } from "../select"

import { includeDeleted, onlyDeleted } from "./deleted-records"

const form = declareTable(
  "form",
  {
    id: t.integer.primaryKey(),
    name: t.text,
    deletedAt: t.timestamptz.nullable(),
  },
  { softDelete: "deletedAt" },
)
const field = declareTable("field", {
  id: t.integer.primaryKey(),
})

const select = 'SELECT "form"."id" AS "id" FROM "form" AS "form"'

describe("includeDeleted", () => {
  it("leaves the default scope of the table out, keeping the other filters", () => {
    const forms = from(form)

    expect(forms.use(includeDeleted).select("id").toSQL().text).toBe(select)
    expect(includeDeleted(forms.where({ name: "Survey" }).select("id")).toSQL().text).toBe(
      `${select} WHERE "form"."name" = $1`,
    )
  })

  it("leaves the query it derives from unchanged", () => {
    const query = from(form).select("id")
    query.use(includeDeleted)

    expect(query.toSQL().text).toBe(`${select} WHERE "form"."deletedAt" IS NULL`)
  })

  it("returns a query that already reads the deleted records as it is", () => {
    const query = from(form).use(includeDeleted).find(1)

    expect(query.use(includeDeleted)).toBe(query)
  })

  it("keeps the filter of onlyDeleted", () => {
    expect(from(form).use(onlyDeleted).use(includeDeleted).select("id").toSQL().text).toBe(
      `${select} WHERE "form"."deletedAt" IS NOT NULL`,
    )
  })

  it("keeps the key of find, so that upsert applies", () => {
    const values = { name: "Survey" }
    const query = from(form).use(includeDeleted).find(1).upsert(values)

    expect(from(form).find(1).use(includeDeleted).upsert(values).toSQL()).toEqual(query.toSQL())
  })
})

describe("onlyDeleted", () => {
  it("filters the deleted records, also after includeDeleted and beside other filters", () => {
    const text = `${select} WHERE "form"."deletedAt" IS NOT NULL`

    expect(from(form).use(onlyDeleted).select("id").toSQL().text).toBe(text)
    expect(from(form).use(includeDeleted).use(onlyDeleted).select("id").toSQL().text).toBe(text)
    expect(from(form).use(onlyDeleted).find(1).select("id").toSQL().text).toBe(
      `${text} AND "form"."id" = $1`,
    )
  })

  it("applies through a helper of the table", () => {
    const deletedIds = defineHelper(form, forms => forms.use(onlyDeleted).pluck("id"))

    expect(from(form).use(deletedIds).toSQL().text).toBe(
      `${select} WHERE "form"."deletedAt" IS NOT NULL`,
    )
  })

  it("rejects upsert, whose record it might not match", () => {
    const query = from(form).use(onlyDeleted).find(1)

    expect(() => query.upsert({ name: "Survey" })).toThrow("upsert applies only to")
  })
})

it("includeDeleted and onlyDeleted reject a table without soft delete and a value that is not a select query", () => {
  // @ts-expect-error A table without soft delete has no deleted records.
  expect(() => from(field).use(includeDeleted)).toThrow(
    'includeDeleted requires a table with the softDelete option, which table "field" does not have',
  )
  // @ts-expect-error A table without soft delete has no deleted records.
  expect(() => from(field).use(onlyDeleted)).toThrow(
    'onlyDeleted requires a table with the softDelete option, which table "field" does not have',
  )
  // @ts-expect-error A mutation chooses its records before it.
  expect(() => onlyDeleted(from(form).find(1).delete())).toThrow(
    "onlyDeleted requires a select query",
  )
})
