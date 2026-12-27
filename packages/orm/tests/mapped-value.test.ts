import { expect, test } from "bun:test"

import {
  and,
  bindSchema,
  caseWhen,
  coalesce,
  count,
  declareTable,
  defineSchema,
  defineType,
  from,
  matches,
  min,
  param,
  sql,
  sum,
} from "kern-orm"
import { defineType as defineDbType, param as dbParam } from "kern-orm/db"
import * as t from "kern-orm/types"

import { field, form, missing } from "../testing/mapped-form"
import { describePostgres } from "../testing/postgres"

test("resolves a mapped object filter against the stored value", () => {
  const forms = from(form)
  for (const name of ["", null]) {
    expect(forms.where({ name }).toSQL({}).text).toContain('"name" IS NOT DISTINCT FROM NULL')
  }
  expect(() => forms.get("name").coalesce("")).toThrow("SQL NULL")
  const byComparison = forms.where(f => f.name.eq("")).toSQL({})
  expect(byComparison.text).toContain('"name" = $1')
  expect(byComparison.parameters).toEqual([null])
  const bySlug = forms.where({ slug: null }).toSQL({})
  expect(bySlug.text).toContain('"slug" = $1')
  expect(bySlug.parameters).toEqual([""])
})

test("keeps the public codec of a copied type through mapping and SQL type parameters", () => {
  const base = defineDbType({ sqlType: "varchar" }).withParameters(
    (length: number) => `varchar(${length})`,
  )
  const copied = defineType({
    ...base,
    encode: (value: string) => value.toUpperCase(),
    decode: (value: string) => value.toLowerCase(),
  })
  const mapped = copied.transformWithNull({
    decode: value => (value === "absent" ? null : value),
    encodeNull: () => "absent",
  })
  for (const type of [mapped, mapped.with(40).withOperators({})]) {
    expect(type.decode("ABSENT")).toBeNull()
    expect(type.decode("NAME")).toBe("name")
    const rows = declareTable("names", {
      name: type,
    })
    expect(from(rows).insert({ name: null }).toSQL({}).parameters).toEqual(["ABSENT"])
  }
  expect(mapped.with(40).sqlType).toBe("varchar(40)")
})

test("converts a plain filter or key once when building the query", () => {
  const calls: unknown[] = []
  const name = t.text.nullable().transformWithNull({
    encode: (input: string) => {
      calls.push(input)
      return input.trim() || null
    },
  })
  const names = from(
    declareTable("names", {
      name: name.unique(),
    }),
  )
  const blank = names.where({ name: "   " })
  const match = names.where(f => matches(f, { name: " Survey " }))
  const key = names.findBy({ name: " Feedback " })
  expect(calls).toEqual(["   ", " Survey ", " Feedback "])
  expect(blank.toSQL({}).text).toContain('"name" IS NOT DISTINCT FROM NULL')
  expect(match.toSQL({}).parameters).toEqual(["Survey"])
  expect(key.toSQL({}).parameters).toEqual(["Feedback"])
  expect(key.toSQL({}).parameters).toEqual(["Feedback"])
  expect(() => names.findBy({ name: "  " })).toThrow("SQL NULL")
  names.insert({ name: undefined }).toSQL({})
  expect(calls).toEqual(["   ", " Survey ", " Feedback ", "  "])
})

test("upsert reuses the encoded key from find and findBy", () => {
  const calls: string[] = []
  const code = t.text.transformWithNull({
    encode: value => {
      calls.push(value)
      return `[${value}]`
    },
  })
  const forms = from(
    declareTable("form", {
      code: code.primaryKey(),
      name: t.text,
    }),
  )

  const survey = forms.find("a").upsert({ name: "Survey" })
  const feedback = forms.findBy({ code: "b" }).upsert({ name: "Feedback" })
  expect(survey.toSQL({}).parameters).toEqual(["[a]", "Survey"])
  expect(feedback.toSQL({}).parameters).toEqual(["[b]", "Feedback"])
  expect(calls).toEqual(["a", "b"])
})

test("upsert reuses the encoded key of a nullable column, also of null stored as another value", () => {
  const calls: (string | null)[] = []
  const code = t.text.nullable().transformWithNull({
    encode: (value: string) => {
      calls.push(value)
      return `[${value}]`
    },
    encodeNull: () => {
      calls.push(null)
      return "[missing]"
    },
  })
  const forms = from(
    declareTable("form", {
      code: code.unique(),
      name: t.text,
    }),
  )

  const survey = forms.findBy({ code: "a" }).upsert({ name: "Survey" })
  const missing = forms.findBy({ code: null }).upsert({ name: "Missing" })
  for (let run = 0; run < 2; run++) {
    expect(survey.toSQL({}).parameters).toEqual(["[a]", "Survey"])
    expect(missing.toSQL({}).parameters).toEqual(["[missing]", "Missing"])
  }
  expect(calls).toEqual(["a", null])
})

