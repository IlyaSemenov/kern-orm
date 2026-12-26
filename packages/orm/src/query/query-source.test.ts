import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { avg, count, max, sum } from "../expression/aggregates"
import { TRUE } from "../expression/constants"
import type { Expression } from "../expression/expression"
import { param, sql } from "../expression/sql"
import { many } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { aliasOf } from "./alias-of"
import { columnsOf } from "./columns-of"
import { toSortKeyValues, withSortKeyText } from "./derived/sort-key-text"
import { fixed } from "./fixed"
import { matches } from "./matches"
import { asc, desc } from "./order"
import { from } from "./select"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
  note: t.text.nullable().transformWithNull({ decodeNull: () => "None" }),
})

const submission = declareTable("submission", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  score: t.integer,
  grade: t.integer.nullable(),
  sentAt: t.timestamptz.columnName("sent_at"),
})

const schema = defineSchema({ form, submission }).$relations({
  form: {
    submissions: many(submission, { from: "id", to: "formId" }),
  },
})

const compile = (query: { toSQL(): { text: string } }) => query.toSQL().text

const totals = schema.submission.groupBy("formId").select("formId", submission => ({
  total: count(),
  best: max(submission.score),
}))

describe("the SQL of a query over the rows of another query", () => {
  it("reads the rows from a subquery, whose columns are the selected fields", () => {
    const top = schema.submission
      .where({ formId: 1 })
      .orderBy({ score: "desc" })
      .limit(10)
      .select("id", submission => ({
        next: submission.score.add(1),
      }))

    expect(
      from(top)
        .where(row => row.next.gt(4))
        .orderBy("next")
        .select("id", "next")
        .toSQL(),
    ).toMatchObject({
      text: `SELECT "submission"."id" AS "id", "submission"."next" AS "next" FROM (SELECT "submission_2"."id" AS "id", "submission_2"."score" + $1 AS "next", "submission_2"."score" AS "$order1" FROM "submission" AS "submission_2" WHERE "submission_2"."form_id" = $2 ORDER BY 3 DESC LIMIT $3) AS "submission" WHERE "submission"."next" > $4 ORDER BY 2`,
      parameters: ["1", "1", "10", "4"],
    })
  })

  it("filters, aggregates, and tests the existence of the rows of groups", () => {
    const rows = `FROM (SELECT "submission_2"."form_id" AS "formId", count(*) AS "total", max("submission_2"."score") AS "best" FROM "submission" AS "submission_2" GROUP BY 1) AS "submission"`

    expect(
      compile(
        from(totals)
          .where(row => row.total.gt(1))
          .select("*"),
      ),
    ).toBe(
      `SELECT "submission"."formId" AS "formId", "submission"."total" AS "total", "submission"."best" AS "best" ${rows} WHERE "submission"."total" > $1`,
    )
    expect(compile(from(totals).max("total"))).toBe(
      `SELECT max("submission"."total") AS "max" ${rows}`,
    )
    expect(compile(from(totals).where({ best: 3 }).exists())).toBe(
      `SELECT EXISTS (SELECT ${rows} WHERE "submission"."best" = $1) AS "exists"`,
    )
    expect(compile(from(totals).orderBy("total").distinctOn("total").count())).toBe(
      `SELECT count(*) AS "count" FROM (SELECT DISTINCT ON (1) "submission"."total" AS "$key1" ${rows}) AS "subquery"`,
    )
  })

  it("nests to any depth", () => {
    const named = from(schema.form.limit(3).select("id", "name")).where({ name: "Quiz" })

    expect(compile(from(named.select("id")).count())).toBe(
      `SELECT count(*) AS "count" FROM (SELECT "form_2"."id" AS "id" FROM (SELECT "form_3"."id" AS "id", "form_3"."name" AS "name" FROM "form" AS "form_3" LIMIT $1) AS "form_2" WHERE "form_2"."name" = $2) AS "form"`,
    )
  })

  it("sorts the source by a column only with its limit, offset, or distinctOn", () => {
    const ordered = schema.form.orderBy("name").select("id")
    const getSource = (query: { toSQL(): { text: string } }) =>
      compile(query).replace(/^.*? FROM /, "")

    expect(getSource(from(ordered).select("id"))).toBe(
      `(SELECT "form_2"."id" AS "id" FROM "form" AS "form_2") AS "form"`,
    )
    for (const [query, clause] of [
      [from(ordered.limit(2)), "LIMIT $1"],
      [from(ordered.offset(2)), "OFFSET $1"],
      [from(ordered.take()), "LIMIT 1"],
      [from(ordered.take().optional()), "LIMIT 1"],
    ] as const) {
      expect(getSource(query.select("id"))).toBe(
        `(SELECT "form_2"."id" AS "id", "form_2"."name" AS "$order1" FROM "form" AS "form_2" ORDER BY 2 ${clause}) AS "form"`,
      )
    }
    expect(getSource(from(ordered.distinctOn("name")).select("id"))).toBe(
      `(SELECT DISTINCT ON (2) "form_2"."id" AS "id", "form_2"."name" AS "$order1" FROM "form" AS "form_2" ORDER BY 2) AS "form"`,
    )
  })

  it("keeps a sort key that may aggregate the rows of the source or of an enclosing query", () => {
    const rows = schema.submission.select(() => ({
      kind: sql(t.text)`'all'::text`,
    }))

    for (const query of [
      from(rows.orderBy(submission => max(submission.score))),
      from(rows.orderBy(() => sql(t.integer)`count(*)`)),
      from(rows.orderBy(() => schema.form.count())),
    ]) {
      expect(compile(query.select("kind"))).toEndWith(` ORDER BY 2) AS "submission"`)
    }
    expect(
      compile(from(rows.orderBy(submission => submission.score.add(1))).select("kind")),
    ).not.toContain("ORDER BY")
  })

  it("evaluates the nested queries of a page only for its rows", () => {
    const page = from(schema.form.limit(4).select("id", "name"))
      .orderBy("id")
      .offset(1)
      .select(form => ({
        submissionIds: schema.submission
          .where(submission => submission.formId.eq(form.id))
          .orderBy("id")
          .pluck("id"),
      }))

    expect(compile(page)).toEndWith(
      ` FROM (SELECT "form_2"."id" AS "id" FROM (SELECT "form_3"."id" AS "id", "form_3"."name" AS "name" FROM "form" AS "form_3" LIMIT $1) AS "form_2" ORDER BY 1 OFFSET $2) AS "form" ORDER BY "form"."id"`,
    )
  })

  it("nests in a field, correlated with the row of its parent", () => {
    const query = schema.form.select("id", form => ({
      topScoreSum: from(form.submissions.orderBy({ score: "desc" }).limit(2).select("score")).sum(
        "score",
      ),
    }))

    expect(compile(query)).toBe(
      `SELECT "form"."id" AS "id", (SELECT sum("submission"."score") AS "sum" FROM (SELECT "submission_2"."score" AS "score" FROM "submission" AS "submission_2" WHERE "submission_2"."form_id" = "form"."id" ORDER BY 1 DESC LIMIT $1) AS "submission") AS "topScoreSum" FROM "form" AS "form"`,
    )
  })

  it("packs nested rows of table columns over the source, and evaluates another expression once", () => {
    const scores = schema.submission.select("score")
    const nextScores = schema.submission.select(submission => ({
      score: submission.score.add(1),
    }))
    const query = schema.form.select(() => ({
      scores: from(from(scores).select("score")).select("score"),
      nextScores: from(from(nextScores).select("score")).select("score"),
      joined: schema.form.join({ next: from(nextScores) }, TRUE).select(form => ({
        score: form.$joined.next.score,
      })),
    }))
    const { text } = query.toSQL()

    expect(text).toContain(
      `FROM (SELECT "submission_2"."score" AS "score" FROM (SELECT "submission_3"."score" AS "score" FROM "submission" AS "submission_3") AS "submission_2") AS "submission") AS "scores"`,
    )
    // PostgreSQL would merge a source without `OFFSET 0` and evaluate the expression at each reference.
    expect(text).toContain(
      `"submission_6"."score" + $1 AS "score" FROM "submission" AS "submission_6") AS "submission_5") AS "submission_4" OFFSET 0) AS "subquery") AS "nextScores"`,
    )
    expect(text).toEndWith(`ON TRUE OFFSET 0) AS "subquery_2") AS "joined" FROM "form" AS "form"`)
  })

  it("becomes its statement in SQL text, rather than the name of a table", () => {
    expect(
      compile(schema.form.where(() => sql(t.boolean)`EXISTS ${from(schema.form.select("id"))}`)),
    ).toBe(
      `SELECT FROM "form" AS "form" WHERE EXISTS (SELECT FROM (SELECT "form_3"."id" AS "id" FROM "form" AS "form_3") AS "form_2")`,
    )
  })
})

