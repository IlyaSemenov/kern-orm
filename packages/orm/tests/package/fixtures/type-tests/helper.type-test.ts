import { describe, expectTypeOf, test } from "bun:test"

import type { Expression, ResultOf, Type } from "kern-orm"
import {
  bindSchema,
  createDatabase,
  declareTable,
  declareView,
  defineHelper,
  defineSchema,
  from,
} from "kern-orm"
import type { EmptyRecord, NoOperators, TableKeys } from "kern-orm/internal"
import * as t from "kern-orm/types"

import {
  aggregatePositions,
  aggregateValue,
  allWithComputed,
  convertedFormCount,
  declareNamed,
  defineSnakeCaseTable,
  defineSnakeCaseView,
  deletedWithComputed,
  deleteForm,
  deleteFormsWithFields,
  fieldTotals,
  filterSurveys,
  findFormByName,
  firstFormByName,
  firstForms,
  formAndSurveyFeed,
  formAndSurveyIds,
  formHighlights,
  formsWithComputed,
  formsWithTotals,
  formWithComputed,
  getCheck,
  getLicenseToken,
  groupedTotals,
  groupNames,
  groupOptionalTotal,
  hasFieldId,
  hasUpperName,
  insertForm,
  insertFormConflict,
  insertFormWithFieldIds,
  insertFormWithLength,
  isNamed,
  joinForm,
  licenseQuery,
  licenseSchema,
  mapRows,
  namesWithFields,
  nestedForms,
  nestFormsWith,
  pageOfForms,
  plainNumeric,
  pluckNames,
  publishedField,
  renameForm,
  requireLicenseToken,
  schema,
  selectComputed,
  selectName,
  selectNameAsTitle,
  selectNames,
  selectNameWithHelper,
  selectNestedForm,
  snakeCaseField,
  surveyRows,
  surveys,
  totalValues,
  unwrapForm,
  upsertForm,
  upsertLicense,
  withFieldIds,
  withNameLength,
  withNestedForm,
  withTitle,
  withUpperName,
} from "../declarations/helper.js"

declare const flag: boolean