test("passes the original operand, including null, to a replacement eq of a mapped column", () => {
  const calls: (number | null)[] = []
  const numeric = t.text
    .withOperators({
      eq: (self, code: number | null) => {
        calls.push(code)
        return sql(t.boolean)`${self} = ${code?.toFixed() ?? "missing"}`
      },
    })
    .nullable()
    .transformWithNull({ encode: (s: string) => s.trim() })
  const rows = from(
    declareTable("codes", {
      code: numeric.unique(),
    }),
  )
  expect(rows.where({ code: 42 }).toSQL({}).parameters).toEqual(["42"])
  expect(rows.where({ code: null }).toSQL({}).parameters).toEqual(["missing"])
  expect(rows.where(f => matches(f, { code: null })).toSQL({}).parameters).toEqual(["missing"])
  expect(rows.findBy({ code: 12 }).toSQL({}).parameters).toEqual(["12"])
  expect(calls).toEqual([42, null, null, 12])
})

test("a custom eq can bind its operand using the mapped column", () => {
  const calls: (string | null)[] = []
  const text = t.text.nullable().transformWithNull({
    encode: (value: string) => {
      calls.push(value)
      return value.trim() || null
    },
    encodeNull: () => {
      calls.push(null)
      return "absent"
    },
  })
  const codes = from(
    declareTable("codes", {
      code: text.withOperators({
        eq: (self, code: string | null) =>
          sql(t.boolean)`${self} IS NOT DISTINCT FROM ${param(self, code)}`,
      }),
    }),
  )
  const query = codes.where({ code: null })
  expect(calls).toEqual([null])
  expect(query.toSQL({}).text).toContain("IS NOT DISTINCT FROM $1")
  expect(query.toSQL({}).parameters).toEqual(["absent"])
  expect(calls).toEqual([null])
})

test("allows a mapped key only for a stored value other than SQL NULL", () => {
  const keys = declareTable("keys", {
    slug: form.columns.slug.type.primaryKey(),
    name: form.columns.name.type.unique(),
    settings: field.columns.settings.type.unique(),
  })
  expect(from(keys).find(null).toSQL({}).parameters).toEqual([""])
  expect(from(keys).findBy({ settings: null }).toSQL({}).parameters).toEqual(["null"])
  expect(() => from(keys).findBy({ settings: missing })).toThrow("SQL NULL")
  expect(() => from(keys).findBy({ name: "" })).toThrow("SQL NULL")
})

