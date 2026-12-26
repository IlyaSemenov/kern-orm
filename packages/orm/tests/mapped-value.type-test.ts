import { expectTypeOf, test } from "bun:test"

import type {
  BooleanResult,
  Expression,
  OperandOf,
  OperatorSignature,
  ResultOf,
  Selectable,
  SqlValueOf,
  TypeInput,
  TypeOutput,
} from "kern-orm"
import {
  and,
  assumeNotNull,
  caseWhen,
  coalesce,
  declareTable,
  defineGenericOperator,
  equalityOperators,
  from,
  matches,
  min,
  not,
  param,
  sql,
} from "kern-orm"
import * as t from "kern-orm/types"

import { field, form, missing } from "../testing/mapped-form"

test("distinguishes decoded values from SQL nullability in built-in and custom comparisons", () => {
  const forms = from(form)
  expectTypeOf<Selectable<typeof form>>().toEqualTypeOf<{
    id: number
    name: string
    deadline: string | null
    slug: string | null
  }>()
  // @ts-expect-error The NOT NULL column has no default.
  forms.insert({ id: 1 })
  forms.insert({ id: 1, slug: null })
  const minimum = forms.min("name")
  expectTypeOf<ResultOf<typeof minimum>>().toEqualTypeOf<string>()
  const slug = forms.get("slug").coalesce("fallback")
  expectTypeOf<ResultOf<typeof slug>>().toEqualTypeOf<string | null>()
  expectTypeOf(forms.get("slug").expr().eq(null)).toEqualTypeOf<Expression<boolean | null>>()
  const result = forms
    .pluck(f =>
      min(
        coalesce(
          param(t.text.nullable().transformWithNull({ decodeNull: () => undefined }), "name"),
          f.slug,
        ),
      ),
    )
    .groupBy("id")
  expectTypeOf<ResultOf<typeof result>>().toEqualTypeOf<string>()
  const selected = forms.select(f => {
    expectTypeOf(f.name.eq("")).toEqualTypeOf<Expression<boolean | null>>()
    // @ts-expect-error A null without encodeNull is SQL NULL.
    f.name.eq(null)
    // @ts-expect-error This fallback always encodes to SQL NULL.
    coalesce(f.name, null)
    expectTypeOf(f.name.sameValue("")).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.name.eq("name")).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.name.sameValue("name")).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(matches(f, { name: null })).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(matches(f, { name: "" })).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(matches(f, { name: "name" })).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.slug.in(forms.pluck("name"))).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.slug.eq(param(f.name, forms.get("name")))).toEqualTypeOf<
      Expression<boolean | null>
    >()
    expectTypeOf(f.slug.in(forms.pluck("slug"))).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(caseWhen(form.columns.slug.type, [], null).eq(null)).toEqualTypeOf<
      Expression<boolean>
    >()
    expectTypeOf(caseWhen(form.columns.slug.type, []).eq(null)).toEqualTypeOf<
      Expression<boolean | null>
    >()
    expectTypeOf(
      forms
        .get(f => f.name)
        .expr()
        .eq("name"),
    ).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.slug.eq(null)).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(f.slug.sameValue(null)).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(coalesce(f.slug, "fallback").eq(null)).toEqualTypeOf<Expression<boolean>>()
    return {
      minName: min(f.name),
      slug: coalesce(f.slug, "fallback"),
      name: coalesce(f.name, "fallback"),
    }
  })
  expectTypeOf<ResultOf<typeof selected>>().toEqualTypeOf<{
    minName: string
    slug: string | null
    name: string
  }>()
})

test("assumeNotNull keeps what the conversions decode values other than NULL to", () => {
  const forms = from(form).select(f => {
    expectTypeOf(assumeNotNull(f.name).eq(assumeNotNull(f.name))).toEqualTypeOf<
      Expression<boolean>
    >()
    return {
      name: assumeNotNull(f.name),
      slug: assumeNotNull(f.slug),
    }
  })
  expectTypeOf<ResultOf<typeof forms>>().toEqualTypeOf<{ name: string; slug: string | null }>()

  const fields = from(field).select(f => ({
    settings: assumeNotNull(f.settings),
  }))
  expectTypeOf<ResultOf<typeof fields>>().toEqualTypeOf<{ settings: { label: string } | null }>()
})