describe("emitted query declarations", () => {
  test("preserves computed columns of tables", () => {
    expectTypeOf<ResultOf<typeof formsWithComputed>>().toEqualTypeOf<{
      id: string
      upperName: string
      fieldCount: number
    }>()
    expectTypeOf<ResultOf<typeof allWithComputed>>().toEqualTypeOf<{
      id: string
      name: string
      upperName: string
    }>()
    const listed = selectComputed("upperName")
    expectTypeOf<ResultOf<typeof listed>>().toEqualTypeOf<ResultOf<typeof allWithComputed>>()
    expectTypeOf<ResultOf<typeof deletedWithComputed>>().toEqualTypeOf<{
      id: string
      name: string
      upperName: string
      fieldCount: number
    }>()
    const query = from(formWithComputed)
      .where(form => hasUpperName(form, "SURVEY"))
      .use(withUpperName)
      .orderBy("fieldCount")
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ upperName: string }>()
    const named = from(declareNamed("tag")).select("name", "upperName")
    expectTypeOf<ResultOf<typeof named>>().toEqualTypeOf<{ name: string; upperName: string }>()
  })

  test("preserves grouped aggregate values and helper effects across declarations", () => {
    expectTypeOf<ResultOf<typeof groupedTotals>>().toEqualTypeOf<{ total: number }>()
    const optional = groupOptionalTotal({})
    expectTypeOf<ResultOf<typeof optional>>().toEqualTypeOf<{ total?: number }>()
    const groupedValues = totalValues.groupBy("name")
    expectTypeOf<ResultOf<typeof groupedValues>>().toEqualTypeOf<number>()
    const withHelper = schema.form
      .select(() => ({
        total: aggregateValue,
      }))
      .use(groupNames)
    expectTypeOf<ResultOf<typeof withHelper>>().toEqualTypeOf<{ total: number }>()
  })

  test("preserves the selected value of a helper and its operators", () => {
    const names = schema.form.select("id").use(pluckNames)
    expectTypeOf<ResultOf<typeof pluckNames>>().toEqualTypeOf<string>()
    expectTypeOf<ResultOf<typeof names>>().toEqualTypeOf<string>()
    names.take().expr().ilike("a%")
  })

  test("preserves the sources that a helper joins", () => {
    const fields = schema.field.use(joinForm).select("id", field => ({
      formName: field.$joined.form.name,
    }))
    expectTypeOf<ResultOf<typeof fields>>().toEqualTypeOf<{ id: string; formName: string | null }>()
    // @ts-expect-error A join could repeat the row.
    schema.field.take().use(joinForm)
  })

  test("preserves the query and its enum values through a generic filter", () => {
    expectTypeOf(filterSurveys(surveys, { status: "live" })).toEqualTypeOf(surveys)
    // @ts-expect-error The filter accepts only the values of the enum.
    filterSurveys(surveys, { status: "archived" })
  })

  test("preserves the input fields and selects a column through a generic function", () => {
    const query = selectName(schema.form.select("id"))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; name: string }>()
  })

  test("preserves the input fields and selects an expression through a generic function", () => {
    const query = selectNameAsTitle(schema.form.select("id"))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; title: string }>()
  })

  test("preserves the input fields and selects a column with a helper through a generic function", () => {
    const query = selectNameWithHelper(schema.form.select("id"), "form-id")

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; name: string }>()
  })

  test("preserves the values of aggregates of an expression through a generic function", () => {
    const { largest, total, converted } = aggregatePositions(schema.$tables.field)

    expectTypeOf<ResultOf<typeof largest>>().toEqualTypeOf<number | null>()
    expectTypeOf<ResultOf<typeof total>>().toEqualTypeOf<number | null>()
    expectTypeOf<ResultOf<typeof converted>>().toEqualTypeOf<{ position: number | null }>()
    total.expr().gt(1)
  })

  test("preserves an operator through a generic function", () => {
    const isPositive = (self: Expression<number>) => self.eq(1)
    void ((value: Expression<number, { check: typeof isPositive }>) =>
      expectTypeOf(getCheck(value)).toEqualTypeOf<() => ReturnType<typeof isPositive>>())
  })

  test("preserves the result of a query transformed by a function of list queries", () => {
    expectTypeOf<ResultOf<typeof firstForms>>().toEqualTypeOf<{
      items: { id: string; name: string }[]
      hasMore: boolean
    }>()
  })
})