describePostgres("mapped values", ({ database, testTransaction, useTestFixture }) => {
  const db = bindSchema(defineSchema({ form, field }), database)
  useTestFixture(() =>
    database.script(`
    CREATE TABLE form (
      id integer PRIMARY KEY,
      name varchar DEFAULT 'default name',
      deadline date DEFAULT '2000-01-01',
      slug varchar NOT NULL
    );
    CREATE TABLE field (id integer PRIMARY KEY, settings jsonb)
  `),
  )

  test("round-trips both spellings of absence and preserves omitted columns", () =>
    testTransaction(async () => {
      await db.form.insertMany([
        { id: 1, name: "", deadline: "", slug: null },
        { id: 2, name: null, deadline: null, slug: "two" },
        { id: 3, name: undefined, deadline: undefined, slug: "three" },
      ])
      expect(await db.form.orderBy("id").select("*")).toEqual([
        { id: 1, name: "", deadline: null, slug: null },
        { id: 2, name: "", deadline: null, slug: "two" },
        { id: 3, name: "default name", deadline: "2000-01-01", slug: "three" },
      ])
      await db.form.find(3).update({ name: "name", deadline: "1998-06-05", slug: null })
      await db.form.find(3).update({ name: undefined, deadline: undefined, slug: "third" })
      expect(await db.form.find(3).select("*")).toEqual({
        id: 3,
        name: "name",
        deadline: "1998-06-05",
        slug: "third",
      })
      await db.form.find(3).update({ name: "", deadline: "", slug: null })
      expect(
        await db.form.where({ name: "", deadline: null, slug: null }).orderBy("id").pluck("id"),
      ).toEqual([1, 3])
      expect(
        await database.query`SELECT count(*) FROM form WHERE name IS NULL AND deadline IS NULL AND slug = ''`.get(
          t.integer,
        ),
      ).toBe(2)
    }))

  test("distinguishes SQL NULL from JSON null in both directions", () =>
    testTransaction(async () => {
      await db.field.insertMany([
        { id: 1, settings: missing },
        { id: 2, settings: null },
        { id: 3, settings: { label: "Email" } },
      ])
      expect(await db.field.orderBy("id").pluck("settings")).toEqual([
        missing,
        null,
        { label: "Email" },
      ])
      expect(await db.field.where({ settings: null }).pluck("id")).toEqual([2])
      expect(await db.field.where(f => f.settings.eq(null)).pluck("id")).toEqual([2])
      expect(await db.field.where(f => matches(f, { settings: null })).pluck("id")).toEqual([2])
      expect(await db.field.where({ settings: missing }).pluck("id")).toEqual([1])
      const absent = db.field.find(4).get("settings")
      expect(
        await db.field.find(1).select(() => ({
          scalar: absent.expr(),
          unmatched: caseWhen(field.columns.settings.type, []),
          fallback: coalesce(absent, absent),
        })),
      ).toEqual({ scalar: missing, unmatched: missing, fallback: missing })
      expect(
        await database.query`SELECT id FROM field WHERE settings = 'null'::jsonb`.pluck(t.integer),
      ).toEqual([2])
      const settings = field.columns.settings.type
      expect(await database.query`SELECT ${dbParam(settings, null)} IS NULL`.get(t.boolean)).toBe(
        false,
      )
      expect(
        await database.query`SELECT ${dbParam(settings, missing)} IS NULL`.get(t.boolean),
      ).toBe(true)
      await db.field.find(2).update({ settings: missing })
      expect(await db.field.find(2).get("settings")).toBe(missing)
    }))

  test("uses SQL nullability in functions and custom operators", () =>
    testTransaction(async () => {
      await db.form.insert({ id: 1, name: "", deadline: "", slug: null })
      expect(
        await db.form.find(1).select(f => ({
          nameMatches: f.name.sameValue("name"),
          equalsEmpty: f.name.eq(""),
          customEqualsEmpty: f.name.sameValue(""),
          inEmpty: f.name.in([""]),
          scalarEqualsEmpty: db.form.find(1).get("name").expr().eq(""),
          nameMissing: f.name.isNull(),
          nameFallback: coalesce(f.name, "fallback"),
          reboundName: param(coalesce(f.name, sql(t.text)`'fallback'`), ""),
          nonNullComparedWithEmpty: param(form.columns.name.type, "name").eq(""),
          slugMatches: f.slug.sameValue(null),
          slugMissing: f.slug.isNull(),
          implicitNull: caseWhen(form.columns.slug.type, []).isNull(),
          encodedNull: caseWhen(form.columns.slug.type, [], null).eq(null),
          explicitBranch: caseWhen(form.columns.slug.type, [[and(), null]], "other").eq(null),
          array: param(t.array(form.columns.slug.type), [null, "name"]),
          arrayOfNullable: param(t.array(form.columns.name.type), ["", "name"]),
          slugFallback: coalesce(f.slug, "fallback"),
          missingRow: coalesce(db.form.find(2).get("slug"), "fallback"),
        })),
      ).toEqual({
        nameMatches: null,
        equalsEmpty: null,
        customEqualsEmpty: null,
        inEmpty: null,
        scalarEqualsEmpty: null,
        nameMissing: true,
        nameFallback: "fallback",
        reboundName: "",
        nonNullComparedWithEmpty: null,
        slugMatches: true,
        slugMissing: false,
        implicitNull: true,
        encodedNull: true,
        explicitBranch: true,
        array: [null, "name"],
        arrayOfNullable: ["", "name"],
        slugFallback: null,
        missingRow: "fallback",
      })
      const zero = t.integer.transformWithNull({
        decode: value => (value === 0 ? null : value),
        encodeNull: () => 0,
      })
      expect(
        await db.form.take().select(() => ({
          added: param(zero, 2).add(null),
          zeroSum: sum(param(zero, null)).eq(null),
        })),
      ).toEqual({ added: 2, zeroSum: true })
      expect(
        await db.form.take().select(f => ({
          names: count(f.name),
          slugs: count(f.slug),
          minName: min(f.name),
          minSlug: min(f.slug),
        })),
      ).toEqual({ names: 0, slugs: 1, minName: "", minSlug: null })
    }))
})