describe("the SQL of a join of the rows of a query", () => {
  const joined = schema.form.leftJoin({ totals: from(totals) }, form =>
    form.$joined.totals.formId.eq(form.id),
  )
  const join = `LEFT JOIN (SELECT "submission_2"."form_id" AS "formId", count(*) AS "total", max("submission_2"."score") AS "best" FROM "submission" AS "submission_2" GROUP BY 1) AS "submission" ON "submission"."formId" = "form"."id"`

  it("joins a subquery, whose columns the callbacks receive as $joined", () => {
    expect(
      compile(
        joined
          .where(form => matches(form.$joined.totals, { best: 3 }))
          .select("id", form => ({
            total: form.$joined.totals.total,
          })),
      ),
    ).toBe(
      `SELECT "form"."id" AS "id", "submission"."total" AS "total" FROM "form" AS "form" ${join} WHERE "submission"."best" = $1`,
    )
  })

  it("reads the joined rows in aggregates, exists, and distinctOn", () => {
    const text = `FROM "form" AS "form" ${join}`

    expect(compile(joined.sum(form => form.$joined.totals.total))).toBe(
      `SELECT sum("submission"."total") AS "sum" ${text}`,
    )
    expect(compile(joined.exists())).toBe(`SELECT EXISTS (SELECT ${text}) AS "exists"`)
    expect(compile(joined.distinctOn(form => form.$joined.totals.best).count())).toBe(
      `SELECT count(*) AS "count" FROM (SELECT DISTINCT ON (1) "submission"."best" AS "$key1" ${text}) AS "subquery"`,
    )
  })

  it("keeps the page on the table when a nested query reads the joined rows", () => {
    const page = joined
      .orderBy("id")
      .offset(1)
      .select(form => ({
        submissionIds: schema.submission
          .where(submission => submission.score.eq(form.$joined.totals.best))
          .orderBy("id")
          .pluck("id"),
      }))

    expect(compile(page)).toEndWith(
      `FROM "form" AS "form" ${join.replaceAll("submission_2", "submission_3")} ORDER BY "form"."id" OFFSET $1`,
    )
  })

  it("joins the rows of one query several times, also to a query over them", () => {
    const rows = from(schema.submission.select("id", "score"))

    expect(
      compile(
        rows
          .join({ other: rows }, row => row.$joined.other.score.eq(row.score))
          .select("id", row => ({
            otherId: row.$joined.other.id,
          })),
      ),
    ).toBe(
      `SELECT "submission"."id" AS "id", "submission_2"."id" AS "otherId" FROM (SELECT "submission_3"."id" AS "id", "submission_3"."score" AS "score" FROM "submission" AS "submission_3") AS "submission" JOIN (SELECT "submission_4"."id" AS "id", "submission_4"."score" AS "score" FROM "submission" AS "submission_4") AS "submission_2" ON "submission_2"."score" = "submission"."score"`,
    )
  })

  it("locks only the rows of the table of the query", () => {
    expect(compile(joined.forUpdate().select("id"))).toEndWith(` FOR UPDATE OF "form"`)
  })
})