describe("emitted declarations of the rows of a query", () => {
  const database = createDatabase({
    driver: {
      execute: () => Promise.reject(new Error("unused")),
      executeScript: () => Promise.reject(new Error("unused")),
      acquire: () => Promise.reject(new Error("unused")),
      close: () => Promise.resolve(),
      listen() {
        throw new Error("unused")
      },
    },
  })

  test("keep the types and operators of the columns, also through another source", () => {
    const totals = fieldTotals
      .where(row => row.total.lt(1))
      .where({ lastPosition: null, hasFields: false })
      .select("*")
    expectTypeOf<ResultOf<typeof totals>>().toEqualTypeOf<{
      id: string
      total: number
      lastPosition: number | null
      hasFields: boolean
    }>()

    const live = surveyRows.where({ status: "live" }).select("status")
    expectTypeOf<ResultOf<typeof live>>().toEqualTypeOf<{ status: "draft" | "live" }>()
    // @ts-expect-error The filter accepts only the values of the enum.
    surveyRows.where({ status: "archived" })

    const ids = formAndSurveyIds.where(row => row.id.in(["1"]))
    expectTypeOf<ResultOf<typeof ids>>().toEqualTypeOf<{ id: string }>()
    // @ts-expect-error The filter accepts only the values of the field.
    formAndSurveyIds.where({ id: 1 })

    const feed = formAndSurveyFeed.orderBy("id").after({ id: "1" })
    expectTypeOf<ResultOf<typeof feed>>().toEqualTypeOf<
      | { id: string; name: string; kind: "form"; fields: { id: string }[] }
      | { id: string; status: "draft" | "live"; kind: "survey" }
    >()
    // @ts-expect-error A fixed field, which is not a column.
    formAndSurveyFeed.where({ kind: "form" })
  })

  test("take further joins, and keep the columns of the joined rows", () => {
    const joined = formsWithTotals
      .join({ form: schema.form }, form => form.$joined.form.id.eq(form.$joined.totals.id))
      .select("name", form => ({
        total: form.$joined.totals.total,
        copy: form.$joined.form.name,
      }))
    expectTypeOf<ResultOf<typeof joined>>().toEqualTypeOf<{
      name: string
      total: number
      copy: string
    }>()
  })

  test("keep the columns through a chain of sources with a join and a union", () => {
    const highlights = formHighlights.where(row => row.total.gt(0)).where({ lastPosition: null })
    expectTypeOf<ResultOf<typeof highlights>>().toEqualTypeOf<{
      id: string
      name: string
      total: number
      lastPosition: number | null
    }>()
    // @ts-expect-error A count is never NULL.
    formHighlights.where({ total: null })
  })

  test("keep the tables and the relations that the query reads", () => {
    const db = bindSchema(schema, database)
    expectTypeOf(db.$execute(fieldTotals.select("id"))).toEqualTypeOf<Promise<{ id: string }[]>>()
    expectTypeOf(db.$execute(formsWithTotals.select("id"))).toEqualTypeOf<
      Promise<{ id: string }[]>
    >()
    // @ts-expect-error The schema lacks the table of the query.
    void db.$execute(surveyRows.select("id"))
    // @ts-expect-error The schema lacks the table of one of the queries.
    void db.$execute(formAndSurveyIds)
    const withoutRelations = bindSchema(defineSchema(schema.$tables), database)
    // @ts-expect-error The schema lacks the relations of the query.
    void withoutRelations.$execute(fieldTotals.select("id"))
    // @ts-expect-error The schema lacks the relations of the joined query.
    void withoutRelations.$execute(formsWithTotals.select("id"))
    // @ts-expect-error The relation of the joined query is required through every source.
    void withoutRelations.$execute(formHighlights)
  })
})

describe("emitted declarations of a converted query", () => {
  test("keep its result and the relations it selects", () => {
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })

    expectTypeOf(bindSchema(schema, database).$execute(convertedFormCount)).toEqualTypeOf<
      Promise<number>
    >()
    // @ts-expect-error The schema lacks the relations of the query.
    void bindSchema(defineSchema(schema.$tables), database).$execute(convertedFormCount)
  })

  test("keep what a helper of map gives on a query of a table and on a mutation, without its marker", () => {
    const db = bindSchema(
      schema,
      createDatabase({
        driver: {
          execute: () => Promise.reject(new Error("unused")),
          executeScript: () => Promise.reject(new Error("unused")),
          acquire: () => Promise.reject(new Error("unused")),
          close: () => Promise.resolve(),
          listen() {
            throw new Error("unused")
          },
        },
      }),
    )
    type View = { name: string; length: number }

    expectTypeOf(db.$execute(schema.form.use(withNameLength))).toEqualTypeOf<Promise<View[]>>()
    expectTypeOf(db.$execute(schema.form.select("id").use(withNameLength))).toEqualTypeOf<
      Promise<{ id: string; name: string; length: number }[]>
    >()
    expectTypeOf(db.$execute(schema.form.select("id", "name").use(withTitle))).toEqualTypeOf<
      Promise<{ id: string; title: string }[]>
    >()
    expectTypeOf(
      db.$execute(mapRows(schema.form.select("id"), row => row.id.length)),
    ).toEqualTypeOf<Promise<number[]>>()
    expectTypeOf(db.$execute(firstFormByName)).toEqualTypeOf<Promise<View>>()
    expectTypeOf(db.$execute(insertFormWithLength("name"))).toEqualTypeOf<Promise<View>>()
    expectTypeOf(db.$execute(deleteForm("id"))).toEqualTypeOf<Promise<boolean>>()
  })

  test("keep the record that a helper of map nests when another helper unwraps it", () => {
    type Nested = ResultOf<typeof nestedForms>
    expectTypeOf<Nested["form"]>().toEqualTypeOf<{ name: string }>()
    expectTypeOf<Nested["copies"]>().toEqualTypeOf<
      readonly [{ readonly length: number; readonly name: string }, { name: string }]
    >()

    const unnested = schema.form.use(unwrapForm)
    expectTypeOf<ResultOf<typeof unnested>>().toEqualTypeOf<{ name: string; count: number }>()

    // The record keeps `id` of the query where the helper does not give it.
    const withMaybeId = defineHelper(schema.form, form =>
      form.use(withNestedForm).map(row => ({ ...row.form, ...(flag ? { id: 1 } : {}) })),
    )
    const identified = schema.form.select("id").use(withMaybeId)
    expectTypeOf<ResultOf<typeof identified>>().toEqualTypeOf<{
      id?: string | number
      name: string
    }>()
  })

  test("keep the record that a helper of map nests through a generic function", () => {
    const selected = selectNestedForm(schema.form.select("id"))
    const valued = nestFormsWith(1)

    expectTypeOf<ResultOf<typeof selected>>().toEqualTypeOf<ResultOf<typeof nestedForms>>()
    expectTypeOf<ResultOf<typeof valued>>().toEqualTypeOf<{
      name: string
      form: { name: string; value: number }
      value: number
    }>()
  })
})