test("types between and a custom signature by the stored values of the expression and its operands", () => {
  // The signature of the generic operator of the Custom Types page of the ORM group.
  interface BetweenSymmetric extends OperatorSignature {
    method: <Bound1 extends OperandOf<this>, Bound2 extends OperandOf<this>>(
      bound1: Bound1,
      bound2: Bound2,
    ) => Expression<BooleanResult<SqlValueOf<this, Bound1 | Bound2>>>
  }
  const betweenSymmetric = defineGenericOperator<BetweenSymmetric>(
    (self, bound1, bound2) =>
      sql(t.boolean)`${self} BETWEEN SYMMETRIC ${param(self, bound1)} AND ${param(self, bound2)}`,
  )
  const varchar = t.varchar.withOperators({ betweenSymmetric })
  const forms = from(
    declareTable("form", {
      id: t.integer.primaryKey(),
      description: varchar.nullable().transformWithNull({
        decodeNull: () => "",
        encode: (value: string) => (value === "" ? null : value),
      }),
      slug: varchar.transformWithNull({
        decode: value => (value === "" ? null : value),
        encodeNull: () => "",
      }),
    }),
  )
  forms.where(f => {
    expectTypeOf(f.description.betweenSymmetric("a", "b")).toEqualTypeOf<
      Expression<boolean | null>
    >()
    expectTypeOf(f.slug.betweenSymmetric(null, "b")).toEqualTypeOf<Expression<boolean>>()
    expectTypeOf(f.description.between("a", "b")).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(f.slug.between(null, "b")).toEqualTypeOf<Expression<boolean>>()
    return f.slug.betweenSymmetric(null, "b")
  })
})

test("maps SQL NULL and JSON null independently", () => {
  const fields = from(field)
  expectTypeOf<TypeOutput<typeof field.columns.settings.type>>().toEqualTypeOf<
    { label: string } | null | typeof missing
  >()
  fields.where({ settings: missing })
  fields.where({ settings: null })
  fields.select(f => {
    expectTypeOf(f.settings.eq(null)).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(matches(f, { settings: null })).toEqualTypeOf<Expression<boolean | null>>()
    return {
      fallback: coalesce(f.settings, null),
    }
  })
  const fieldsBySettings = from(
    declareTable("field", {
      settings: field.columns.settings.type.unique(),
    }),
  )
  fieldsBySettings.findBy({ settings: null })
  // @ts-expect-error The stored field settings require a label.
  fields.insert({ id: 1, settings: { name: "test" } })
  // @ts-expect-error Mappings cannot change the underlying type's permitted stored values.
  t.integer.transformWithNull({ encode: () => null })
  // @ts-expect-error Input undefined is reserved for omission.
  t.text.nullable().transformWithNull({ encode: () => undefined })
  // @ts-expect-error encodeNull must provide a non-null base value, even on a nullable column.
  t.text.nullable().transformWithNull({ encodeNull: () => null })
  // @ts-expect-error encodeNull must provide a value of the base type.
  t.integer.transformWithNull({ encodeNull: () => "" })
  // @ts-expect-error Each encoder is synchronous.
  t.jsonb.transformWithNull({ encodeNull: async () => ({}) })
  // @ts-expect-error Each decoder is synchronous.
  t.text.transformWithNull({ decode: async value => value })
  // @ts-expect-error A value mapping is the final conversion.
  form.columns.slug.type.transform({ decode: Number })
})

test("uses SQL nullability for boolean operands", () => {
  const flag = t.boolean
    .nullable()
    .transformWithNull({ decodeNull: () => false, encode: (value: boolean) => value || null })
  const yesNo = t.boolean.transformWithNull({
    decode: value => value || "no",
    encode: (value: boolean | "no") => value === true,
  })
  expectTypeOf(not(param(yesNo, "no"))).toEqualTypeOf<Expression<boolean>>()
  expectTypeOf(not(param(flag, false))).toEqualTypeOf<Expression<boolean | null>>()
  expectTypeOf(and(param(flag, false), and())).toEqualTypeOf<Expression<boolean | null>>()
})

