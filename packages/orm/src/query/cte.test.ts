import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"
import { explainStatement } from "kern-db/testing"

import { describePostgres } from "../../testing/postgres"
import { compileStatement } from "../compiler/postgres/compile"
import { bindSchema } from "../execution/db"
import { count, max } from "../expression/aggregates"
import { TRUE } from "../expression/constants"
import { and, not, or } from "../expression/predicates"
import { joinSql, param, sql } from "../expression/sql"
import { lowerStatement } from "../lowering/lower"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareSequence } from "../schema/sequence"
import { declareTable } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import type { CteOptions } from "./cte"
import { cte } from "./cte"
import { fixed } from "./fixed"
import { asc, desc } from "./order"
import { from } from "./select"
import { unionAll } from "./union"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})
const submission = declareTable("submission", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  score: t.integer,
})
const relations = {
  form: {
    submissions: many(submission, { from: "id", to: "formId" }),
  },
} as const
const schema = defineSchema({ form, submission }).$relations(relations)
const { driver } = createRecordingDriver()
const boundDb = bindSchema(schema, createDatabase({ driver }))

const compile = (query: { toSQL(): { text: string } }) => query.toSQL().text

const selectBest = (options?: CteOptions) =>
  cte(schema.submission.where(submission => submission.score.gt(5)).select("id", "formId"), options)

/** Returns the text of the definition of `selectBest`, whose source has the alias `alias`. */
const getBestDefinition = (alias: string, parameter = "$1") =>
  `"submission_cte" AS (SELECT "${alias}"."id" AS "id", "${alias}"."form_id" AS "formId" FROM "submission" AS "${alias}" WHERE "${alias}"."score" > ${parameter})`