describe("emitted schema declarations", () => {
  test("let a Db of a schema that includes the schema serve its shared code", () => {
    const user = declareTable("user", {
      id: t.uuid,
    })
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })

    const query = selectNames(bindSchema(defineSchema(schema, { user }), database))
    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<string>()
    // @ts-expect-error The schema lacks the relations of the shared schema.
    selectNames(bindSchema(defineSchema(schema.$tables), database))
  })
})

describe("emitted declarations of queries of SQL text", () => {
  test("keep the records that they select and their rows mode", async () => {
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })

    expectTypeOf(await upsertForm(bindSchema(schema, database), "Survey")).toEqualTypeOf<
      { id: string; name: string } | undefined
    >()
  })
})

describe("emitted expression declarations", () => {
  test("filter by and select an expression of a relation", () => {
    const query = schema.form
      .where(form => hasFieldId(form, "field-id"))
      .select(form => ({
        hasField: hasFieldId(form, "field-id"),
      }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ hasField: boolean }>()
  })

  test("select an expression of an object of column values", () => {
    const query = schema.form.select(form => ({
      isNamed: isNamed(form, "Survey"),
    }))

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ isNamed: boolean }>()
  })
})

describe("emitted relation declarations", () => {
  test("select the records of relations, which only a Db of the relations executes", () => {
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })
    const query = schema.form.select("id").use(withFieldIds)

    expectTypeOf<ResultOf<typeof query>>().toEqualTypeOf<{ id: string; fields: string[] }>()
    expectTypeOf(bindSchema(schema, database).$execute(namesWithFields)).toEqualTypeOf<
      Promise<{ name: string; fields: { id: string }[] }[]>
    >()
    // @ts-expect-error The schema lacks the relations of the shared schema.
    void bindSchema(defineSchema(schema.$tables), database).$execute(namesWithFields)
  })
})

describe("emitted declarations of a type defined from another type", () => {
  test("keep its values and type parameters, without its operators", () => {
    expectTypeOf(plainNumeric).toEqualTypeOf<
      Type<string, string | number | bigint, NoOperators, [precision: number, scale?: number]>
    >()
    expectTypeOf(plainNumeric.with(10, 2)).toEqualTypeOf(plainNumeric)
  })
})

describe("emitted declarations of a table factory", () => {
  test("keep the types of declareTable and declareView", () => {
    expectTypeOf(defineSnakeCaseTable).toEqualTypeOf<typeof declareTable>()
    expectTypeOf(defineSnakeCaseView).toEqualTypeOf<typeof declareView>()
  })

  test("declare tables with and without options, keeping their keys", () => {
    const answer = defineSnakeCaseTable(
      "form_answer",
      {
        submissionId: t.uuid,
        fieldId: t.uuid,
      },
      { primaryKey: ["submissionId", "fieldId"] },
    )
    const log = defineSnakeCaseTable(
      "log",
      {
        id: t.uuid.primaryKey(),
        code: t.text,
      },
      flag ? { unique: [["id", "code"]] } : undefined,
    )

    expectTypeOf(snakeCaseField.keys).toEqualTypeOf<TableKeys<readonly ["id"], never>>()
    expectTypeOf(answer.keys).toEqualTypeOf<
      TableKeys<readonly ["submissionId", "fieldId"], never>
    >()
    expectTypeOf(log.keys).toEqualTypeOf<
      TableKeys<readonly ["id"], never> | TableKeys<readonly ["id"], readonly ["id", "code"]>
    >()
  })

  test("preserve the columns and read-only kind of an exported view", () => {
    const { publishedField: fields } = defineSchema({ publishedField })
    const selected = fields.select("formId", "label")
    expectTypeOf<ResultOf<typeof selected>>().toEqualTypeOf<{
      formId: string
      label: string
    }>()
    // @ts-expect-error A view remains read-only across declarations.
    fields.all().delete()
  })
})

