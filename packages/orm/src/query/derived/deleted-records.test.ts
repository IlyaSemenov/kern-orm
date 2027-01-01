import { describe, expect, it } from "bun:test"

import { many, one } from "../../schema/relation"
import { defineSchema } from "../../schema/schema"
import { declareTable } from "../../table/table"
import { notNull } from "../../table/unique-key"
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

describe("a key that is unique only among the records that are not deleted", () => {
  const form = declareTable(
    "form",
    {
      id: t.integer.primaryKey(),
      slug: t.text,
      code: t.text,
      kind: t.text,
      deletedAt: t.timestamptz.nullable(),
    },
    {
      softDelete: "deletedAt",
      unique: [
        { columns: ["slug"], where: { deletedAt: null } },
        { columns: ["code", "kind"], where: { deletedAt: null } },
        { columns: ["slug", "deletedAt"], where: { deletedAt: notNull } },
      ],
    },
  )
  const submission = declareTable("submission", {
    id: t.integer.primaryKey(),
    formId: t.integer,
    slug: t.text,
  })
  const schema = defineSchema({ form, submission }).$relations({
    submission: {
      form: one(form, { from: "slug", to: "slug" }),
      template: one(form, { from: "slug", to: "code", where: { kind: "template" } }),
      formById: one(form, { from: ["formId", "slug"], to: ["id", "slug"] }),
      forms: many(form, { from: "slug", to: "slug" }),
    },
  })
  const forms = from(form)
  const error = "is unique only among the records that are not deleted"

  it("finds only records that are not deleted", () => {
    expect(forms.findBy({ slug: "a" }).select("id").toSQL().text).toBe(
      'SELECT "form"."id" AS "id" FROM "form" AS "form" WHERE "form"."deletedAt" IS NULL AND "form"."slug" = $1',
    )
  })

  it("rejects includeDeleted and onlyDeleted in a query of findBy, also in one derived from it", () => {
    const query = forms.findBy({ slug: "a" })

    expect(() => query.use(includeDeleted)).toThrow(
      'includeDeleted does not apply to a query of one record by key ("slug") of table "form", which is unique only among the records that are not deleted; use where instead of findBy',
    )
    expect(() => query.use(onlyDeleted)).toThrow("onlyDeleted does not apply")
    expect(() => query.optional().select("id").use(includeDeleted)).toThrow(error)
    const filtered = forms.where({ kind: "template" }).findBy({ slug: "a" })
    expect(() => filtered.optional().use(includeDeleted)).toThrow(error)
    expect(() => forms.use(includeDeleted).findBy({ id: 1 }).use(onlyDeleted)).not.toThrow()
  })

  it("rejects findBy after includeDeleted and onlyDeleted, and onConflict after includeDeleted", () => {
    expect(() => forms.use(includeDeleted).findBy({ slug: "a" })).toThrow(
      'findBy cannot use key ("slug") of table "form" after includeDeleted or onlyDeleted, since the key is unique only among the records that are not deleted; use where instead',
    )
    expect(() => forms.use(onlyDeleted).findBy({ slug: "a" })).toThrow("findBy cannot use key")
    const insert = forms
      .use(includeDeleted)
      .insert({ id: 1, slug: "a", code: "a", kind: "template" })
    expect(() => insert.onConflict("slug")).toThrow(
      'onConflict cannot use key ("slug") of table "form"',
    )
    expect(() => insert.onConflict("id")).not.toThrow()
  })

  it("rejects includeDeleted and onlyDeleted in a query of a relation one that depends on the key", () => {
    for (const apply of [includeDeleted, onlyDeleted]) {
      expect(() =>
        schema.submission.select(submission => ({
          form: submission.form.use(apply as typeof includeDeleted).select("id"),
        })),
      ).toThrow(`${error}; query the table by where, or declare a relation many`)
      // `where` of the relation completes the key.
      expect(() =>
        schema.submission.select(submission => ({
          template: submission.template.use(apply as typeof includeDeleted).select("id"),
        })),
      ).toThrow(`${error}; query the table by where, or declare a relation many`)
      expect(() =>
        schema.submission.select(submission => ({
          // The primary key finds the record among all.
          formById: submission.formById.use(apply as typeof includeDeleted).select("id"),
          forms: submission.forms.use(apply as typeof includeDeleted).select("id"),
        })),
      ).not.toThrow()
    }
  })

  it("allows onlyDeleted with a key that includes the time of deletion", () => {
    expect(
      forms
        .use(onlyDeleted)
        .findBy({ slug: "a", deletedAt: "2026-01-01T00:00:00Z" })
        .select("id")
        .toSQL().text,
    ).toEndWith(
      'WHERE "form"."deletedAt" IS NOT NULL AND "form"."slug" = $1 AND "form"."deletedAt" = $2',
    )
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
