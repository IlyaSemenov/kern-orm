import { describe, expectTypeOf, test } from "bun:test"

import { sql as sqlFragment, unsafeSql as unsafeSqlFragment } from "kern-db"

import { aliasOf } from "../query/alias-of"
import { columnsOf } from "../query/columns-of"
import type { ScalarQuery } from "../query/operand"
import type { ResultOf } from "../query/select"
import { from } from "../query/select"
import type { ExpressionValue } from "../query/selection"
import { declareTable } from "../table/table"
import { text } from "../type/builtins/text"
import { defineType } from "../type/type"
import * as t from "../types"

import type { AnyExpression, Expression } from "./expression"
import { coalesce } from "./functions"
import type { Operand } from "./operators/comparison"
import { and } from "./predicates"
import type { SqlPart } from "./sql"
import { identifier, joinSql, param, sql, unsafeSql } from "./sql"

describe("sql", () => {
  const account = declareTable("account", {
    email: t.text,
  })

  test("is a condition inside `where`", () => {
    from(account).where(columns => sql`length(${columns.email}) > ${10}`)
  })

  test("is a condition in `where` when stored in a variable", () => {
    const condition = sql`length(email) > 10`
    from(account).where(condition)
  })

  test("takes untyped parameter values with its equality operators", () => {
    sql`lower(email)`.eq("a")
    const payload = declareTable("payload", {
      data: t.jsonb,
    })
    const json = sql`'{}'::jsonb`
    json.eq(param(t.jsonb, {}))
    json.eq(from(payload).get("data"))
    json.in(from(payload).pluck("data"))
    // @ts-expect-error A JSON object needs an encoder.
    sql`settings`.eq({ theme: "dark" })

    // @ts-expect-error A raw fragment has the equality operators only.
    from(account).where(columns => sql`lower(${columns.email})`.ilike("a%"))
  })

  test("stays raw after assumeNotNull", () => {
    const now = sql`now()`.assumeNotNull()
    const compareWith = (expression: AnyExpression) => now.eq(expression)
    expectTypeOf<ExpressionValue<ReturnType<typeof compareWith>>>().toEqualTypeOf<boolean | null>()
    // @ts-expect-error Selecting the value requires a decoder.
    from(account).get(() => now)
    // @ts-expect-error A raw fragment has no ordering operators.
    now.gt(new Date())
    // @ts-expect-error A plain JSON object needs an encoder.
    now.eq({})
  })

  test("has the operators of a type it is given", () => {
    from(account).where(columns => sql(text)`lower(${columns.email})`.ilike("a%"))
    // @ts-expect-error Only raw fragments have the built-in non-null assertion.
    sql(t.integer.nullable())`123`.assumeNotNull()
  })
})

describe("joinSql", () => {
  const account = declareTable("account", {
    email: t.text,
  })

  test("joins expressions, fragments, and values with a separator of sql or of the database layer, into a condition inside `where`", () => {
    from(account).where(columns =>
      joinSql([columns.email.eq("a"), sql`${columns.email} LIKE ${"b%"}`], sql` OR `),
    )
    from(account).where(columns => joinSql([columns.email, "a"], sqlFragment` = `))
  })

  test("is a condition in `where` when stored in a variable", () => {
    const condition = joinSql([sql`a`, sql`b`], sql` OR `)

    from(account).where(condition)
  })

  test("rejects a string separator", () => {
    // @ts-expect-error The separator is SQL, not a string.
    joinSql([1, 2], " AND ")
  })
})

describe("SqlPart", () => {
  const job = declareTable("job", {
    runAt: t.timestamptz,
  })
  const row = aliasOf(job, "j")
  const isDue = (runAt: SqlPart, now: SqlPart) => sql`${runAt} <= ${now}`
  const isAny = (conditions: SqlPart[]) => joinSql(conditions, sql` OR `)
  const selectFrom = (columns: SqlPart, source: SqlPart) => sql`SELECT ${columns} FROM ${source}`

  test("is an expression, of sql, joinSql, identifier, unsafeSql, or param, or a reference to a column", () => {
    isDue(sql`s.run_at`, sql`now()`)
    isDue(identifier("s", "run_at"), unsafeSql("now()"))
    isDue(row.runAt, param(t.timestamptz, new Date(0)))
    isAny([isDue(row.runAt, sql`now()`), row.runAt.isNull(), isAny([sql`s.paused`])])
  })

  test("is a fragment of the database layer too, such as the columns of columnsOf", () => {
    isDue(sqlFragment`s.run_at`, unsafeSqlFragment("now()"))
    isDue(row.runAt, sqlFragment`now()`)
    selectFrom(columnsOf(row, ["runAt"]), sqlFragment`job AS j`)
  })

  test("is not a value, which a template makes a parameter", () => {
    // @ts-expect-error A string is a value of a parameter, not SQL.
    isDue(row.runAt, "now()")
    // @ts-expect-error A Date is a value of a parameter, not SQL.
    isDue(row.runAt, new Date(0))
  })

  test("takes a table of aliasOf and a query of a table inside a fragment of sql, not on their own", () => {
    // @ts-expect-error A table of aliasOf is not an expression.
    selectFrom(row.runAt, row)
    // @ts-expect-error A query of a table is not an expression.
    selectFrom(identifier("runAt"), from(job))
    selectFrom(row.runAt, sql`${row}`)
    selectFrom(identifier("runAt"), sql`${from(job)}`)
  })

  test("builds a condition from a helper that returns a fragment without a type", () => {
    from(job).where(columns => and(isDue(columns.runAt, sql`now()`), columns.runAt.isNull()))
  })
})

