import { describe, expect, it } from "bun:test"

import { or } from "../expression/predicates"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { includeDeleted, onlyDeleted } from "./derived/deleted-records"
import { from } from "./select"

const form = declareTable(
  "form",
  {
    id: t.integer.primaryKey(),
    name: t.text,
    parentId: t.integer.nullable(),
    deletedAt: t.timestamptz.nullable().columnName("deleted_at"),
  },
  { softDelete: "deletedAt" },
)
const field = declareTable("field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
})
const tag = declareTable("tag", {
  id: t.integer.primaryKey(),
  name: t.text,
})
/** A tag that a form had stays in the table when it is removed from the form. */
const formTag = declareTable(
  "form_tag",
  {
    formId: t.integer,
    tagId: t.integer,
    removedAt: t.timestamptz.nullable(),
  },
  { softDelete: "removedAt" },
)
const schema = defineSchema({ form, field, tag, formTag }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
    parent: one(form, { from: "parentId", to: "id" }),
    children: many(form, { from: "id", to: "parentId" }),
    tags: many(tag, {
      from: "id",
      through: { table: formTag, from: "formId", to: "tagId" },
      to: "id",
    }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
  tag: {
    forms: many(form, {
      from: "id",
      through: { table: formTag, from: "tagId", to: "formId" },
      to: "id",
    }),
  },
})

describe("the default scope of a table with soft delete", () => {
  it("leaves the deleted records out of the queries of the table", () => {
    const text =
      'SELECT "form"."id" AS "id" FROM "form" AS "form" WHERE "form"."deleted_at" IS NULL'

    expect(schema.form.select("id").toSQL().text).toBe(text)
    expect(from(form).select("id").toSQL().text).toBe(text)
    expect(schema.form.count().toSQL().text).toBe(
      'SELECT count(*) AS "count" FROM "form" AS "form" WHERE "form"."deleted_at" IS NULL',
    )
    expect(schema.form.find(1).select("id").toSQL().text).toBe(`${text} AND "form"."id" = $1`)
  })

  it("applies beside a condition of or", () => {
    expect(
      schema.form
        .where(form => or(form.id.eq(1), form.name.eq("Survey")))
        .select("id")
        .toSQL().text,
    ).toBe(
      'SELECT "form"."id" AS "id" FROM "form" AS "form" WHERE "form"."deleted_at" IS NULL AND ("form"."id" = $1 OR "form"."name" = $2)',
    )
  })

  it("applies to each occurrence of the table: of relations, nested queries, and object conditions", () => {
    const { text } = schema.form
      .where({ parent: { name: "Survey" } })
      .where(form => form.children.exists())
      .select(form => ({
        children: form.children.count(),
        total: schema.form.count(),
      }))
      .toSQL()

    expect(text.match(/"deleted_at" IS NULL/g)).toHaveLength(5)
    expect(schema.field.where({ form: {} }).select("id").toSQL().text).toBe(
      'SELECT "field"."id" AS "id" FROM "field" AS "field" WHERE EXISTS (SELECT FROM "form" AS "form" WHERE "form"."id" = "field"."formId" AND "form"."deleted_at" IS NULL)',
    )
  })

  it("leaves other tables without a condition", () => {
    expect(schema.field.select("id").toSQL().text).toBe(
      'SELECT "field"."id" AS "id" FROM "field" AS "field"',
    )
  })

  it("keeps a required relation nullable, even with includeDeleted, unless required is called", () => {
    const rows = (query: { node: { rows: string; guaranteed: boolean } }) => [
      query.node.rows,
      query.node.guaranteed,
    ]

    schema.field.where(field => {
      expect(rows(field.form)).toEqual(["nullable", false])
      expect(rows(field.form.use(includeDeleted))).toEqual(["nullable", false])
      expect(rows(field.form.required())).toEqual(["one", false])
      return {}
    })
  })

  it("of the join table of a relation stays in ON when the query changes the scope of its target", () => {
    const removed = '"form_tag"."removedAt" IS NULL'
    const tags = schema.form.select(form => ({
      tags: form.tags.pluck("name"),
    }))
    const forms = schema.tag.select(tag => ({
      forms: tag.forms.use(includeDeleted).pluck("name"),
    }))
    const deletedForms = schema.tag.select(tag => ({
      forms: tag.forms.use(onlyDeleted).pluck("name"),
    }))

    expect(tags.toSQL().text).toMatch(
      new RegExp(`JOIN "form_tag" AS "form_tag" ON [^)]* AND ${removed}`),
    )
    expect(forms.toSQL().text).toContain(removed)
    expect(forms.toSQL().text).not.toContain('"deleted_at"')
    expect(deletedForms.toSQL().text).toContain(removed)
    expect(deletedForms.toSQL().text).toContain('"form"."deleted_at" IS NOT NULL')
  })

  it("does not apply to a table interpolated into SQL text", () => {
    const alias = aliasOf(schema.form, "f")

    expect(
      schema.field
        .select(() => ({
          forms: sql(t.integer)`(SELECT count(*) FROM ${schema.form})`,
          aliased: sql(t.integer)`(SELECT max(${alias.id}) FROM ${alias})`,
        }))
        .toSQL().text,
    ).toBe(
      'SELECT (SELECT count(*) FROM "form") AS "forms", (SELECT max("f"."id") FROM "form" AS "f") AS "aliased" FROM "field" AS "field"',
    )
  })
})