describe("emitted declarations of queries that change rows", () => {
  test("return the selected fields of the changed rows, which only a Db of the relations executes", () => {
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })
    const db = bindSchema(schema, database)

    expectTypeOf(db.$execute(renameForm("form-id", "Survey"))).toEqualTypeOf<
      Promise<{ id: string; name: string }>
    >()
    expectTypeOf(db.$execute(insertForm("Survey"))).toEqualTypeOf<Promise<string>>()
    expectTypeOf(db.$execute(insertFormConflict("Survey").doNothing().get("id"))).toEqualTypeOf<
      Promise<string | undefined>
    >()
    expectTypeOf(db.$execute(insertFormConflict("Survey").merge("id").get("id"))).toEqualTypeOf<
      Promise<string>
    >()
    expectTypeOf(
      db.$execute(findFormByName("Survey").upsert({ id: "form-id" }).get("id")),
    ).toEqualTypeOf<Promise<string>>()
    // @ts-expect-error A column of the key of findBy.
    findFormByName("Survey").upsert({ id: "form-id", name: "Survey" })
    expectTypeOf(db.$execute(insertFormWithFieldIds("Survey"))).toEqualTypeOf<
      Promise<{ fields: string[] }>
    >()
    const plainDb = bindSchema(defineSchema(schema.$tables), database)
    // @ts-expect-error The schema lacks the relations of the helper.
    void plainDb.$execute(insertFormWithFieldIds("Survey"))
    expectTypeOf(db.$execute(deleteFormsWithFields)).toEqualTypeOf<
      Promise<{ fields: string[] }[]>
    >()
    // @ts-expect-error The schema lacks the relations of the shared schema.
    void plainDb.$execute(deleteFormsWithFields)
  })
})

describe("emitted declarations of a singleton table", () => {
  test("start a query of its row, which upsert inserts or updates", () => {
    const database = createDatabase({
      driver: {
        execute: () => Promise.reject(new Error("unused")),
        executeScript: () => Promise.reject(new Error("unused")),
        acquire: () => Promise.reject(new Error("unused")),
        close: () => Promise.resolve(),
        listen() {
          throw new Error("unused")
        },
      },
    })
    const db = bindSchema(licenseSchema, database)

    expectTypeOf(db.$execute(licenseQuery)).toEqualTypeOf<Promise<EmptyRecord | undefined>>()
    expectTypeOf(db.$execute(upsertLicense("token"))).toEqualTypeOf<Promise<string>>()
    expectTypeOf(getLicenseToken(db)).resolves.toEqualTypeOf<string | undefined>()
    expectTypeOf(db.$execute(requireLicenseToken(licenseSchema.$tables.license))).toEqualTypeOf<
      Promise<string>
    >()
    expectTypeOf(
      bindSchema(schema, database).$execute(pageOfForms(schema.$tables.form)),
    ).toEqualTypeOf<Promise<{ name: string }[]>>()
    expectTypeOf(db.license.update({ token: "token" }).get("id")).resolves.toEqualTypeOf<
      string | undefined
    >()
    // @ts-expect-error A singleton table holds one row.
    licenseQuery.insertMany([{ token: "token" }])
    // @ts-expect-error A column of another table.
    licenseQuery.upsert({ token: "token", name: "Survey" })
    // @ts-expect-error A query of one row.
    licenseQuery.all()
  })
})