describe("sql of the database layer", () => {
  test("rejects an expression, also a reference to a column of aliasOf", () => {
    const job = declareTable("job", {
      runAt: t.timestamptz,
    })

    // @ts-expect-error An expression is not a fragment of the database layer.
    void sqlFragment`${sql`now()`}`
    // @ts-expect-error A reference to a column is not a fragment of the database layer.
    void sqlFragment`${aliasOf(job, "j").runAt}`
    // @ts-expect-error An expression is not a fragment of the database layer.
    void sqlFragment`${unsafeSql("now()")}`
  })
})

describe("param", () => {
  const numericCode = defineType({ sqlType: "text" }).withOperators({
    eq: (self, value: number) => sql`${self} = ${value.toFixed(0)}`,
  })
  const coded = declareTable("coded", {
    code: numericCode,
  })

  test("of a type is a constant that a query selects", () => {
    const query = from(coded).select(() => ({
      source: param(t.text, "form"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ source: string }>()
  })

  test("of an expression and a plain value has the operators of the expression", () => {
    from(coded).where(columns => param(columns.code, "a").eq(1))

    // @ts-expect-error A parameter of a plain value has the operators of the expression.
    from(coded).where(columns => param(columns.code, "a").eq("b"))
  })

  test("types a new parameter by what it encodes, including after coalesce", () => {
    const name = t.text.nullable().transformWithNull({
      decodeNull: () => undefined,
      encode: value => value.trim() || null,
    })
    const required = coalesce(param(name, "name"), sql(t.text)`'fallback'`)
    const blank = param(required, " ")
    expectTypeOf<ExpressionValue<typeof required>>().toEqualTypeOf<string>()
    expectTypeOf<ExpressionValue<typeof blank>>().toEqualTypeOf<string | undefined>()
    expectTypeOf<ExpressionValue<ReturnType<typeof blank.length>>>().toEqualTypeOf<number | null>()

    const slug = t.text.nullable().transformWithNull({
      decodeNull: () => undefined,
      encodeNull: () => "",
    })
    const stored = param(sql(slug)`NULL::text`, null)
    expectTypeOf<ExpressionValue<typeof stored>>().toEqualTypeOf<string>()
    expectTypeOf<ExpressionValue<ReturnType<typeof stored.length>>>().toEqualTypeOf<number>()
    const ordinary = param(sql(t.integer.nullable())`NULL`, 1)
    expectTypeOf<ExpressionValue<typeof ordinary>>().toEqualTypeOf<number>()
  })

  test("returns an expression value with its own type", () => {
    const nullable = param(t.integer.nullable(), null)
    expectTypeOf(param(param(t.integer, 1), nullable)).toEqualTypeOf(nullable)
  })

  test("takes a query of one value as an expression of its value, nullable without its row", () => {
    const item = declareTable("item", {
      id: t.integer,
    })
    const value = param(t.integer, 1)

    const id = param(value, from(item).get("id"))
    const count = param(value, from(item).count())
    expectTypeOf<ExpressionValue<typeof id>>().toEqualTypeOf<number | null>()
    expectTypeOf<ExpressionValue<typeof count>>().toEqualTypeOf<number>()
    expectTypeOf(value.eq(id)).toEqualTypeOf<Expression<boolean | null>>()
    expectTypeOf(value.eq(count)).toEqualTypeOf<Expression<boolean>>()
    const wrap = (query: ScalarQuery<number>) => param(value, query)
    expectTypeOf<ExpressionValue<ReturnType<typeof wrap>>>().toEqualTypeOf<number | null>()
    const fallback = from(item)
      .max("id")
      .coalesce(param(value, from(item).get("id")))
    expectTypeOf<ResultOf<typeof fallback>>().toEqualTypeOf<number | null>()
  })

  test("of a raw expression keeps a query operand raw", () => {
    const raw = sql`42`
    expectTypeOf(param(raw, from(coded).count())).toEqualTypeOf(raw)
    expectTypeOf(param(raw.assumeNotNull(), from(coded).get("code"))).toEqualTypeOf(raw)
  })

  test("has unknown output when the operand may be raw SQL", () => {
    const createParameter = (value: Operand<number>) => param(param(t.integer, 1), value)
    expectTypeOf<ExpressionValue<ReturnType<typeof createParameter>>>().toEqualTypeOf<unknown>()
  })
})