describe("after and before over the rows of a query", () => {
  const rows = from(
    schema.submission
      .leftJoin({ form: schema.form }, submission =>
        submission.$joined.form.id.eq(submission.formId),
      )
      .select("id", "grade", submission => ({
        formId: submission.$joined.form.id,
        next: submission.score.add(1),
        forms: schema.form.count(),
      })),
  )
  const getCondition = (query: { toSQL(): { text: string } }) =>
    compile(query).replace(/^.* AS "submission"(?: WHERE )?|(?: ORDER BY .*)$/g, "")

  it("compare a column that leads to a column of a table that is not nullable, or to a count, as one that is never NULL", () => {
    expect(getCondition(rows.orderBy("forms", "id").after({ forms: 1, id: 2 }).select("id"))).toBe(
      `("submission"."forms", "submission"."id") > ($2, $3)`,
    )
    expect(getCondition(from(rows.select("id")).orderBy("id").before({ id: 2 }).select("id"))).toBe(
      `"submission"."id" < $2`,
    )
  })

  it("compare any other column as one that may be NULL, also one that a left join fills", () => {
    for (const key of ["grade", "formId", "next"] as const) {
      expect(
        getCondition(
          rows
            .orderBy(key)
            .after({ [key]: 2 })
            .select("id"),
        ),
      ).toBe(`"submission"."${key}" > $2 OR "submission"."${key}" IS NOT DISTINCT FROM NULL`)
    }
  })

  it("take NULL for every column, also for one that is never NULL", () => {
    expect(
      getCondition(
        rows
          .orderBy("id")
          .before({ id: null } as never)
          .select("id"),
      ),
    ).toBe(`"submission"."id" IS DISTINCT FROM NULL`)
    expect(
      getCondition(
        rows
          .orderBy(row => [asc(row.id.isNull()), row.id])
          .after({ id: null } as never)
          .select("id"),
      ),
    ).toBe("FALSE")
    expect(getThrownError(() => schema.form.orderBy("id").after({ id: null } as never))).toEqual(
      new TypeError(`after got NULL for column "id" of table "form", which is not nullable`),
    )
  })

  it("take the text of sort columns, from withSortKeyText and through toSortKeyValues, only of columns of tables and counts", () => {
    const sorted = rows.orderBy("grade", "forms", "id")

    expect(
      getCondition(
        sorted.after(toSortKeyValues(sorted, { grade: null, forms: "1", id: "2" })).select("id"),
      ),
    ).toBe(
      `"submission"."grade" IS NOT DISTINCT FROM NULL AND ("submission"."forms", "submission"."id") > (($2::bigint), ($3::integer))`,
    )
    const rejected = `cannot sort by "next": in each query passed to from or unionAll, it must be a column of a table or a count; pass its value to after or before instead`
    expect(getThrownError(() => withSortKeyText(rows.orderBy("next").select("id")))).toEqual(
      new Error(`withSortKeyText ${rejected}`),
    )
    expect(getThrownError(() => toSortKeyValues(rows.orderBy("next"), { next: "3" }))).toEqual(
      new Error(`toSortKeyValues ${rejected}`),
    )
  })
})

