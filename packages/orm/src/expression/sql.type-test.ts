import { describe, expectTypeOf, test } from "bun:test"

import { sql as sqlFragment, unsafeSql as unsafeSqlFragment } from "kern-db"

import { aliasOf } from "../query/alias-of"
import { columnsOf } from "../query/columns-of"
import type { ResultOf } from "../query/select"
import { from } from "../query/select"
import type { ExpressionValue } from "../query/selection"
import { declareTable } from "../table/table"
import { text } from "../type/builtins/text"
import { defineType } from "../type/type"
import * as t from "../types"

import type { AnyExpression } from "./expression"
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

  test("needs a type argument to be a condition outside `where`", () => {
    const unknownFragment = sql`length(email) > 10`
    // @ts-expect-error A fragment outside `where` needs a type argument to be a condition.
    from(account).where(unknownFragment)
  })

  test("has the equality operators when typed by a TypeScript type", () => {
    sql<string>`lower(email)`.eq("a")

    // @ts-expect-error A fragment typed only by its TypeScript type has the equality operators only.
    from(account).where(columns => sql<string>`lower(${columns.email})`.ilike("a%"))
  })

  test("has the operators of a type it is given", () => {
    from(account).where(columns => sql(text)`lower(${columns.email})`.ilike("a%"))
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

  test("needs a type argument to be a condition outside `where`", () => {
    const unknownList = joinSql([sql`a`, sql`b`], sql` OR `)
    const conditionList = joinSql<boolean>([sql`a`, sql`b`], sql` OR `)

    // @ts-expect-error A list outside `where` needs a type argument to be a condition.
    from(account).where(unknownList)
    from(account).where(conditionList)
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
  const isDue = (runAt: SqlPart, now: SqlPart) => sql<boolean>`${runAt} <= ${now}`
  const isAny = (conditions: SqlPart[]) => joinSql<boolean>(conditions, sql` OR `)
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

  test("makes a condition of a query when its template declares a Boolean", () => {
    from(job).where(columns => and(isDue(columns.runAt, sql`now()`), columns.runAt.isNull()))
  })
})

describe("sql of the database layer", () => {
  test("rejects an expression, also a reference to a column of aliasOf", () => {
    const job = declareTable("job", {
      runAt: t.timestamptz,
    })

    // @ts-expect-error An expression is not a fragment of the database layer.
    sqlFragment`${sql`now()`}`
    // @ts-expect-error A reference to a column is not a fragment of the database layer.
    sqlFragment`${aliasOf(job, "j").runAt}`
    // @ts-expect-error An expression is not a fragment of the database layer.
    sqlFragment`${unsafeSql("now()")}`
  })
})

describe("param", () => {
  const numericCode = defineType({ sqlType: "text" }).withOperators({
    eq: (self, value: number) => sql<boolean>`${self} = ${value.toFixed(0)}`,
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

  test("returns an expression value with its own type", () => {
    const nullable = param(t.integer.nullable(), null)
    expectTypeOf(param(param(t.integer, 1), nullable)).toEqualTypeOf(nullable)
  })

  test("takes a query of one value as an expression of its value, nullable without its row", () => {
    const item = declareTable("item", {
      id: t.integer,
    })
    const value = param(t.integer, 1)

    expectTypeOf(param(value, from(item).get("id"))).toEqualTypeOf<AnyExpression<number | null>>()
    expectTypeOf(param(value, from(item).count())).toEqualTypeOf<AnyExpression<number>>()
    const fallback = from(item)
      .max("id")
      .coalesce(param(value, from(item).get("id")))
    expectTypeOf<ResultOf<typeof fallback>>().toEqualTypeOf<number | null>()
  })

  test("keeps null of an operand that may be an expression", () => {
    const createParameter = (value: Operand<number>) => param(param(t.integer, 1), value)
    expectTypeOf<ExpressionValue<ReturnType<typeof createParameter>>>().toEqualTypeOf<
      number | null
    >()
  })
})