test("takes the encode parameter as input and otherwise preserves the base input", () => {
  const readOnly = t.timestamptz.nullable().transformWithNull({ decodeNull: () => "" })
  expectTypeOf<TypeInput<typeof readOnly>>().toEqualTypeOf<string | Date | null>()
  const optional = t.text.nullable().transformWithNull({ encode: value => value.trim() || null })
  expectTypeOf<TypeInput<typeof optional>>().toEqualTypeOf<string | null>()
  const implicit = t.text.transformWithNull({ encode: value => value.trim() })
  expectTypeOf<TypeInput<typeof implicit>>().toEqualTypeOf<string>()
  const wider = t.timestamptz.transformWithNull({
    encode: (value: string | Date | number) =>
      typeof value === "number" ? new Date(value) : value,
  })
  expectTypeOf<TypeInput<typeof wider>>().toEqualTypeOf<string | Date | number>()
  const narrower = t.timestamptz.transformWithNull({ encode: (value: Date) => value })
  expectTypeOf<TypeInput<typeof narrower>>().toEqualTypeOf<Date>()
  expectTypeOf<TypeOutput<typeof narrower>>().toEqualTypeOf<string>()
  const options: { decodeNull: () => undefined; encode?: (value: Date) => string } = {
    decodeNull: () => undefined,
  }
  const optionalEncoder = t.timestamptz.transformWithNull(options)
  param(optionalEncoder, new Date())
  // @ts-expect-error The encoder, when present, takes only dates.
  param(optionalEncoder, "2024-01-01")
  const jobs = from(
    declareTable("job", {
      startedAt: readOnly,
      dueAt: narrower,
    }),
  )
  jobs.insert({ startedAt: new Date(), dueAt: new Date() })
  jobs.where({ startedAt: new Date(), dueAt: new Date() })
  jobs.where(f => f.startedAt.eq(new Date()))
  // @ts-expect-error The encoder accepts a Date.
  jobs.where({ dueAt: "tomorrow" })
  // @ts-expect-error A branch must be a value accepted by the encoder.
  caseWhen(narrower, [], null)
  // @ts-expect-error Undefined is reserved for omission.
  param(narrower, undefined)
})

test("decodes SQL NULL introduced by an expression over a NOT NULL column", () => {
  const title = t.text.transformWithNull({ decodeNull: () => ({ missing: true as const }) })
  const titles = from(
    declareTable("titles", {
      title,
    }),
  )
  expectTypeOf<TypeOutput<typeof title>>().toEqualTypeOf<string>()
  const rows = titles.select(f => ({
    minimum: min(f.title),
    missingRow: titles.get("title").expr(),
    noMatch: caseWhen(title, []),
    fallback: coalesce(titles.get("title"), titles.get("title")),
  }))
  type Read = string | { missing: true }
  expectTypeOf<ResultOf<typeof rows>>().toEqualTypeOf<{
    minimum: Read
    missingRow: Read
    noMatch: Read
    fallback: Read
  }>()
})

test("a mapped column's custom eq determines whether object filters accept null", () => {
  const mapped = t.text.nullable().transformWithNull({ decodeNull: () => "" })
  const rows = from(
    declareTable("codes", {
      replaced: mapped.withOperators({ eq: equalityOperators.ne }),
      strict: mapped.withOperators({
        eq: (self, code: number) => sql(t.boolean)`${self} = ${code}`,
      }),
      optional: mapped
        .withOperators({ eq: (self, code: number | null) => sql(t.boolean)`${self} = ${code}` })
        .unique(),
    }),
  )
  rows.where({ strict: 42, optional: null })
  rows.where(f => matches(f, { strict: 42, optional: null }))
  // @ts-expect-error Only the replacement operator determines the operand.
  rows.where({ strict: null })
  // @ts-expect-error Even a replacement with the same comparison signature owns its null policy.
  rows.where({ replaced: null })
  // @ts-expect-error matches uses the same operator.
  rows.where(f => matches(f, { strict: null }))
  // @ts-expect-error The input of a key with a custom eq must be defined and non-null.
  rows.findBy({ optional: null })
})