describe("another field selected in place of a column of the rows of a query", () => {
  const query = from(schema.submission.select("id", "score")).select(row => ({
    score: row.id.mul(-1),
  }))
  const keyError = new Error(
    'orderBy cannot use "score": the query has selected another field in place of the one with this key; select the new field under another key',
  )

  it("sorts by either of them in a callback, and rejects the key, also of a column that types do not see", () => {
    expect(compile(query.orderBy(row => row.score))).toEndWith(` ORDER BY "submission"."score"`)
    expect(compile(query.orderBy((_, row) => row.score))).toEndWith(" ORDER BY 1")
    expect(getThrownError(() => query.orderBy("score"))).toEqual(keyError)

    const sortByField = (withScore: boolean) =>
      from(withScore ? schema.submission.select("id", "score") : schema.submission.select("id"))
        .select(row => ({
          score: row.id,
        }))
        .orderBy("score")
    expect(compile(sortByField(false).after({ score: 1 }))).toEndWith(
      ` WHERE "submission"."id" > $1 ORDER BY 1`,
    )
    expect(getThrownError(() => sortByField(true))).toEqual(keyError)
  })

  it("rejects a value of after and before under the key, except an expression for the column", () => {
    const byColumn = query.orderBy(row => row.score)
    const byField = query.orderBy((_, row) => row.score)

    for (const method of ["after", "before"] as const) {
      byColumn[method]({ score: param(t.integer, 1) })
      expect(getThrownError(() => byColumn[method]({ score: 1 }))).toEqual(
        new Error(
          `${method} cannot tell which "score" the value is for: the column that the query sorts by or the field selected in its place; select the field under another key`,
        ),
      )
      expect(getThrownError(() => byField[method]({ score: 1 }))).toEqual(
        new Error(
          `${method} cannot read the value of sort key 1 of the query from the selected field "score", since query "submission" has a column of this key; select the value under another key`,
        ),
      )
    }
  })

  it("takes the key of a column selected as it is", () => {
    for (const selected of [
      from(schema.submission.select("id", "score")).select("*"),
      query.select("score"),
    ]) {
      expect(compile(selected.orderBy("score").after({ score: 1 }))).toContain(
        ` WHERE "submission"."score" > $1 ORDER BY `,
      )
    }
  })
})

