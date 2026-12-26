import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { count, sum } from "../expression/aggregates"
import { TRUE } from "../expression/constants"
import { and, not, or } from "../expression/predicates"
import { sql } from "../expression/sql"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { ColumnRefs } from "./column-refs"
import { cte } from "./cte"
import { includeDeleted, onlyDeleted } from "./derived/deleted-records"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import { desc } from "./order"
import type { AnySelectQuery } from "./select"
import { from } from "./select"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
  published: t.boolean,
  note: t.text.nullable().transformWithNull({ decodeNull: () => "" }),
})

const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  label: t.text,
  score: t.integer.nullable(),
})

const submission = declareTable(
  "submission",
  {
    id: t.integer.primaryKey(),
    formId: t.integer.columnName("form_id"),
    removedAt: t.timestamptz.nullable().columnName("removed_at"),
  },
  { softDelete: "removedAt" },
)

const tag = declareTable("tag", {
  id: t.integer.primaryKey(),
  name: t.text,
})

const formTag = declareTable("form_tag", {
  formId: t.integer.columnName("form_id"),
  tagId: t.integer.columnName("tag_id"),
  position: t.integer,
})

const settings = declareTable(
  "settings",
  {
    theme: t.text,
  },
  { singleton: true },
)

const schema = defineSchema({ form, field, submission, tag, formTag, settings }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
    tags: many(tag, {
      from: "id",
      through: { table: formTag, from: "formId", to: "tagId" },
      to: "id",
    }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

const inner = schema.field.join({ form: schema.form }, field =>
  field.$joined.form.id.eq(field.formId),
)
const left = schema.field.leftJoin({ form: schema.form }, field =>
  field.$joined.form.id.eq(field.formId),
)

const joinedForm = `JOIN "form" AS "form" ON "form"."id" = "form_field"."form_id"`

/** Returns the SQL of `query` after `FROM`. */
function compileSource(query: AnySelectQuery): string {
  const { text } = query.toSQL()
  return text.slice(text.indexOf(" FROM ") + " FROM ".length)
}

describe("the SQL of a join", () => {
  it("joins the table by the condition, whose columns the later callbacks read under the name of the source", () => {
    const query = inner
      .where(field => field.$joined.form.published)
      .orderBy(field => [field.$joined.form.name, desc(field.id)])
      .select("label", field => ({
        formName: field.$joined.form.name,
      }))

    expect(query.toSQL()).toEqual({
      text: `SELECT "form_field"."label" AS "label", "form"."name" AS "formName" FROM "form_field" AS "form_field" ${joinedForm} WHERE "form"."published" ORDER BY 2, "form_field"."id" DESC`,
      parameters: [],
    })
  })

  it("keeps the rows without a match in a left join", () => {
    expect(compileSource(left)).toBe(`"form_field" AS "form_field" LEFT ${joinedForm}`)
  })

  it("joins several sources, each of which the conditions after it read, and one table several times", () => {
    const query = schema.field
      .join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
      .leftJoin({ next: schema.field }, field =>
        and(
          field.$joined.next.formId.eq(field.$joined.form.id),
          field.$joined.next.score.gt(field.score),
        ),
      )
      .leftJoin({ other: schema.field }, field => field.$joined.other.id.eq(field.$joined.next.id))
      .pluck(field => field.$joined.other.label)

    expect(query.toSQL().text).toBe(
      `SELECT "form_field_3"."label" AS "value" FROM "form_field" AS "form_field" ${joinedForm} LEFT JOIN "form_field" AS "form_field_2" ON "form_field_2"."form_id" = "form"."id" AND "form_field_2"."score" > "form_field"."score" LEFT JOIN "form_field" AS "form_field_3" ON "form_field_3"."id" = "form_field_2"."id"`,
    )
  })

  it("numbers the parameters of the condition between those of the fields and the filters", () => {
    const query = schema.field
      .where({ label: "Email" })
      .join({ form: schema.form }, field =>
        and(field.$joined.form.id.eq(field.formId), field.$joined.form.name.eq("Survey")),
      )
      .pluck(field => field.score.add(1))

    expect(query.toSQL()).toEqual({
      text: `SELECT "form_field"."score" + $1 AS "value" FROM "form_field" AS "form_field" ${joinedForm} AND "form"."name" = $2 WHERE "form_field"."label" = $3`,
      parameters: ["1", "Survey", "Email"],
    })
  })

  it("takes a condition without a callback, matches, SQL text, and queries in the condition", () => {
    expect(compileSource(schema.field.join({ form: schema.form }, TRUE))).toBe(
      '"form_field" AS "form_field" JOIN "form" AS "form" ON TRUE',
    )
    expect(
      compileSource(
        schema.field.join({ form: schema.form }, field =>
          matches(field.$joined.form, { id: field.formId, published: true }),
        ),
      ),
    ).toBe(`"form_field" AS "form_field" ${joinedForm} AND "form"."published" = $1`)
    expect(
      compileSource(
        schema.field.join(
          { form: schema.form },
          field => sql`${field.$joined.form.id} = ${field.formId}`,
        ),
      ),
    ).toBe(`"form_field" AS "form_field" ${joinedForm}`)
    expect(
      compileSource(
        schema.field.leftJoin({ form: schema.form }, field =>
          and(
            field.$joined.form.id.eq(field.formId),
            schema.submission.where({ formId: field.$joined.form.id }).exists(),
            field.form.get("published"),
          ),
        ),
      ),
    ).toBe(
      `"form_field" AS "form_field" LEFT ${joinedForm} AND EXISTS (SELECT FROM "submission" AS "submission" WHERE "submission"."removed_at" IS NULL AND "submission"."form_id" = "form"."id") AND (SELECT "form_2"."published" AS "published" FROM "form" AS "form_2" WHERE "form_2"."id" = "form_field"."form_id")`,
    )
  })

  it("gives the same SQL before and after the limit, the offset, distinctOn, and the filters", () => {
    const fields = schema.field.select("id")
    const query = fields.join({ form: schema.form }, field =>
      field.$joined.form.id.eq(field.formId),
    )

    expect(
      fields
        .where({ label: "Email" })
        .orderBy("formId", "id")
        .distinctOn("formId")
        .limit(2)
        .offset(1)
        .join({ form: schema.form }, field => field.$joined.form.id.eq(field.formId))
        .toSQL(),
    ).toEqual(
      query
        .where({ label: "Email" })
        .orderBy("formId", "id")
        .distinctOn("formId")
        .limit(2)
        .offset(1)
        .toSQL(),
    )
  })

  it("joins a source to a query of a relation, also of one through a table, which keeps $through", () => {
    const query = schema.form.select(form => ({
      fields: form.fields
        .join({ twin: schema.field }, field => field.$joined.twin.label.eq(field.label))
        .pluck(field => field.$joined.twin.id),
      tags: form.tags
        .leftJoin({ other: schema.formTag }, tag =>
          and(
            tag.$joined.other.tagId.eq(tag.id),
            tag.$joined.other.position.gt(tag.$through.position),
          ),
        )
        .pluck(tag => tag.$joined.other.formId),
    }))

    const { text } = query.toSQL()
    expect(text).toContain(
      'FROM "form_field" AS "form_field" JOIN "form_field" AS "form_field_2" ON "form_field_2"."label" = "form_field"."label" WHERE "form_field"."form_id" = "form"."id"',
    )
    expect(text).toContain(
      'FROM "tag" AS "tag" JOIN "form_tag" AS "form_tag" ON "form_tag"."tag_id" = "tag"."id" LEFT JOIN "form_tag" AS "form_tag_2" ON "form_tag_2"."tag_id" = "tag"."id" AND "form_tag_2"."position" > "form_tag"."position" WHERE "form_tag"."form_id" = "form"."id"',
    )
  })

  it("keeps the default scope of the source in the condition, unless the source includes the deleted records", () => {
    const condition = `ON "submission"."form_id" = "form"."id"`
    expect(
      compileSource(
        schema.form.leftJoin({ submission: schema.submission }, form =>
          form.$joined.submission.formId.eq(form.id),
        ),
      ),
    ).toBe(
      `"form" AS "form" LEFT JOIN "submission" AS "submission" ${condition} AND "submission"."removed_at" IS NULL`,
    )
    expect(
      compileSource(
        schema.form.leftJoin({ submission: schema.submission.use(includeDeleted) }, form =>
          form.$joined.submission.formId.eq(form.id),
        ),
      ),
    ).toBe(`"form" AS "form" LEFT JOIN "submission" AS "submission" ${condition}`)
  })

  it("takes a singleton table and a query of from", () => {
    expect(compileSource(schema.form.join({ settings: schema.settings }, TRUE))).toBe(
      '"form" AS "form" JOIN "settings" AS "settings" ON TRUE',
    )
    expect(compileSource(from(form).join({ tag: from(tag) }, TRUE))).toBe(
      '"form" AS "form" JOIN "tag" AS "tag" ON TRUE',
    )
  })

  it("locks only the rows of the table of the query", () => {
    expect(left.select("id").forUpdate().toSQL().text).toEndWith(' FOR UPDATE OF "form_field"')
  })
})

describe("the SQL of a join of a callback", () => {
  const latestFields = schema.form.leftJoin(form => ({
    latest: from(
      form.fields
        .orderBy({ id: "desc" })
        .limit(3)
        .select("id", field => ({
          points: field.score.add(form.id),
        })),
    ),
  }))
  const latestJoin = `LEFT JOIN LATERAL (SELECT "form_field_2"."id" AS "id", "form_field_2"."score" + "form"."id" AS "points" FROM "form_field" AS "form_field_2" WHERE "form_field_2"."form_id" = "form"."id" ORDER BY 1 DESC LIMIT $1) AS "form_field" ON TRUE`

  it("reads the row of the query in the joined query, which needs no other condition", () => {
    expect(
      latestFields
        .orderBy(form => [form.id, form.$joined.latest.points])
        .select("id", form => ({
          points: form.$joined.latest.points,
        }))
        .toSQL(),
    ).toEqual({
      text: `SELECT "form"."id" AS "id", "form_field"."points" AS "points" FROM "form" AS "form" ${latestJoin} ORDER BY 1, 2`,
      parameters: ["3"],
    })
  })

  it("reads the sources joined before it, and has a condition of its own", () => {
    const query = inner
      .join(
        field => ({
          higher: from(
            schema.field
              .where(other => other.score.gt(field.score))
              .where({ formId: field.$joined.form.id })
              .select("id"),
          ),
        }),
        field => field.$joined.higher.id.ne(field.id),
      )
      .pluck(field => field.$joined.higher.id)

    expect(query.toSQL().text).toBe(
      `SELECT "form_field_2"."id" AS "value" FROM "form_field" AS "form_field" ${joinedForm} JOIN LATERAL (SELECT "form_field_3"."id" AS "id" FROM "form_field" AS "form_field_3" WHERE "form_field_3"."score" > "form_field"."score" AND "form_field_3"."form_id" = "form"."id") AS "form_field_2" ON "form_field_2"."id" <> "form_field"."id"`,
    )
  })

  it("is LATERAL also when the joined query does not refer to the row", () => {
    const rows = from(schema.tag.select("id"))

    expect(compileSource(schema.form.join(() => ({ rows })))).toBe(
      `"form" AS "form" JOIN LATERAL (SELECT "tag_2"."id" AS "id" FROM "tag" AS "tag_2") AS "tag" ON TRUE`,
    )
  })

  it("reads the rows of a query, also from a page of them", () => {
    const query = from(schema.form.limit(5).select("id"))
      .join(form => ({
        total: from(
          schema.field.where({ formId: form.id }).select(() => ({
            fields: count(),
          })),
        ),
      }))
      .orderBy("id")
      .offset(1)
      .select(form => ({
        fields: form.$joined.total.fields,
        labels: schema.field.where({ formId: form.id }).pluck("label"),
      }))

    expect(compileSource(query)).toContain(
      `FROM (SELECT "form_3"."id" AS "id" FROM "form" AS "form_3" LIMIT $1) AS "form_2" JOIN LATERAL (SELECT count(*) AS "fields" FROM "form_field" AS "form_field_3" WHERE "form_field_3"."form_id" = "form_2"."id") AS "form_field_2" ON TRUE ORDER BY`,
    )
  })

  it("reads the row of a relation, its $through, and the row of the parent query", () => {
    const query = schema.form.select(form => ({
      tags: form.tags
        .join(tag => ({
          other: from(
            schema.formTag
              .where({ tagId: tag.id })
              .where(other => other.position.gt(tag.$through.position))
              .where(other => other.formId.ne(form.id))
              .select("formId"),
          ),
        }))
        .select(tag => ({
          otherFormId: tag.$joined.other.formId,
        })),
    }))

    expect(query.toSQL().text).toContain(
      `JOIN LATERAL (SELECT "form_tag_3"."form_id" AS "formId" FROM "form_tag" AS "form_tag_3" WHERE "form_tag_3"."tag_id" = "tag"."id" AND "form_tag_3"."position" > "form_tag"."position" AND "form_tag_3"."form_id" <> "form"."id") AS "form_tag_2" ON TRUE`,
    )
  })

  it("stays in the joins of aggregates, groups, and exists", () => {
    const text = `FROM "form" AS "form" ${latestJoin}`

    expect(latestFields.count().toSQL().text).toBe(`SELECT count(*) AS "count" ${text}`)
    expect(latestFields.exists().toSQL().text).toBe(`SELECT EXISTS (SELECT ${text}) AS "exists"`)
    expect(
      latestFields
        .groupBy("id")
        .select("id", form => ({
          points: sum(form.$joined.latest.points),
        }))
        .toSQL().text,
    ).toBe(`SELECT "form"."id" AS "id", sum("form_field"."points") AS "points" ${text} GROUP BY 1`)
  })
})

describe("a query with a join", () => {
  it("aggregates, groups, and tests the existence of the joined rows", () => {
    expect(inner.count().toSQL().text).toBe(
      `SELECT count(*) AS "count" FROM "form_field" AS "form_field" ${joinedForm}`,
    )
    expect(inner.max(field => field.$joined.form.id).toSQL().text).toBe(
      `SELECT max("form"."id") AS "max" FROM "form_field" AS "form_field" ${joinedForm}`,
    )
    expect(inner.exists().toSQL().text).toContain(
      `EXISTS (SELECT FROM "form_field" AS "form_field" ${joinedForm})`,
    )
    expect(
      inner
        .groupBy(field => field.$joined.form.name)
        .having(field => field.$joined.form.name.ne(""))
        .select(field => ({
          name: field.$joined.form.name,
          score: sum(field.score),
        }))
        .toSQL().text,
    ).toBe(
      `SELECT "form"."name" AS "name", sum("form_field"."score") AS "score" FROM "form_field" AS "form_field" ${joinedForm} GROUP BY 1 HAVING "form"."name" <> $1`,
    )
  })

  it("lowers the queries in the condition for aggregates, distinct rows, and exists", () => {
    const query = schema.field.join({ form: schema.form }, field =>
      schema.submission.where({ formId: field.$joined.form.id }).exists(),
    )
    const exists = `ON EXISTS (SELECT FROM "submission"`
    for (const derived of [
      query.count(),
      query.limit(1).count(),
      query.pluck("label").distinct().count(),
      query.distinctOn("label").exists(),
      query.exists(),
    ]) {
      expect(derived.toSQL().text).toContain(exists)
    }
  })

  it("takes the first joined row in find and findBy, whose record several rows can repeat", () => {
    expect(inner.find(1).toSQL().text).toEndWith(' WHERE "form_field"."id" = $1 LIMIT 1')
    expect(
      inner
        .orderBy(field => field.$joined.form.name)
        .findBy({ id: 1 })
        .toSQL().text,
    ).toEndWith(' WHERE "form_field"."id" = $1 ORDER BY "form"."name" LIMIT 1')
    expect(inner.limit(0).find(1).toSQL()).toMatchObject({ parameters: ["1", "0"] })
  })

  it("uses a derived page when the nested query reads field.formId, and keeps the page on its table when it reads field.$joined.form.id", () => {
    const query = inner.orderBy("id").offset(1)

    expect(
      query
        .select(field => ({
          fields: schema.field.where({ formId: field.formId }).pluck("id"),
          formName: field.$joined.form.name,
        }))
        .toSQL().text,
    ).toContain(` FROM (SELECT `)
    expect(
      query
        .select(field => ({
          fields: schema.field.where({ formId: field.$joined.form.id }).pluck("id"),
        }))
        .toSQL().text,
    ).toEndWith(
      ` FROM "form_field" AS "form_field" ${joinedForm} ORDER BY "form_field"."id" OFFSET $1`,
    )
  })

  it("keeps the joined sources of the query and of the callback of a helper apart", () => {
    const addFormName = defineHelper(schema.field, query =>
      query
        .leftJoin({ helperForm: schema.form }, field =>
          field.$joined.helperForm.id.eq(field.formId),
        )
        .select(field => ({
          formName: field.$joined.helperForm.name,
        })),
    )

    expect(
      inner
        .use(addFormName)
        .where(field => field.$joined.form.published)
        .orderBy(field => field.$joined.helperForm.id)
        .toSQL().text,
    ).toBe(
      `SELECT "form_2"."name" AS "formName" FROM "form_field" AS "form_field" ${joinedForm} LEFT JOIN "form" AS "form_2" ON "form_2"."id" = "form_field"."form_id" WHERE "form"."published" ORDER BY "form_2"."id"`,
    )
    expect(getThrownError(() => schema.field.use(addFormName).use(addFormName))).toEqual(
      new Error('The query already joins a source named "helperForm"; give this one another name'),
    )
  })

  it("rejects a mutation of its rows", () => {
    const values = { formId: 1, label: "Email" }
    const createChangeError = (method: string) =>
      new Error(
        `${method} cannot change the rows of a query with joins; choose them with a query in where, such as of exists, instead of join or leftJoin`,
      )

    expect(getThrownError(() => inner.where({ id: 1 }).update(values))).toEqual(
      createChangeError("update"),
    )
    expect(getThrownError(() => inner.where({ id: 1 }).delete())).toEqual(
      createChangeError("delete"),
    )
    expect(getThrownError(() => inner.insert({ id: 1, ...values }))).toEqual(
      new Error(
        "insert applies only to a query of a table without clauses, such as filters or selected fields; select the fields that it returns after it",
      ),
    )
    expect(getThrownError(() => inner.insertMany([]))).toEqual(
      new Error(
        "insertMany applies only to a query of a table without clauses, such as filters or selected fields; select the fields that it returns after it",
      ),
    )
    expect(getThrownError(() => inner.find(1).upsert(values))).toEqual(
      new Error(
        "upsert applies only to a query of a singleton table or right after find or findBy of a query of a table, without clauses such as filters, optional, or selected fields; select the fields that it returns after it",
      ),
    )
  })

  it("leaves the query that it joins to unchanged", () => {
    schema.field.join({ form: schema.form }, TRUE)

    expect(compileSource(schema.field)).toBe('"form_field" AS "form_field"')
  })
})

describe("the references of the callbacks", () => {
  it("have $joined, which is not a field, so a spread leaves it out", () => {
    inner.where(field => {
      expect("$joined" in field).toBe(true)
      expect(Object.keys(field)).not.toContain("$joined")
      expect(Object.keys(field.$joined)).toEqual(["form"])
      expect(Object.keys(field.$joined.form)).toEqual(["id", "name", "published", "note"])
      return TRUE
    })
    schema.field.where(field => {
      expect("$joined" in field).toBe(false)
      return TRUE
    })
  })

  it("take a name of a member of Object as any other name", () => {
    const query = schema.field.join({ ["__proto__"]: schema.form }, field =>
      field.$joined["__proto__"].id.eq(field.formId),
    )
    const both = query.join({ toString: schema.form }, field =>
      field.$joined.toString.id.eq(field.formId),
    )

    expect(compileSource(query)).toBe(`"form_field" AS "form_field" ${joinedForm}`)
    both.where(field => {
      expect(Object.keys(field.$joined)).toEqual(["__proto__", "toString"])
      return TRUE
    })
  })

  it("give the relation of the name of a source to object conditions, and the source only as $joined", () => {
    const query = schema.field.join({ form: schema.form }, TRUE)

    expect(compileSource(query.where({ form: { published: true } }))).toBe(
      `"form_field" AS "form_field" JOIN "form" AS "form" ON TRUE WHERE EXISTS (SELECT FROM "form" AS "form_2" WHERE "form_2"."id" = "form_field"."form_id" AND "form_2"."published" = $1)`,
    )
    expect(compileSource(query.where(field => field.$joined.form.published))).toBe(
      `"form_field" AS "form_field" JOIN "form" AS "form" ON TRUE WHERE "form"."published"`,
    )
  })
})

describe("a join rejects", () => {
  const on = () => TRUE
  /** Returns the error of `join` of a source and a condition that types reject. */
  const getJoinError = (source: unknown, condition: unknown = on) =>
    getThrownError(() =>
      schema.field.join(source as { form: typeof schema.form }, condition as never),
    )

  it("an object without exactly one source", () => {
    const error = new TypeError(
      "join takes an object of one source under its name, such as { form: db.form }; call the method again for another source",
    )
    for (const source of [
      {},
      { form: schema.form, tag: schema.tag },
      schema.form,
      undefined,
      "form",
    ]) {
      expect(getJoinError(source)).toEqual(error)
    }
  })

  it("a source with conditions or other clauses, and one that is no query", () => {
    const error = new TypeError(
      'join takes a table without conditions, such as db.form, as source "form"; put the conditions in the second argument, or select the fields of the query and pass it to from, such as { form: from(query.select("id")) }',
    )
    for (const source of [
      schema.form.where({ published: true }),
      schema.form.select("id"),
      schema.form.limit(1),
      schema.form.find(1),
      schema.submission.use(onlyDeleted),
      inner,
    ]) {
      expect(getJoinError({ form: source })).toEqual(error)
    }
    const rows = cte(schema.form.select("id"))
    for (const source of [form, { ...rows }]) {
      expect(getJoinError({ form: source })).toEqual(
        new TypeError(
          'join of source "form" requires a select query or a result of cte from the same copy of kern-orm',
        ),
      )
    }
  })

  it("a callback that does not return one named query wrapped in from or result of cte", () => {
    const getLateralError = (source: unknown) => getJoinError(() => source)

    for (const source of [
      schema.form,
      schema.form.select("id"),
      from(schema.form.select("id")).limit(1),
    ]) {
      expect(getLateralError({ form: source })).toEqual(
        new TypeError(
          'The callback of join must return a query passed to from, with its clauses inside from, such as { field: from(query.limit(1).select("id")) }, or a result of cte, as source "form"; pass a table without a callback, with a condition',
        ),
      )
    }
    expect(getLateralError(from(schema.form.select("id")))).toEqual(
      new TypeError(
        'The callback of join must return an object of one source under its name, such as { field: from(form.fields.select("id")) }; call the method again for another source',
      ),
    )
  })

  it("a name that the query already has", () => {
    expect(getThrownError(() => inner.leftJoin({ form: schema.form }, () => TRUE))).toEqual(
      new Error('The query already joins a source named "form"; give this one another name'),
    )
  })

  it("a query of one row, whose row it could repeat", () => {
    for (const query of [schema.field.take(), schema.field.find(1), schema.field.count()]) {
      expect(
        getThrownError(() =>
          (query as unknown as typeof schema.field).leftJoin({ form: schema.form }, on),
        ),
      ).toEqual(
        new Error("leftJoin applies only to a query of many rows; call it before take or find"),
      )
    }
  })

  it("a named source without a join condition", () => {
    for (const source of [
      schema.form,
      from(schema.form.select("id")),
      cte(schema.form.select("id")),
    ]) {
      expect(getThrownError(() => schema.field.join({ form: source } as never))).toEqual(
        new TypeError(
          "The condition of join must be a Boolean expression or a query of one Boolean value; match the columns of a source with matches, such as matches(field.$joined.form, { published: true })",
        ),
      )
    }
  })

  it("an object of column values in the condition, also in and, or, and not", () => {
    const error = new TypeError(
      "The condition of join must be a Boolean expression or a query of one Boolean value; match the columns of a source with matches, such as matches(field.$joined.form, { published: true })",
    )
    const values = { label: "Email" }
    const dynamic: Record<string, unknown> = values
    for (const condition of [
      values,
      {},
      true,
      and(dynamic),
      or(dynamic, sql`TRUE`),
      not(dynamic),
      and({}),
      sql`${and(dynamic)}`,
    ]) {
      expect(getJoinError({ form: schema.form }, condition)).toEqual(error)
      expect(getJoinError({ form: schema.form }, () => condition)).toEqual(error)
    }
  })
})

it("rejects a source bound to another Db wherever the query is, when the statement compiles", () => {
  const { driver } = createRecordingDriver()
  const db = bindSchema(schema, createDatabase({ driver }))
  const otherDb = bindSchema(schema, createDatabase({ driver }))
  const joinOther = (query: typeof schema.field) =>
    query.join({ form: otherDb.form }, field => field.$joined.form.id.eq(field.formId))
  const error = new Error("A joined source is bound to another Db")

  for (const query of [
    db.field.join({ form: otherDb.form }, () => TRUE),
    db.field.join({ form: otherDb.form }, () => TRUE).count(),
    db.field
      .join({ form: otherDb.form }, () => TRUE)
      .limit(1)
      .count(),
    db.field
      .join({ form: otherDb.form }, () => TRUE)
      .pluck("label")
      .distinct()
      .count(),
    db.field.join({ form: otherDb.form }, () => TRUE).exists(),
    db.field.join(() => ({ form: from(otherDb.form.select("id")) })),
    db.field.join({ form: cte(otherDb.form.select("id")) }, () => TRUE),
    db.form.select(form => ({
      fields: form.fields.join({ form: otherDb.form }, () => TRUE).pluck("id"),
    })),
    db.form.where(() => joinOther(schema.field).exists()),
    db.form.select(() => ({
      total: joinOther(schema.field).count(),
    })),
  ]) {
    expect(getThrownError(() => query.toSQL())).toEqual(error)
  }
  expect(getThrownError(() => joinOther(schema.field).toSQL())).toEqual(
    new Error("A joined source is bound to a Db, so only that Db can compile the query"),
  )
  expect(() =>
    db.field.join({ form: db.form }, field => field.$joined.form.id.eq(field.formId)).toSQL(),
  ).not.toThrow()
})

describePostgres("in PostgreSQL", ({ database, useTestFixture, wrapTest }) => {
  const db = bindSchema(schema, database)
  const testInTransaction = wrapTest(it)
  // A form without fields, a field of a missing form, and forms with deleted submissions.
  useTestFixture(() =>
    database.script(`
      CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL, published boolean NOT NULL, note text);
      CREATE TABLE form_field (id integer PRIMARY KEY, form_id integer NOT NULL, label text NOT NULL, score integer);
      CREATE TABLE submission (id integer PRIMARY KEY, form_id integer NOT NULL, removed_at timestamptz);
      CREATE TABLE tag (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE form_tag (form_id integer NOT NULL, tag_id integer NOT NULL, position integer NOT NULL);
      INSERT INTO form VALUES (1, 'Survey', true, 'Yearly'), (2, 'Quiz', false, NULL);
      INSERT INTO form_field VALUES (1, 1, 'Email', 5), (2, 1, 'Name', NULL), (3, 9, 'Lost', 7);
      INSERT INTO submission VALUES (1, 1, NULL), (2, 1, now()), (3, 2, now());
      INSERT INTO tag VALUES (1, 'New'), (2, 'Old');
      INSERT INTO form_tag VALUES (1, 1, 1), (2, 1, 2), (2, 2, 1);
    `),
  )
  const joined = db.field.join({ form: db.form }, field => field.$joined.form.id.eq(field.formId))
  const leftJoined = db.field.leftJoin({ form: db.form }, field =>
    field.$joined.form.id.eq(field.formId),
  )

  testInTransaction(
    "gives the matching rows, and those without a match only of leftJoin",
    async () => {
      expect(
        await joined.orderBy("id").select("id", field => ({
          formName: field.$joined.form.name,
        })),
      ).toEqual([
        { id: 1, formName: "Survey" },
        { id: 2, formName: "Survey" },
      ])
      expect(
        await leftJoined.orderBy("id").select("id", field => ({
          formName: field.$joined.form.name,
        })),
      ).toEqual([
        { id: 1, formName: "Survey" },
        { id: 2, formName: "Survey" },
        { id: 3, formName: null },
      ])
      expect(await leftJoined.where(field => field.$joined.form.id.isNull()).pluck("id")).toEqual([
        3,
      ])
    },
  )

  testInTransaction(
    "decodes the columns of a source without a match as NULL of their types, also in nested rows",
    async () => {
      const selectNote = leftJoined.orderBy("id").select(field => ({
        note: field.$joined.form.note,
        published: field.$joined.form.published,
      }))
      const rows = [
        { note: "Yearly", published: true },
        { note: "Yearly", published: true },
        { note: "", published: null },
      ]

      expect(await selectNote).toEqual(rows)
      expect(
        await db.$select({
          fields: selectNote,
        }),
      ).toEqual({ fields: rows })
    },
  )

  testInTransaction(
    "repeats a row with several matches, and keeps a row whose only match the default scope filters out",
    async () => {
      const selectFormsWithSubmissions = (query: typeof db.submission) =>
        db.form
          .leftJoin({ submission: query }, form => form.$joined.submission.formId.eq(form.id))
          .orderBy(form => [form.id, form.$joined.submission.id])
          .select("id", form => ({
            submissionId: form.$joined.submission.id,
          }))

      expect(await selectFormsWithSubmissions(db.submission)).toEqual([
        { id: 1, submissionId: 1 },
        { id: 2, submissionId: null },
      ])
      expect(await selectFormsWithSubmissions(db.submission.use(includeDeleted))).toEqual([
        { id: 1, submissionId: 1 },
        { id: 1, submissionId: 2 },
        { id: 2, submissionId: 3 },
      ])
    },
  )

  testInTransaction(
    "joins the last field of each form, and keeps a form without fields only with leftJoin",
    async () => {
      const findLast = ({ id }: ColumnRefs<typeof form>) => ({
        last: from(db.field.where({ formId: id }).orderBy({ id: "desc" }).limit(1).select("label")),
      })

      expect(
        await db.form.join(findLast).select("name", form => ({
          label: form.$joined.last.label,
        })),
      ).toEqual([{ name: "Survey", label: "Name" }])
      expect(
        await db.form
          .leftJoin(findLast)
          .orderBy("id")
          .select("name", form => ({
            label: form.$joined.last.label,
          })),
      ).toEqual([
        { name: "Survey", label: "Name" },
        { name: "Quiz", label: null },
      ])
    },
  )

  testInTransaction(
    "applies the condition after the limit of a lateral join, so it does not reach the row before the last",
    async () => {
      const query = db.form
        .leftJoin(
          form => ({
            last: from(form.fields.orderBy({ id: "desc" }).limit(1).select("label")),
          }),
          form => form.$joined.last.label.eq("Email"),
        )
        .where({ id: 1 })
        .select("name", form => ({
          label: form.$joined.last.label,
        }))

      expect(await query).toEqual([{ name: "Survey", label: null }])
    },
  )

  testInTransaction("pages by a count from a lateral join", async () => {
    const query = db.form
      .join(form => ({
        total: from(
          form.fields.select(() => ({
            fields: count(),
          })),
        ),
      }))
      .select("id", form => ({
        fields: form.$joined.total.fields,
      }))
      .orderBy("fields", "id")

    expect(await query.limit(1)).toEqual([{ id: 2, fields: 0 }])
    expect(await query.after({ id: 2, fields: 0 })).toEqual([{ id: 1, fields: 2 }])
  })

  testInTransaction("aggregates and groups the joined rows", async () => {
    expect(await joined.count()).toBe(2)
    expect(await leftJoined.count()).toBe(3)
    expect(await leftJoined.exists()).toBe(true)
    expect(
      await leftJoined
        .groupBy(field => field.$joined.form.name)
        .orderBy(field => field.$joined.form.name)
        .select(field => ({
          name: field.$joined.form.name,
          fields: count(),
          forms: count(field.$joined.form.id),
        })),
    ).toEqual([
      { name: "Survey", fields: 2, forms: 2 },
      { name: null, fields: 1, forms: 0 },
    ])
  })

  testInTransaction("counts the joined rows in the limit, whichever is called first", async () => {
    const rows = await db.form
      .limit(2)
      .leftJoin({ submission: db.submission.use(includeDeleted) }, form =>
        form.$joined.submission.formId.eq(form.id),
      )
      .orderBy(form => [form.id, form.$joined.submission.id])
      .pluck("id")

    expect(rows).toEqual([1, 1])
  })

  testInTransaction(
    "reads the nested queries of a page, also those that depend on a joined source",
    async () => {
      const page = joined.orderBy("id").offset(1)

      expect(
        await page.select("id", field => ({
          sameForm: db.field.where({ formId: field.formId }).orderBy("id").pluck("id"),
          formName: field.$joined.form.name,
        })),
      ).toEqual([{ id: 2, sameForm: [1, 2], formName: "Survey" }])
      expect(
        await page.select("id", field => ({
          sameForm: db.field.where({ formId: field.$joined.form.id }).orderBy("id").pluck("id"),
        })),
      ).toEqual([{ id: 2, sameForm: [1, 2] }])
    },
  )

  testInTransaction("joins a source to a query of a relation through a table", async () => {
    expect(
      await db.form.orderBy("id").select("id", form => ({
        tags: form.tags
          .leftJoin({ other: db.formTag }, tag =>
            and(
              tag.$joined.other.tagId.eq(tag.id),
              tag.$joined.other.formId.ne(tag.$through.formId),
            ),
          )
          .orderBy("id")
          .select("name", tag => ({
            otherFormId: tag.$joined.other.formId,
          })),
      })),
    ).toEqual([
      { id: 1, tags: [{ name: "New", otherFormId: 2 }] },
      {
        id: 2,
        tags: [
          { name: "New", otherFormId: 1 },
          { name: "Old", otherFormId: null },
        ],
      },
    ])
  })

  testInTransaction("takes queries in the condition", async () => {
    const query = db.form.leftJoin({ field: db.field }, form =>
      and(
        form.$joined.field.formId.eq(form.id),
        db.submission.where({ formId: form.$joined.field.formId }).exists(),
      ),
    )

    expect(
      await query.orderBy(form => form.$joined.field.id).pluck(form => form.$joined.field.id),
    ).toEqual([1, 2, null])
  })

  testInTransaction(
    "finds the row of a key that several joined rows repeat, the first in the order",
    async () => {
      const query = db.form.join({ field: db.field }, form => form.$joined.field.formId.eq(form.id))

      expect(
        await query
          .orderBy(form => desc(form.$joined.field.id))
          .find(1)
          .get(form => form.$joined.field.label),
      ).toBe("Name")
      expect(await query.limit(0).find(1).optional().select("id")).toBeUndefined()
    },
  )
})