describe("the SQL of a query that reads the rows of cte", () => {
  it("defines them once for several reads, also of a query inside a query over them", () => {
    const best = selectBest()
    const query = from(best)
      .where(row =>
        from(best)
          .where(other => other.id.gt(row.id))
          .exists(),
      )
      .select("id")

    expect(query.toSQL()).toEqual({
      text: `WITH ${getBestDefinition("submission_2")} SELECT "submission"."id" AS "id" FROM "submission_cte" AS "submission" WHERE EXISTS (SELECT FROM "submission_cte" AS "submission_3" WHERE "submission_3"."id" > "submission"."id")`,
      parameters: ["5"],
    })
  })

  it("defines each dependency before its readers", () => {
    const best = selectBest()
    const totals = cte(
      from(best)
        .groupBy("formId")
        .select("formId", () => ({
          total: count(),
        })),
    )
    const query = from(totals)
      .join({ best }, row => row.$joined.best.formId.eq(row.formId))
      .select("total")

    expect(compile(query)).toBe(
      `WITH ${getBestDefinition("submission_4")}, "submission_cte_2" AS (SELECT "submission_3"."formId" AS "formId", count(*) AS "total" FROM "submission_cte" AS "submission_3" GROUP BY 1) SELECT "submission"."total" AS "total" FROM "submission_cte_2" AS "submission" JOIN "submission_cte" AS "submission_2" ON "submission_2"."formId" = "submission"."formId"`,
    )
  })

  it("starts with WITH of the rows that only nested queries read", () => {
    const best = selectBest()
    const text = compile(
      schema.form.select("id", form => ({
        submissions: form.submissions.select("id", submission => ({
          best: from(best)
            .where(row => row.id.eq(submission.id))
            .select("id"),
        })),
      })),
    )

    expect(text).toStartWith(`WITH ${getBestDefinition("submission_3")} SELECT "form"."id" AS "id"`)
    expect(text.split("WITH ")).toHaveLength(2)
  })

  it("joins them by their name, also from a callback, whose query of the current row stays LATERAL", () => {
    const best = selectBest()
    const prefix = `WITH ${getBestDefinition("submission_2")} SELECT "form"."id" AS "id" FROM "form" AS "form"`
    const name = '"submission_cte" AS "submission" ON "submission"."formId" = "form"."id"'

    for (const source of [best, from(best)]) {
      expect(
        compile(
          schema.form
            .leftJoin({ best: source }, form => form.$joined.best.formId.eq(form.id))
            .select("id"),
        ),
      ).toBe(`${prefix} LEFT JOIN ${name}`)
      expect(
        compile(
          schema.form
            .join(
              () => ({ best: source }),
              form => form.$joined.best.formId.eq(form.id),
            )
            .select("id"),
        ),
      ).toBe(`${prefix} JOIN ${name}`)
    }
    expect(
      compile(
        schema.form
          .join(form => ({
            best: from(
              from(best)
                .where(row => row.formId.eq(form.id))
                .limit(1)
                .select("id"),
            ),
          }))
          .select("id"),
      ),
    ).toBe(
      `WITH ${getBestDefinition("submission_3")} SELECT "form"."id" AS "id" FROM "form" AS "form" JOIN LATERAL (SELECT "submission_2"."id" AS "id" FROM "submission_cte" AS "submission_2" WHERE "submission_2"."formId" = "form"."id" LIMIT $2) AS "submission" ON TRUE`,
    )
  })

  it("joins one result of cte twice as two occurrences", () => {
    const best = selectBest()

    expect(
      compile(
        from(best)
          .join({ best }, row => row.$joined.best.formId.eq(row.formId))
          .leftJoin({ next: best }, row => row.$joined.next.id.gt(row.$joined.best.id))
          .select("id"),
      ),
    ).toBe(
      `WITH ${getBestDefinition("submission_4")} SELECT "submission"."id" AS "id" FROM "submission_cte" AS "submission" JOIN "submission_cte" AS "submission_2" ON "submission_2"."formId" = "submission"."formId" LEFT JOIN "submission_cte" AS "submission_3" ON "submission_3"."id" > "submission_2"."id"`,
    )
  })

  it("defines a union, and reads the rows in the queries of a union with its clauses", () => {
    const ids = cte(unionAll(schema.form.select("id"), schema.submission.select("id")))
    expect(
      compile(
        from(ids)
          .where(row => row.id.eq(from(ids).max("id")))
          .select("id"),
      ),
    ).toBe(
      'WITH "union_cte" AS (SELECT "union_2"."id" AS "id" FROM ((SELECT "union_3"."id" AS "id" FROM (SELECT "form"."id" AS "id" FROM "form" AS "form") AS "union_3") UNION ALL (SELECT "union_4"."id" AS "id" FROM (SELECT "submission"."id" AS "id" FROM "submission" AS "submission") AS "union_4")) AS "union_2") SELECT "union"."id" AS "id" FROM "union_cte" AS "union" WHERE "union"."id" = (SELECT max("union_5"."id") AS "max" FROM "union_cte" AS "union_5")',
    )

    const best = selectBest()
    expect(
      compile(
        unionAll(from(best).select("id"), from(best).where({ formId: 1 }).select("id"))
          .where(row => row.id.gt(2))
          .orderBy("id")
          .limit(5),
      ),
    ).toBe(
      `WITH ${getBestDefinition("submission_2")} SELECT "union"."id" AS "id" FROM ((SELECT "union_2"."id" AS "id" FROM (SELECT "submission"."id" AS "id" FROM "submission_cte" AS "submission") AS "union_2" WHERE "union_2"."id" > $2 ORDER BY 1 LIMIT $3) UNION ALL (SELECT "union_3"."id" AS "id" FROM (SELECT "submission_3"."id" AS "id" FROM "submission_cte" AS "submission_3" WHERE "submission_3"."formId" = $4) AS "union_3" WHERE "union_3"."id" > $5 ORDER BY 1 LIMIT $6)) AS "union" ORDER BY 1 LIMIT $7`,
    )
  })

  it("starts a query of $select and a mutation with WITH", () => {
    const best = selectBest()
    const ids = schema.form.where(form => form.id.in(from(best).pluck("formId")))
    const condition =
      '"form"."id" IN (SELECT "submission"."formId" AS "formId" FROM "submission_cte" AS "submission")'
    const definition = getBestDefinition("submission_2")

    expect(
      compile(boundDb.$select({ total: from(best).count(), last: from(best).max("id") })),
    ).toBe(
      `WITH ${definition} SELECT (SELECT count(*) AS "count" FROM "submission_cte" AS "submission") AS "total", (SELECT max("submission_3"."id") AS "max" FROM "submission_cte" AS "submission_3") AS "last"`,
    )
    expect(
      schema.form.insert({ id: from(best).max("id").coalesce(0), name: "New" }).toSQL(),
    ).toEqual({
      text: `WITH ${getBestDefinition("submission_2", "$2")} INSERT INTO "form" AS "form" ("id", "name") VALUES ((SELECT coalesce(max("submission"."id"), $1) AS "max" FROM "submission_cte" AS "submission"), $3)`,
      parameters: ["0", "5", "New"],
    })
    expect(ids.update({ name: "Best" }).toSQL()).toEqual({
      text: `WITH ${getBestDefinition("submission_2", "$2")} UPDATE "form" AS "form" SET "name" = $1 WHERE ${condition}`,
      parameters: ["Best", "5"],
    })
    expect(compile(ids.update({}))).toBe(
      `WITH ${definition} SELECT FROM "form" AS "form" WHERE ${condition}`,
    )
    expect(compile(ids.delete())).toBe(
      `WITH ${definition} DELETE FROM "form" AS "form" WHERE ${condition}`,
    )
  })

  it("writes MATERIALIZED and NOT MATERIALIZED by the option materialized, and neither without it", () => {
    const getOption = (options?: CteOptions) =>
      /AS (.*)\(SELECT "submission_2"/.exec(compile(from(selectBest(options)).select("id")))?.[1]

    expect(getOption({ materialized: true })).toBe("MATERIALIZED ")
    expect(getOption({ materialized: false })).toBe("NOT MATERIALIZED ")
    expect(getOption({ materialized: undefined })).toBe("")
    expect(getOption()).toBe("")
  })

  it("defines the rows of two calls of cte apart, also with the same query", () => {
    const forms = schema.form.select("id")

    expect(
      compile(
        from(cte(forms))
          .where(row => row.id.in(from(cte(forms)).pluck("id")))
          .select("id"),
      ),
    ).toBe(
      'WITH "form_cte" AS (SELECT "form_2"."id" AS "id" FROM "form" AS "form_2"), "form_cte_2" AS (SELECT "form_4"."id" AS "id" FROM "form" AS "form_4") SELECT "form"."id" AS "id" FROM "form_cte" AS "form" WHERE "form"."id" IN (SELECT "form_3"."id" AS "id" FROM "form_cte_2" AS "form_3")',
    )
  })

  it("leaves out the definition and the parameters of rows that the statement does not read", () => {
    const best = selectBest()
    const byBest = schema.form.orderBy(form => from(best).where({ formId: form.id }).count())

    expect(byBest.count().toSQL()).toEqual({
      text: 'SELECT count(*) AS "count" FROM "form" AS "form"',
      parameters: [],
    })
    expect(
      schema.form
        .distinctOn("name")
        .select("id", () => ({
          best: from(best).select("id"),
        }))
        .count()
        .toSQL().parameters,
    ).toEqual([])
    expect(
      byBest
        .where(form => form.id.in(from(best).pluck("formId")))
        .count()
        .toSQL(),
    ).toEqual({
      text: `WITH ${getBestDefinition("submission_2")} SELECT count(*) AS "count" FROM "form" AS "form" WHERE "form"."id" IN (SELECT "submission"."formId" AS "formId" FROM "submission_cte" AS "submission")`,
      parameters: ["5"],
    })
  })

  it("drops a plain order from a definition, and keeps one that chooses its rows", () => {
    const next = schema.submission.select(submission => ({
      next: submission.score.add(1),
    }))
    const getDefinition = (query: typeof next) =>
      /^WITH "submission_cte" AS \((.*)\) SELECT "submission"/.exec(
        compile(from(cte(query)).select("next")),
      )?.[1]
    const rows = '"submission_2"."score" + $1 AS "next" FROM "submission" AS "submission_2"'

    expect(getDefinition(next.orderBy("next"))).toBe(`SELECT ${rows}`)
    expect(getDefinition(next.distinct().orderBy("next").limit(2))).toBe(
      `SELECT DISTINCT ${rows} ORDER BY 1 LIMIT $2`,
    )
    expect(
      getDefinition(
        next
          .distinctOn("formId")
          .orderBy(submission => [asc(submission.formId), desc(submission.id)]),
      ),
    ).toBe(
      'SELECT DISTINCT ON (2) "submission_2"."score" + $1 AS "next", "submission_2"."form_id" AS "$order1", "submission_2"."id" AS "$order2" FROM "submission" AS "submission_2" ORDER BY 2, 3 DESC',
    )
  })

  it("shares the parameter of one param between the definition and the query", () => {
    const id = param(t.integer, 7)
    const forms = cte(schema.form.where(form => form.id.eq(id)).select("id"))
    const { text, parameters } = from(forms)
      .where(row => row.id.eq(id))
      .where({ id: 9 })
      .select(() => ({
        kind: param(t.integer, 8),
      }))
      .toSQL()

    expect(text).toBe(
      'WITH "form_cte" AS (SELECT "form_2"."id" AS "id" FROM "form" AS "form_2" WHERE "form_2"."id" = $2::integer) SELECT $1::integer AS "kind" FROM "form_cte" AS "form" WHERE "form"."id" = $2::integer AND "form"."id" = $3',
    )
    expect(parameters).toEqual(["8", "7", "9"])
  })
})

describe("the name of a definition", () => {
  const formCte = declareTable("form_cte", {
    id: t.integer.primaryKey(),
  })
  const forms = cte(schema.form.select("id"))
  const getNames = (text: string) =>
    [...text.matchAll(/("\w+") AS \(SELECT/g)].map(([, name]) => name)

  it("differs from the tables of the Db, also from one that the statement does not read", () => {
    const db = bindSchema(defineSchema({ form, formCte }), createDatabase({ driver }))

    expect(getNames(compile(from(cte(db.form.select("id"))).select("id")))).toEqual([
      '"form_cte_2"',
    ])
  })

  it("differs from the tables before it of a statement without a Db, which rejects one after it unless a schema qualifies it", () => {
    const query = from(forms)
      .where(row => row.id.in(from(formCte).pluck("id")))
      .select("id")

    expect(
      getNames(
        compile(
          from(formCte)
            .where(row => row.id.in(from(forms).pluck("id")))
            .select("id"),
        ),
      ),
    ).toEqual(['"form_cte_2"'])
    // Text names the table without an alias.
    expect(
      getNames(
        compile(
          schema.form.select(() => ({
            others: sql(t.integer)`(SELECT count(*) FROM ${from(formCte)})`,
            forms: from(forms).count(),
          })),
        ),
      ),
    ).toEqual(['"form_cte_2"'])
    expect(getThrownError(() => query.toSQL())).toEqual(
      new Error(
        'Table "form_cte" has the name that toSQL gave a common table expression before it; pass schemaName to toSQL, or compile a query bound to a Db',
      ),
    )
    for (const schemaName of ["app", "other"]) {
      expect(query.toSQL({ schemaName }).text).toBe(
        `WITH "form_cte" AS (SELECT "form_2"."id" AS "id" FROM "${schemaName}"."form" AS "form_2") SELECT "form"."id" AS "id" FROM "form_cte" AS "form" WHERE "form"."id" IN (SELECT "form_cte_2"."id" AS "id" FROM "${schemaName}"."form_cte" AS "form_cte_2")`,
      )
    }
    // The declaration of the table may give the schema too.
    const qualifiedCte = declareTable("form_cte", formCte.columns, { schemaName: "other" })
    expect(
      from(forms)
        .where(row => row.id.in(from(qualifiedCte).pluck("id")))
        .select("id")
        .toSQL().text,
    ).toContain('IN (SELECT "form_cte_2"."id" AS "id" FROM "other"."form_cte" AS "form_cte_2")')
  })

  it("may be that of a sequence, whose functions take the name as a constant", () => {
    const { formCteSeq } = defineSchema({ formCteSeq: declareSequence("form_cte") })
    const query = from(forms)
      .where(() => formCteSeq.currval().gt(1))
      .select("id")

    expect(getNames(compile(query))).toEqual(['"form_cte"'])
  })

  // The driver sends a lone surrogate as U+FFFD, by which the name of the table would become that of the definition.
  it("differs from a table whose name has a lone surrogate, also after it", () => {
    const replaced = declareTable("a\uFFFD", {
      id: t.integer.primaryKey(),
    })
    const surrogate = declareTable("a\uD800_cte", {
      id: t.integer.primaryKey(),
    })
    const db = bindSchema(defineSchema({ replaced, surrogate }), createDatabase({ driver }))
    const query = from(cte(from(replaced).select("id")))
      .where(row => row.id.in(from(surrogate).pluck("id")))
      .select("id")

    expect(db.$compile(query).text).toStartWith('WITH "a\uFFFD_cte_2" AS')
    expect(getThrownError(() => query.toSQL())).toEqual(
      new Error(
        'Table "a\uD800_cte" has the name that toSQL gave a common table expression before it; pass schemaName to toSQL, or compile a query bound to a Db',
      ),
    )
  })

  it("differs from the aliases of SQL text", () => {
    const f = aliasOf(form, "form_cte")

    expect(
      getNames(
        compile(
          from(forms)
            .where(row => sql`EXISTS (SELECT FROM ${f} WHERE ${f.id} = ${row.id})`)
            .select("id"),
        ),
      ),
    ).toEqual(['"form_cte_2"'])
  })

  it("keeps its ending after a long name of a table", () => {
    const long = declareTable("a".repeat(63), {
      id: t.integer,
    })

    expect(getNames(compile(from(cte(from(long).select("id"))).select("id")))).toEqual([
      `"${"a".repeat(50)}_cte"`,
    ])
  })

  it("leaves excluded to the insert whose DO UPDATE reads the rows", () => {
    const excluded = declareTable("excluded", {
      id: t.integer.primaryKey(),
    })
    const ids = cte(from(excluded).select("id"))

    expect(
      compile(
        from(form)
          .insert({ id: 1, name: "New" })
          .onConflict("id")
          .update((_, excluded) => ({
            name: sql`${excluded.name} || ${from(ids).max("id")}`,
          })),
      ),
    ).toBe(
      'WITH "excluded_cte" AS (SELECT "excluded_3"."id" AS "id" FROM "excluded" AS "excluded_3") INSERT INTO "form" AS "form" ("id", "name") VALUES ($1, $2) ON CONFLICT ("id") DO UPDATE SET "name" = "excluded"."name" || (SELECT max("excluded_2"."id") AS "max" FROM "excluded_cte" AS "excluded_2")',
    )
  })
})

describe("SQL text", () => {
  const forms = cte(boundDb.form.where({ name: "Quiz" }).select("id"))
  const getDefinition = (name: string, alias: string, parameter: string) =>
    `WITH "${name}" AS (SELECT "${alias}"."id" AS "id" FROM "form" AS "${alias}" WHERE "${alias}"."name" = ${parameter})`

  it("gives each query that it interpolates a WITH of its own", () => {
    expect(
      boundDb.$query`SELECT ${from(forms).max("id")}, ${from(forms).exists()}`.toSQL(),
    ).toMatchObject({
      text: `SELECT (${getDefinition("form_cte", "form_2", "$1")} SELECT max("form"."id") AS "max" FROM "form_cte" AS "form"), EXISTS (${getDefinition("form_cte_2", "form_4", "$2")} SELECT FROM "form_cte_2" AS "form_3")`,
      parameters: ["Quiz", "Quiz"],
    })
    expect(
      compile(
        boundDb.$query`SELECT 1 WHERE ${joinSql([sql`1 IN ${from(forms).pluck("id")}`], sql` AND `)} AND ${param(t.integer, 1).in(from(forms).pluck("id"))}`,
      ),
    ).toBe(
      `SELECT 1 WHERE 1 IN (${getDefinition("form_cte", "form_2", "$1")} SELECT "form"."id" AS "id" FROM "form_cte" AS "form") AND ($2::integer IN (${getDefinition("form_cte_2", "form_4", "$3")} SELECT "form_3"."id" AS "id" FROM "form_cte_2" AS "form_3"))`,
    )
  })

  it("in a query leaves WITH to the start of that query", () => {
    const { text } = from(forms)
      .where(row => sql`${row.id} = ANY ${from(forms).pluck("id")}`)
      .select("id")
      .toSQL()

    expect(text).toBe(
      `${getDefinition("form_cte", "form_2", "$1")} SELECT "form"."id" AS "id" FROM "form_cte" AS "form" WHERE "form"."id" = ANY (SELECT "form_3"."id" AS "id" FROM "form_cte" AS "form_3")`,
    )
  })

  it("around a query gives its aliases to the definitions", () => {
    const f = aliasOf(boundDb.form, "f")
    const sent = cte(
      boundDb.submission.where(submission => submission.formId.eq(f.id)).select("id"),
    )

    expect(compile(boundDb.$query`SELECT FROM ${f} WHERE ${from(sent).exists()}`)).toBe(
      'SELECT FROM "form" AS "f" WHERE EXISTS (WITH "submission_cte" AS (SELECT "submission_2"."id" AS "id" FROM "submission" AS "submission_2" WHERE "submission_2"."form_id" = "f"."id") SELECT FROM "submission_cte" AS "submission")',
    )
  })

  it("counts the parameters that the clauses of a union copy in each definition", () => {
    const ids = Array.from({ length: 3000 }, (_, id) => id)
    const forms = boundDb.form.select("id")
    const page = cte(
      unionAll(forms, forms, forms)
        .where(row => row.id.in(ids))
        .orderBy("id")
        .limit(3),
    )
    const { parameters } =
      boundDb.$query`SELECT ${from(page).count()}, ${from(page).count()}`.toSQL()

    // The first definition has three copies of the filter, and the copies of the second would exceed `maxCopiedParameters`.
    expect(parameters).toHaveLength(3 * 3001 + 1 + 3001)
  })
})

describe("a row lock", () => {
  it("is rejected on the query of cte and on a query over its rows, but not in a field", () => {
    expect(getThrownError(() => cte(schema.form.select("id").forUpdate()))).toEqual(
      new Error("cte does not take a query with a row lock"),
    )
    expect(getThrownError(() => from(selectBest()).forUpdate())).toEqual(
      new Error(
        "forUpdate cannot be used on the rows of another query; lock the rows of a table instead",
      ),
    )
    const locked = cte(
      boundDb.form.select(form => ({
        id: boundDb.submission
          .where(submission => submission.formId.eq(form.id))
          .take()
          .forUpdate()
          .get("id")
          .expr(),
      })),
    )
    expect(
      compileStatement(
        lowerStatement(from(locked).select("id").node, undefined, boundDb),
        {},
        undefined,
        boundDb,
      ).locksRows,
    ).toBe(true)
  })
})

describe("cte rejects", () => {
  it("a query that reads a column of a query around it, also through other rows and in a join", () => {
    const error = new Error(
      'The query of cte cannot read column "id" of table "form", which is of a query around it; pass the query to from instead of cte',
    )
    for (const query of [
      schema.form.select(form => ({
        total: from(cte(form.submissions.select("id"))).count(),
      })),
      schema.form.select(form => ({
        total: from(cte(from(cte(form.submissions.select("id"))).select("id"))).count(),
      })),
      schema.form.join(form => ({ sent: cte(form.submissions.select("id")) })).select("id"),
      // A page reads the row from a derived source.
      schema.form.offset(1).select(form => ({
        ids: from(cte(form.submissions.select("id"))).select("id"),
      })),
    ]) {
      expect(getThrownError(() => query.toSQL())).toEqual(error)
    }
  })

  it("an occurrence of a table that a query around a read has too, also a later read and through other rows", () => {
    const submissions = schema.submission
    const error = new Error(
      'An occurrence of table "submission" appears where it is already visible, so its column references would be ambiguous',
    )
    const rows = cte(submissions.select("id"))
    const rowsOfRows = cte(from(rows).select("id"))
    for (const query of [
      submissions.select(row => ({
        total: from(
          cte(submissions.where(other => other.formId.eq(row.formId)).select("id")),
        ).count(),
      })),
      // The select list, which the compiler writes first, defines the rows where no submission is visible.
      schema.form
        .select(() => ({
          total: from(rows).count(),
        }))
        .where(() => submissions.where(() => from(rows).exists()).exists()),
      schema.form
        .select(() => ({
          total: from(rowsOfRows).count(),
        }))
        .where(() => submissions.where(() => from(rowsOfRows).exists()).exists()),
      submissions.select(() => ({
        total: from(rowsOfRows).count(),
      })),
      submissions.join(() => ({ rows: from(rows) }), TRUE).select("id"),
    ]) {
      expect(getThrownError(() => query.toSQL())).toEqual(error)
    }
    // As a subquery does, the rows of a join without a callback see no source of the query.
    expect(() => submissions.join({ rows }, TRUE).select("id").toSQL()).not.toThrow()
  })

  it("a query without records of selected values", () => {
    const getCteError = (query: unknown) => getThrownError(() => cte(query as never))

    expect(getCteError(schema.form)).toEqual(
      new TypeError(
        'cte takes a query with selected fields; select them, such as with select("id")',
      ),
    )
    expect(getCteError(schema.form.select("id").map(row => row))).toEqual(
      new TypeError("cte does not take a query with map; call map on the new query instead"),
    )
    expect(
      getCteError(
        schema.form.select(() => ({
          kind: fixed("form"),
        })),
      ),
    ).toEqual(
      new TypeError(
        'Field "kind" of the query passed to cte is fixed; select it in the new query instead',
      ),
    )
    expect(
      getCteError(
        schema.form.select(form => ({
          sent: form.submissions.select("id"),
        })),
      ),
    ).toEqual(
      new TypeError(
        'Field "sent" of the query passed to cte holds nested rows; join their table, or select them in the new query instead',
      ),
    )
    expect(
      getCteError(
        unionAll(
          schema.form.select("id", () => ({ kind: fixed("form") })),
          schema.submission.select("id"),
        ),
      ),
    ).toEqual(
      new TypeError(
        'cte cannot read the selected field "kind", which is not a common column of the queries of unionAll; select only their columns, such as with clearSelect().select("id")',
      ),
    )
    expect(getCteError(form)).toEqual(
      new TypeError("cte requires a select query from the same copy of kern-orm"),
    )
  })

  it("a query of another Db or of relations and tables outside its schema, when a Db reads the rows", () => {
    const forms = cte(boundDb.form.select("id"))
    const otherDb = bindSchema(schema, createDatabase({ driver }))
    const reducedDb = bindSchema(defineSchema({ form }), createDatabase({ driver }))
    const readForms = (db: { form: typeof boundDb.form }) =>
      db.form.where(form => form.id.in(from(forms).pluck("id"))).select("id")

    expect(from(forms).db).toBe(boundDb)
    expect(() => readForms(boundDb).toSQL()).not.toThrow()
    expect(() => readForms(otherDb).toSQL()).toThrow("is bound to another Db")
    expect(() => reducedDb.$compile(from(selectBest()).select("id") as never)).toThrow(
      'Table "submission" is not part of the schema',
    )
    const withSubmissions = cte(
      schema.form.select(form => ({
        total: form.submissions.count(),
      })),
    )
    expect(() => reducedDb.$compile(from(withSubmissions).select("total") as never)).toThrow(
      'Relation "form.submissions" is not part of the schema',
    )
  })
})

describePostgres("in PostgreSQL", ({ database, useTestFixture, wrapTest }) => {
  const formCte = declareTable("form_cte", {
    id: t.integer.primaryKey(),
  })
  const reviewer = declareTable("reviewer", {
    id: t.integer.primaryKey(),
    formId: t.integer.nullable().columnName("form_id"),
    person: t.text.nullable(),
    team: t.text.nullable(),
  })
  const member = declareTable("member", {
    id: t.integer.primaryKey(),
    team: t.text,
    person: t.text,
  })
  const db = bindSchema(
    defineSchema({ form, submission, formCte, reviewer, member }).$relations(relations),
    database,
  )
  const testInTransaction = wrapTest(it)
  useTestFixture(() =>
    database.script(`
      CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE form_cte (id integer PRIMARY KEY);
      CREATE TABLE submission (id integer PRIMARY KEY, form_id integer NOT NULL, score integer NOT NULL);
      CREATE TABLE reviewer (id integer PRIMARY KEY, form_id integer, person text, team text);
      CREATE TABLE member (id integer PRIMARY KEY, team text NOT NULL, person text NOT NULL);
      INSERT INTO form VALUES (1, 'Survey'), (2, 'Quiz'), (3, 'Empty');
      INSERT INTO form_cte VALUES (3);
      INSERT INTO submission VALUES (1, 1, 5), (2, 1, 8), (3, 1, 1), (4, 2, 7), (5, 2, 9);
      INSERT INTO reviewer VALUES (1, NULL, 'Ann', NULL), (2, NULL, NULL, 'core'), (3, 1, 'Ann', NULL), (4, 1, 'Bob', NULL), (5, 2, NULL, 'extra');
      INSERT INTO member VALUES (1, 'core', 'Ann'), (2, 'core', 'Cid'), (3, 'extra', 'Abe'), (4, 'extra', 'Cid'), (5, 'extra', 'Dan');
    `),
  )

  const selectTotals = () =>
    cte(
      db.submission.groupBy("formId").select("formId", submission => ({
        total: count(),
        best: max(submission.score),
      })),
    )

  testInTransaction("gives the same rows to every read of a statement", async () => {
    const totals = selectTotals()
    const best = cte(
      from(totals)
        .where(row => row.best.eq(from(totals).max("best")))
        .select("formId", "best"),
    )

    expect(await from(best).select("*")).toEqual([{ formId: 2, best: 9 }])
    expect(
      await db.form
        .leftJoin({ totals }, form => form.$joined.totals.formId.eq(form.id))
        .orderBy("id")
        .select("name", form => ({
          total: form.$joined.totals.total,
          isBest: from(best).where({ formId: form.id }).exists(),
          better: from(totals)
            .where(row => row.best.gt(form.$joined.totals.best))
            .select("formId", "best"),
        })),
    ).toEqual([
      { name: "Survey", total: 3, isBest: false, better: [{ formId: 2, best: 9 }] },
      { name: "Quiz", total: 2, isBest: true, better: [] },
      { name: "Empty", total: null, isBest: false, better: [] },
    ])

    const random = cte(
      db.form.select("id", () => ({
        value: sql(t.doublePrecision)`random()`,
      })),
      { materialized: true },
    )
    expect(
      await from(random)
        .join({ same: random }, row => row.$joined.same.value.eq(row.value))
        .count(),
    ).toBe(3)
  })

  testInTransaction("ranks the reviewers of each form, assigned alone or by a team", async () => {
    const forms = cte(db.form.where(form => form.id.in([1, 2])).select("id"))
    // A reviewer is a person or a team, of one form or of every form.
    const reviewers = cte(
      unionAll(
        db.reviewer.where({ formId: null }).select("formId", "person", "team"),
        from(forms)
          .join({ reviewer: db.reviewer }, form => form.$joined.reviewer.formId.eq(form.id))
          .select(({ $joined: { reviewer } }) => ({
            formId: reviewer.formId,
            person: reviewer.person,
            team: reviewer.team,
          })),
      ),
    )
    const people = cte(
      unionAll(
        from(reviewers)
          .where(row => not(row.person.isNull()))
          .select("formId", "person"),
        from(reviewers)
          .join({ member: db.member }, row => row.$joined.member.team.eq(row.team))
          .select("formId", row => ({
            person: row.$joined.member.person,
          })),
      ).distinct(),
    )
    const withoutRepeated = cte(
      from(people)
        .where(row =>
          or(
            row.formId.isNull(),
            not(
              from(people)
                .where(other => and(other.formId.isNull(), other.person.eq(row.person)))
                .exists(),
            ),
          ),
        )
        .select("formId", "person"),
    )
    const ranked = from(withoutRepeated)
      .join({ form: forms }, row => or(row.formId.isNull(), row.formId.eq(row.$joined.form.id)))
      .select("person", row => ({
        formId: row.$joined.form.id,
        position: sql(
          t.integer,
        )`row_number() OVER (PARTITION BY ${row.$joined.form.id} ORDER BY ${row.person})`,
        total: sql(t.integer)`count(*) OVER (PARTITION BY ${row.$joined.form.id})`,
      }))

    expect(
      await from(ranked)
        .where(row => row.position.lte(2))
        .orderBy("formId", "position")
        .select("formId", "person", "total"),
    ).toEqual([
      { formId: 1, person: "Ann", total: 3 },
      { formId: 1, person: "Bob", total: 3 },
      { formId: 2, person: "Abe", total: 4 },
      { formId: 2, person: "Ann", total: 4 },
    ])
  })

  testInTransaction("reads tables with the name that a definition would have", async () => {
    const forms = cte(db.form.select("id"))

    expect(
      await from(forms)
        .where(row => row.id.in(db.formCte.pluck("id")))
        .pluck("id"),
    ).toEqual([3])
    expect(
      await from(cte(db.form.select("id")))
        .where(row => sql`${row.id} IN (SELECT id FROM ${db.formCte})`)
        .pluck("id"),
    ).toEqual([3])
  })

  testInTransaction("reads the rows in updates, conflict handling, and deletes", async () => {
    const totals = selectTotals()
    const names = from(totals).where({ total: 2 }).pluck("formId")

    expect(
      await db.form
        .where(form => form.id.in(names))
        .update({ name: sql`'Best ' || ${from(totals).max("best")}` })
        .select("id", "name"),
    ).toEqual([{ id: 2, name: "Best 9" }])
    await db.form
      .insert({ id: 1, name: "New" })
      .onConflict("id")
      .update((_, excluded) => ({
        name: sql`${excluded.name} || ${from(totals).count()}`,
      }))
    expect(await db.form.find(1).get("name")).toBe("New2")
    await db.form.where(form => form.id.in(from(totals).pluck("formId"))).delete()
    expect(await db.form.pluck("id")).toEqual([3])
  })

  testInTransaction("reads the rows in SQL text, also after a WITH of the text", async () => {
    const totals = selectTotals()
    const f = aliasOf(db.form, "f")
    const sent = cte(db.submission.where(submission => submission.formId.eq(f.id)).select("id"))

    expect(
      await db.$query`WITH x AS (SELECT 2 AS id) SELECT x.id FROM x JOIN ${from(totals).select("formId")} AS s ON s."formId" = x.id`.pluck(
        t.integer,
      ),
    ).toEqual([2])
    // The definition stands outside the fragment that reads the rows, so its `f` is that of the text around the query rather than that of the fragment, the form without submissions.
    const hasSent = db.form
      .where(() => sql`EXISTS (SELECT FROM ${f} WHERE ${f.id} = 3 AND ${from(sent).exists()})`)
      .exists()
    expect(
      await db.$query`SELECT ${hasSent} AS sent FROM ${f} ORDER BY ${f.id}`.pluck(t.boolean),
    ).toEqual([true, true, false])
  })

  testInTransaction("computes once the rows that nested queries read", async () => {
    const totals = selectTotals()
    const query = db.form.select("id", form => ({
      total: from(totals).where({ formId: form.id }).get("total"),
      others: from(totals)
        .where(row => row.formId.ne(form.id))
        .select("best"),
    }))
    const explained = await explainStatement(database, db.$compile(query), { plan: "custom" })

    expect(
      explained
        .findNodes(node => node["Relation Name"] === "submission")
        .map(node => node["Actual Loops"]),
    ).toEqual([1])
  })
})