describe("a source of a query", () => {
  it("runs on the Db of its query, which must have the tables and the relations that it reads", async () => {
    const createDb = () => bindSchema(schema, createDatabase(createRecordingDriver()))
    const db = createDb()
    const other = createDb()
    const rows = from(db.form.select("id"))
    const withoutRelations = bindSchema(
      defineSchema({ form, submission }),
      createDatabase(createRecordingDriver()),
    )
    const withoutForm = bindSchema(
      defineSchema({ submission }),
      createDatabase(createRecordingDriver()),
    )
    const counted = from(
      schema.form.select(form => ({
        total: form.submissions.count(),
      })),
    )

    await rows
    expect(rows.db).toBe(db)
    expect(from(schema.form.select("id")).db).toBeUndefined()
    expect(getThrownError(() => other.$compile(rows))).toEqual(
      new Error("Cannot run a query bound to another Db"),
    )
    expect(
      getThrownError(() =>
        other.$compile(
          schema.submission.join({ rows }, submission =>
            submission.$joined.rows.id.eq(submission.formId),
          ),
        ),
      ),
    ).toEqual(new Error("A joined source is bound to another Db"))
    expect(
      getThrownError(() => withoutRelations.$compile(counted.select("total") as never)),
    ).toEqual(new Error(`Relation "form.submissions" is not part of the schema`))
    expect(
      getThrownError(() => withoutForm.$compile(from(schema.form.select("id")) as never)),
    ).toEqual(new Error(`Table "form" is not part of the schema`))
  })

  it("takes no write, row lock, key, or name of a table", () => {
    const rows = from(schema.form.select("id", "name"))

    for (const method of ["insert", "update", "upsert"] as const) {
      expect(getThrownError(() => (rows as any)[method]({ name: "Quiz" }))).toEqual(
        new Error(`${method} cannot write to the rows of another query`),
      )
    }
    expect(getThrownError(() => (rows.where({ id: 1 }) as any).delete())).toEqual(
      new Error("delete cannot write to the rows of another query"),
    )
    expect(getThrownError(() => (rows as any).find(1))).toEqual(
      new Error("find requires a primary key; use where to filter the rows of another query"),
    )
    for (const method of ["forUpdate", "forNoKeyUpdate", "forShare", "forKeyShare"] as const) {
      expect(getThrownError(() => rows[method]())).toEqual(
        new Error(
          `${method} cannot be used on the rows of another query; lock the rows of a table instead`,
        ),
      )
    }
    const rejected =
      "takes a table, such as db.form, not a query of its records; pass the table and keep the conditions of the query in the statement"
    expect(getThrownError(() => aliasOf(rows as never, "f"))).toEqual(
      new TypeError(`aliasOf ${rejected}`),
    )
    expect(getThrownError(() => columnsOf(rows as never, "*"))).toEqual(
      new TypeError(`columnsOf ${rejected}`),
    )
    expect(getThrownError(() => from(rows.table as never))).toEqual(
      new TypeError(
        "from takes the declaration of a table or view, a query of selected fields, or a result of cte",
      ),
    )
    expect(getThrownError(() => defineSchema({ rows: rows.table } as never))).toEqual(
      new TypeError(`Key "rows" refers to neither a table or view nor a sequence`),
    )
  })
})

describe("from rejects", () => {
  const getFromError = (query: unknown) => getThrownError(() => from(query as never))

  it("a query without fields, whose rows have no columns", () => {
    const error = new TypeError(
      'from takes a query with selected fields; select them, such as with select("id")',
    )

    expect(getFromError(schema.form)).toEqual(error)
    expect(getFromError(schema.form.where({ id: 1 }))).toEqual(error)
  })

  it("a query of values, an aggregate, or exists", () => {
    const error = new TypeError(
      "from takes a query of records, not of values; select the value as a field, such as select(() => ({ count: count() }))",
    )

    for (const query of [
      schema.form.pluck("id"),
      schema.form.get("id"),
      schema.form.count(),
      schema.form.exists(),
    ]) {
      expect(getFromError(query)).toEqual(error)
    }
  })

  it("a query converted in code, or with a row lock", () => {
    const rows = schema.form.select("id")

    expect(getFromError(rows.map(row => row))).toEqual(
      new TypeError("from does not take a query with map; call map on the new query instead"),
    )
    expect(getFromError(rows.transform(rows => rows))).toEqual(
      new TypeError(
        "from takes the declaration of a table or view, a query of selected fields, or a result of cte",
      ),
    )
    for (const method of ["forUpdate", "forNoKeyUpdate", "forShare", "forKeyShare"] as const) {
      expect(getFromError(rows[method]())).toEqual(
        new Error("from does not take a query with a row lock"),
      )
    }
  })

  it("a field without a value of a column", () => {
    const getFieldError = (selection: Parameters<typeof schema.form.select>[0]) =>
      getFromError(schema.form.select(selection as never))

    expect(getFieldError((() => ({ kind: fixed("form") })) as never)).toEqual(
      new TypeError(
        `Field "kind" of the query passed to from is fixed; select it in the new query instead`,
      ),
    )
    expect(
      getFromError(
        schema.form.select(form => ({
          scores: form.submissions.pluck("score"),
        })),
      ),
    ).toEqual(
      new TypeError(
        `Field "scores" of the query passed to from holds nested rows; join their table, or select them in the new query instead`,
      ),
    )
    expect(
      getFromError(
        schema.form.select(form => ({
          score: form.submissions.get("score").optional(),
        })),
      ),
    ).toEqual(
      new TypeError(
        `Field "score" of the query passed to from is a query of get; add expr() to it`,
      ),
    )
    expect(
      getFromError(
        schema.form.select(form => ({
          $id: form.id,
        })),
      ),
    ).toEqual(new Error(`Field "$id" of the query passed to from must not start with "$"`))
  })
})

describePostgres("in PostgreSQL", ({ database, useTestFixture, wrapTest }) => {
  const db = bindSchema(schema, database)
  const testInTransaction = wrapTest(it)
  // A form without submissions, and a submission of a missing form.
  useTestFixture(() =>
    database.script(`
      CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL, note text);
      CREATE TABLE submission (id integer PRIMARY KEY, form_id integer NOT NULL, score integer NOT NULL, grade integer, sent_at timestamptz NOT NULL);
      INSERT INTO form VALUES (1, 'Survey', 'Yearly'), (2, 'Quiz', NULL), (3, 'Empty', NULL);
      INSERT INTO submission VALUES
        (1, 1, 5, 3, '2025-01-01 10:00Z'),
        (2, 1, 8, NULL, '2025-01-02 10:00Z'),
        (3, 1, 1, 1, '2025-01-03 10:00Z'),
        (4, 2, 7, NULL, '2025-01-04 10:00Z'),
        (5, 9, 2, 3, '2025-01-05 10:00Z');
    `),
  )

  testInTransaction("filters and aggregates the rows of groups", async () => {
    const groups = from(
      db.submission.groupBy("formId").select("formId", submission => ({
        total: count(),
        average: avg(submission.score),
        last: max(submission.sentAt),
      })),
    )

    expect(await groups.where(row => row.total.gt(1)).select("*")).toEqual([
      {
        formId: 1,
        total: 3,
        average: expect.closeTo(14 / 3, 10),
        last: (await db.submission.find(3).select("sentAt")).sentAt,
      },
    ])
    expect(await groups.sum("average")).toBeCloseTo(14 / 3 + 7 + 2, 10)
    expect(await groups.where({ total: 1 }).count()).toBe(2)
    expect(await groups.where({ total: 5 }).exists()).toBe(false)
  })

  testInTransaction(
    "reads the rows that the limit or distinctOn of the source chooses by its order",
    async () => {
      const best = db.submission.orderBy({ score: "desc" }).select("id", "formId", "score")

      expect(await from(best.limit(2)).sum("score")).toBe(15)
      expect(await from(best.limit(2)).orderBy("score").pluck("id")).toEqual([4, 2])
      expect(await from(best.offset(3)).orderBy("id").pluck("id")).toEqual([3, 5])
      expect(await from(best.take()).pluck("id")).toEqual([2])
      expect(await from(best.where({ score: 9 }).take()).pluck("id")).toEqual([])
      expect(
        await from(
          db.submission
            .distinctOn("formId")
            .orderBy(submission => [submission.formId, desc(submission.id)])
            .select("id", "formId"),
        )
          .orderBy("formId")
          .select("*"),
      ).toEqual([
        { id: 3, formId: 1 },
        { id: 4, formId: 2 },
        { id: 5, formId: 9 },
      ])
    },
  )

  testInTransaction("keeps one row of a source whose order aggregates its rows", async () => {
    const rows = db.submission
      .orderBy(() => count())
      .select(() => ({
        kind: sql(t.text)`'all'::text`,
      }))

    expect(await from(rows).pluck("kind")).toEqual((await rows).map(row => row.kind))
  })

  testInTransaction(
    "joins the rows of a query, whose columns are NULL without a match of leftJoin",
    async () => {
      const totals = from(
        db.submission.groupBy("formId").select("formId", submission => ({
          total: count(),
          best: max(submission.score),
        })),
      )

      expect(
        await db.form
          .join({ totals }, form => form.$joined.totals.formId.eq(form.id))
          .orderBy("id")
          .select("name", form => ({
            best: form.$joined.totals.best,
          })),
      ).toEqual([
        { name: "Survey", best: 8 },
        { name: "Quiz", best: 7 },
      ])
      const left = db.form
        .leftJoin({ totals }, form => form.$joined.totals.formId.eq(form.id))
        .select("id", "note", form => ({
          total: form.$joined.totals.total,
        }))
      expect(await left.orderBy("id")).toEqual([
        { id: 1, note: "Yearly", total: 3 },
        { id: 2, note: "None", total: 1 },
        { id: 3, note: "None", total: null },
      ])
      // The conversions of the columns stay in a query over the joined rows.
      expect(await from(left).where({ total: null }).select("*")).toEqual([
        { id: 3, note: "None", total: null },
      ])
    },
  )

  testInTransaction("nests in the fields of another query, whose rows it reads", async () => {
    expect(
      await db.form.orderBy("id").select("id", form => {
        const best = from(
          form.submissions.orderBy({ score: "desc" }).limit(2).select("id", "score"),
        )
        return {
          total: best.sum("score"),
          best: best.orderBy("score").select("*"),
          next: from(
            form.submissions.select(submission => ({
              score: submission.score.add(1),
            })),
          )
            .orderBy("score")
            .pluck("score"),
        }
      }),
    ).toEqual([
      {
        id: 1,
        total: 13,
        best: [
          { id: 1, score: 5 },
          { id: 2, score: 8 },
        ],
        next: [2, 6, 9],
      },
      { id: 2, total: 7, best: [{ id: 4, score: 7 }], next: [8] },
      { id: 3, total: null, best: [], next: [] },
    ])
  })

  testInTransaction("evaluates the nested queries of a page over its rows", async () => {
    expect(
      await from(db.form.select("id", "name"))
        .orderBy("id")
        .offset(1)
        .select("name", form => ({
          submissionIds: db.submission
            .where(submission => submission.formId.eq(form.id))
            .pluck("id"),
        })),
    ).toEqual([
      { name: "Quiz", submissionIds: [4] },
      { name: "Empty", submissionIds: [] },
    ])
  })

  testInTransaction(
    "aggregates the rows of a query before its offset in a source of a nested query, also of its join",
    async () => {
      const selectFrom = (query: typeof db.form) =>
        query.select(form => ({
          total: from(
            db.submission.where({ id: 1 }).select(() => ({
              total: sum(form.id),
            })),
          ).get("total"),
        }))
      const selectJoin = (query: typeof db.form) =>
        query.select(form => ({
          total: db.submission
            .where({ id: 1 })
            .join(
              {
                sums: from(
                  db.submission.where({ id: 1 }).select(() => ({
                    total: sum(form.id),
                  })),
                ),
              },
              TRUE,
            )
            .get(submission => submission.$joined.sums.total),
        }))

      for (const select of [selectFrom, selectJoin]) {
        expect(await select(db.form.offset(0))).toEqual([{ total: 6 }])
        expect(await select(db.form.offset(1))).toEqual([])
        // An aggregate of no rows still gives a row, so the statement is not skipped.
        expect(await select(db.form.none())).toEqual([{ total: null }])
      }
    },
  )

  testInTransaction(
    "gives the row of a query of none that only the order of a nested source aggregates",
    async () => {
      const submissionById = db.submission.where({ id: 1 }).select("id")

      for (const orderBy of [
        (form: { id: Expression<number> }) => sum(form.id),
        (form: { id: Expression<number> }) => sql(t.integer.nullable())`sum(${form.id})`,
      ]) {
        expect(
          await db.form.none().select(form => ({
            id: from(submissionById.orderBy(() => orderBy(form))).get("id"),
          })),
        ).toEqual([{ id: 1 }])
      }
    },
  )

  testInTransaction(
    "pages in both directions from every row, also by a column that may be NULL",
    async () => {
      const rows = from(
        db.submission
          .leftJoin({ form: db.form }, submission =>
            submission.$joined.form.id.eq(submission.formId),
          )
          .select("id", "grade", submission => ({
            formId: submission.$joined.form.id,
            forms: db.form.count(),
          })),
      )

      for (const query of [
        rows.orderBy("grade", "id"),
        rows.orderBy({ grade: "desc" }, "id"),
        rows.orderBy({ formId: "desc nulls last" }, "id"),
        rows.orderBy(row => [desc(row.formId.isNull()), row.formId, desc(row.id)]),
        rows.orderBy(row => [row.id.isNull(), desc(row.id)]),
        rows.orderBy("forms", "formId", "id"),
      ]) {
        const all = await query.select("*")
        const texts = await withSortKeyText(query.select("id"))
        expect(all).toHaveLength(5)
        for (let index = 0; index < all.length; index++) {
          const row = all[index]!
          const values = toSortKeyValues(query, texts[index]!.sortKeyText)
          const next = all.slice(index + 1).map(({ id }) => id)
          const previous = all.slice(0, index).map(({ id }) => id)
          expect(await query.after(row).pluck("id")).toEqual(next)
          expect(await query.before(row).pluck("id")).toEqual(previous)
          expect(await query.after(values).pluck("id")).toEqual(next)
          expect(await query.before(values).pluck("id")).toEqual(previous)
        }
      }
    },
  )
})
