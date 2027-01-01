// Exports values and functions whose inferred types name types of the package, as a module of a consumer does.
// The package test emits their declarations, which fail, such as with TS4023 or TS4058, when they name a type that the package does not export.
// Each export covers a kind of such code; the type tests of `type-tests/` import some of them to check the emitted types, and nothing uses the others.

import type {
  AnyDeclaredSource,
  DbOf,
  Expression,
  ListQueryState,
  QueryBinding,
  QueryStateOf,
  SelectQuery,
  SynchronousResult,
} from "kern-orm"
import {
  caseWhen,
  cast,
  coalesce,
  count,
  createTableFactory,
  cte,
  declareTable,
  defineExpression,
  defineHelper,
  defineSchema,
  defineType,
  fixed,
  from,
  greatest,
  includeDeleted,
  many,
  matches,
  max,
  one,
  onlyDeleted,
  orderingOperators,
  param,
  sql,
  sum,
  toSnakeCase,
  unionAll,
} from "kern-orm"
import { defineType as defineDbType } from "kern-orm/db"
import * as dbTypes from "kern-orm/db/types"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text.unique(),
})

const field = declareTable(
  "form_field",
  {
    id: t.uuid,
    formId: t.uuid,
    position: t.integer,
  },
  { primaryKey: ["formId", "id"] },
)

/** Schema with relations; see the file header. */
export const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

/** Relation through a table, declared outside `$relations`; see the file header. */
export const formsByFieldId = many(form, {
  from: "id",
  through: { table: field, from: "id", to: "formId" },
  to: "id",
})

const tag = declareTable("tag", {
  id: t.uuid.primaryKey(),
  name: t.text,
})

const formTag = declareTable("form_tag", {
  formId: t.uuid,
  tagId: t.uuid,
  position: t.integer,
})

/** Schema with a relation through a table; see the file header. */
export const taggedSchema = defineSchema({ form, tag, formTag }).$relations({
  form: {
    tags: many(tag, {
      from: "id",
      through: { table: formTag, from: "formId", to: "tagId" },
      to: "id",
    }),
  },
})

/** Selects a column of the join table of a relation; see the file header. */
export const formsWithTags = taggedSchema.form.select(form => ({
  tags: form.tags.select("name", tag => ({
    position: tag.$through.position,
  })),
}))

/** Returns a query of the name of a record of a relation through a table; see the file header. */
export const getTagName = defineExpression(taggedSchema.form, form =>
  form.tags.pluck("name").take(),
)

/** Query with an inner join; see the file header. */
export const fieldsWithForm = schema.field.join({ form: schema.form }, field =>
  field.$joined.form.id.eq(field.formId),
)

/** Query with an additional left join, which selects columns of both sources; see the file header. */
export const fieldsWithOptionalForm = fieldsWithForm
  .leftJoin({ other: from(form) }, field => field.$joined.other.id.eq(field.formId))
  .select("id", field => ({
    formName: field.$joined.form.name,
    otherName: field.$joined.other.name,
  }))

/** Helper that joins a source; see the file header. */
export const joinForm = defineHelper(schema.field, query =>
  query.leftJoin({ form: schema.form }, field => field.$joined.form.id.eq(field.formId)),
)

/** Table with computed columns, one of which reads another table; see the file header. */
export const formWithComputed = declareTable(
  "form",
  {
    id: t.uuid.primaryKey(),
    name: t.text,
  },
  {
    computed: {
      upperName: form => sql(t.text)`upper(${form.name})`,
      fieldCount: form => from(field).where({ formId: form.id }).count(),
    },
  },
)

/** Queries, mutation, and helper that read computed columns; see the file header. */
export const formsWithComputed = from(formWithComputed)
  .where({ upperName: "SURVEY" })
  .orderBy("fieldCount")
  .select("id", "upperName", form => ({
    fieldCount: form.fieldCount,
  }))
export const allWithComputed = from(formWithComputed).select("*", "upperName")
export const deletedWithComputed = from(formWithComputed)
  .where({ upperName: "SURVEY" })
  .delete()
  .select("*", "upperName", form => ({
    fieldCount: form.fieldCount,
  }))
export const withUpperName = defineHelper(formWithComputed, query => query.select("upperName"))

/** Selects a generic list of computed columns by name. */
export function selectOnlyComputed<Keys extends ("upperName" | "fieldCount")[]>(...keys: Keys) {
  return from(formWithComputed).select(...keys)
}

/** Selects a generic list of computed columns beside `"*"`; see the file header. */
export function selectComputed<Keys extends ("upperName" | "fieldCount")[]>(...keys: Keys) {
  return from(formWithComputed).select("*", ...keys)
}

/** Reads the value of a computed column by a generic key. */
export function getComputed<K extends "upperName" | "fieldCount">(key: K) {
  return from(formWithComputed).get(key)
}

/** Reusable expression that reads a computed column; see the file header. */
export const hasUpperName = defineExpression(formWithComputed, (form, name: string) =>
  form.upperName.eq(name),
)

/** Function that is generic over the name of a table with a computed column; see the file header. */
export function declareNamed<Name extends string>(name: Name) {
  return declareTable(
    name,
    {
      name: t.text,
    },
    {
      computed: {
        upperName: named => sql(t.text)`upper(${named.name})`,
      },
    },
  )
}

/** Table and view declaration functions exported by an application; see the file header. */
export const { declareTable: defineSnakeCaseTable, declareView: defineSnakeCaseView } =
  createTableFactory({ columnName: toSnakeCase })

/** Table declared through the exported factory result; see the file header. */
export const snakeCaseField = defineSnakeCaseTable("form_field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
})

/** View declared through the exported factory result; see the file header. */
export const publishedField = defineSnakeCaseView("published_field", {
  formId: t.uuid,
  label: t.text,
})

/** Selects the names of all forms through a `Db` of the schema or of a schema that includes it; see the file header. */
export function selectNames(db: DbOf<typeof schema>) {
  return db.form.pluck("name")
}

/** Returns `$execute` of a `Db` of the schema, standing for `export const execute = db.$execute` in this module without a `Db`; see the file header. */
export function getExecute(db: DbOf<typeof schema>) {
  return db.$execute
}

/** Returns `then`, `catch`, and `finally` of a query of a `Db` of the schema, bound to the query, standing for `export const handle = query.catch.bind(query)` in this module without a `Db`; see the file header. */
export function getHandlers(db: DbOf<typeof schema>) {
  const names = db.form.pluck("name")
  return {
    // Not under the key `then`, which would make the returned object thenable.
    boundThen: names.then.bind(names),
    catch: names.catch.bind(names),
    finally: names.finally.bind(names),
  }
}

/** Returns `$select` of a `Db` of the schema, standing for `export const select = db.$select` in this module without a `Db`; see the file header. */
export function getSelect(db: DbOf<typeof schema>) {
  return db.$select
}

/** Expression of `length`, whose type names the operators of numbers; see the file header. */
export const nameLength = param(t.text, "name").length()

/** Expression of `trim`, whose type names the operators of text; see the file header. */
export const trimmedName = param(t.text, "name").trim()

/** Type of the values and the type parameters of a built-in type, without its operators; see the file header. */
export const plainNumeric = defineType(t.numeric)

/** Type of kern-db defined without the ORM; see the file header. */
export const dbPath = defineDbType({ sqlType: "ltree" }).nullable()

/** Type created from a built-in type of kern-db with ordering operators; see the file header. */
export const orderedUuid = defineType(dbTypes.uuid).withOperators(orderingOperators)

/** Table with columns of the shared `integer` and `text` types; see the file header. */
export const counter = declareTable("counter", {
  label: t.text,
  value: t.integer,
})

/** Selects computed values from a column, a relation aggregate, and a condition; see the file header. */
export const selectComputedValues = schema.form.select(form => ({
  name: coalesce(form.name, ""),
  fieldCount: greatest(form.fields.count(), 1),
  weight: caseWhen(t.integer, [[form.fields.exists(), 1]], 0),
  fieldCountText: cast(form.fields.count(), t.text),
}))

/** Aggregate expression with its group value in the inferred declaration. */
export const aggregateValue = sum(param(t.integer, 1))

/** Grouped query whose state keeps its non-null aggregate result. */
export const groupedTotals = schema.form
  .select(form => ({
    total: sum(form.name.length()),
  }))
  .groupBy("name")

/** Grouped query of an optional aggregate field. */
export function groupOptionalTotal(selection: { total?: typeof aggregateValue }) {
  return schema.form.select(() => selection).groupBy("name")
}

/** Query of aggregate values whose declaration retains the later grouping behavior. */
export const totalValues = schema.form.pluck(form => sum(form.name.length()))

/** Helper whose declaration carries grouping to earlier and later selections. */
export const groupNames = defineHelper(schema.form, query => query.groupBy("name"))

/** Helper whose declaration carries the type and operators of the selected value. */
export const pluckNames = defineHelper(schema.form, query => query.pluck("name"))

/** Selects a column or a fixed field by a flag; see the file header. */
export function selectNameOrFixed(withName: boolean) {
  return schema.form.select(form => ({
    name: withName ? form.name : fixed(null),
  }))
}

/** Value of a function of a query, as an expression; see the file header. */
export const fallbackName = coalesce(schema.form.take().get("name"), "")

/** Selects the names of all forms and the forms with their fields in one statement through a `Db` of the schema; see the file header. */
export function selectFormPage(db: DbOf<typeof schema>) {
  return db.$select({
    names: db.form.pluck("name"),
    forms: namesWithFields,
  })
}

/** Helper with an argument; see the file header. */
export const withName = defineHelper(schema.form, (form, id: string) =>
  form.where({ id }).select("name"),
)

/** Helper that returns either the query it receives or one that selects a column; see the file header. */
export const maybeWithName = defineHelper(schema.form, (form, includeName: boolean) =>
  includeName ? form.select("name") : form,
)

/** Helper that selects a value of the records of a relation; see the file header. */
export const withFieldIds = defineHelper(schema.form, form =>
  form.select(columns => ({
    fields: columns.fields.pluck("id"),
  })),
)

/** Inserts a form and returns the fields that a helper selects; see the file header. */
export function insertFormWithFieldIds(name: string) {
  return schema.form.insert({ id: name, name }).use(withFieldIds)
}

/** Expression with an argument that reads a relation; see the file header. */
export const hasFieldId = defineExpression(schema.form, (form, id: string) =>
  form.fields.where({ id }).exists(),
)

/** Expression of an object of column values; see the file header. */
export const isNamed = defineExpression(schema.form, (form, name: string) =>
  matches(form, { name }),
)

/** Query of a value of the records of a relation of each form; see the file header. */
export const fieldCounts = schema.form.pluck(form => form.fields.count())

/** Query of an aggregate of a value of the records of a relation; see the file header. */
export const largestFieldCount = schema.form.max(form => form.fields.count())

/** Renames a form after the largest ID of its fields; see the file header. */
export function renameFromField(id: string) {
  return schema.form.find(id).update(form => ({
    name: coalesce(form.fields.max("id"), "Empty"),
  }))
}

const survey = declareTable("survey", {
  id: t.uuid.primaryKey(),
  status: t.enum("survey_status", ["draft", "live"]),
})

/** Query with an enum column for the generic filter below; see the file header. */
export const surveys = from(survey)

/** Publishes the draft surveys with literals of an enum column in callbacks, which each supported TypeScript must type by the column; see the file header. */
export const publishDrafts = surveys
  .where(() => ({ status: "draft" }))
  .update(() => ({ status: "live" }))

/** Filters a query in a function generic over it, keeping its type; see the file header. */
export function filterSurveys<Q extends typeof surveys>(
  query: Q,
  // Supplying Q selects the overload that keeps the query, so the filter knows its columns.
  filter: Parameters<typeof query.where<Q>>[0],
): Q {
  return query.where(filter)
}

/** Query that selects the records of a relation; see the file header. */
export const namesWithFields = schema.form.select("name", form => ({
  fields: form.fields.select("id"),
}))

/** Starts a query over any declared table or view; see the file header. */
export function startQuery<T extends AnyDeclaredSource>(table: T) {
  return from(table)
}

/** Aggregates of an expression over a table of the type of `field`, which a generic function takes; see the file header. */
export function aggregatePositions<T extends typeof field>(table: T) {
  const query = from(table)
  return {
    largest: query.max(row => row.position),
    total: query.sum(row => row.position),
    converted: query.max(row => row.position).map(position => ({ position })),
  }
}

/** Method of an operator of a type that a generic function takes; see the file header. */
export function getCheck<F extends (self: Expression<number>) => Expression<boolean>>(
  value: Expression<number, { check: F }>,
) {
  return value.check
}

/** Rows of a query, whose columns have the types and operators of its fields, also of a relation and of a left join; see the file header. */
export const fieldTotals = from(
  schema.form
    .leftJoin({ field: schema.field }, form => form.$joined.field.formId.eq(form.id))
    .groupBy("id")
    .select("id", form => ({
      total: count(form.$joined.field.id),
      lastPosition: max(form.$joined.field.position),
      hasFields: form.fields.exists(),
    })),
)

/** Query that joins the rows of a query; see the file header. */
export const formsWithTotals = schema.form.join({ totals: fieldTotals }, form =>
  form.$joined.totals.id.eq(form.id),
)

/** Nested query source with an enum column; see the file header. */
export const surveyRows = from(from(surveys.select("*")).select("id", "status"))

/** Query over the rows of queries of two tables; see the file header. */
export const formAndSurveyIds = unionAll(schema.form.select("id"), surveys.select("id"))

/** Query over the rows of queries with different fields; see the file header. */
export const formAndSurveyFeed = unionAll(
  schema.form.select("id", "name", form => ({
    kind: fixed("form"),
    fields: form.fields.select("id"),
  })),
  surveys.select("id", "status", () => ({
    kind: fixed("survey"),
  })),
)

/** Rows of a query for several reads; see the file header. */
export const totals = cte(
  formsWithTotals.select("id", "name", form => ({
    total: form.$joined.totals.total,
    lastPosition: form.$joined.totals.lastPosition,
  })),
)
const largest = from(totals).orderBy({ total: "desc" }, "id").limit(10).select("*")
const smallest = from(totals).orderBy("total", "id").limit(10).select("*")
const extremes = unionAll(largest, smallest).distinct()

// Keep enough steps for TS7056 if each source repeats the previous query in its table and its field types.
const rows1 = from(extremes).select("*")
const rows2 = from(rows1).select("*")
const rows3 = from(rows2).select("*")
const rows4 = from(rows3).select("*")
const rows5 = from(rows4).select("*")
const rows6 = from(rows5).select("*")
const rows7 = from(rows6).select("*")

/** Query over a long chain of sources with a join and a union; see the file header. */
export const formHighlights = from(rows7).select("id", "name", "total", "lastPosition")

/** Query that selects all the columns of a source of a left join; see the file header. */
export const totalsOfFields = schema.field
  .leftJoin({ totals }, field => field.$joined.totals.id.eq(field.formId))
  .select(field => field.$joined.totals)

const largestTotals = cte(
  from(totals)
    .where(row => row.total.eq(from(totals).max("total")))
    .select("*"),
)
const bothTotals = cte(
  unionAll(from(totals).select("*"), from(largestTotals).select("*")).distinct(),
)
const joinedTotals = cte(
  from(bothTotals)
    .join({ largest: largestTotals }, row => row.$joined.largest.id.eq(row.id))
    .select("*", row => ({
      largestTotal: row.$joined.largest.total,
    })),
)

/** Rows of a query that reads those of others, which it repeats neither in its type nor in its declaration; see the file header. */
export const stepsOfTotals = cte(
  from(joinedTotals)
    .join({ total: totals }, row => row.$joined.total.id.eq(row.id))
    .select("id", "largestTotal"),
)

/** Query of `map` and `transform`, also nested, whose state names the table of the query and the relations it selects; see the file header. */
export const convertedFormCount = schema.form
  .select(form => ({
    fieldIds: form.fields.pluck("id").map(id => id.length),
  }))
  .map(record => record.fieldIds.length)
  .transform(counts => counts.length)

/** Helper that selects fields and maps them, which applies to a query of a table and to a mutation; see the file header. */
export const withNameLength = defineHelper(schema.form, form =>
  form.select("name").map(record => ({ ...record, length: record.name.length })),
)

/** Helper whose `map` removes a field of the record and keeps the others; see the file header. */
export const withTitle = defineHelper(schema.form, form =>
  form.select("name").map(({ name, ...record }) => ({ ...record, title: name })),
)

/** Helper whose `map` puts inside its result the record, a copy of it, and a `Map` of it; see the file header. */
export const withNestedForm = defineHelper(schema.form, form =>
  form.select("name").map(record => ({
    form: record,
    copies: [{ ...record, length: record.name.length }, record] as const,
    byName: new Map([[record.name, record]]),
  })),
)

/** Helper whose `map` puts the record inside its result without selecting any fields; see the file header. */
export const withNestedFields = defineHelper(schema.form, form =>
  form.map(record => ({ fields: record })),
)

/** Helper whose `map` takes out the record that another helper puts inside its result; see the file header. */
export const unwrapForm = defineHelper(schema.form, form =>
  form.use(withNestedForm).map(({ form: record, byName }) => ({ ...record, count: byName.size })),
)

/** Query of a helper whose `map` puts the record inside its result; see the file header. */
export const nestedForms = schema.form.select("id").use(withNestedForm)

/** Applies a helper whose `map` puts the record inside its result to a record query over forms of any state and binding; see the file header. */
export function selectNestedForm<
  S extends QueryStateOf<typeof form> & { readonly value: false },
  Binding extends QueryBinding,
>(query: SelectQuery<S, Binding>) {
  return query.use(withNestedForm)
}

/** Query of a helper whose `map` puts the record inside its result, with the same value of type `T` in both; see the file header. */
export function nestFormsWith<T>(value: T) {
  return schema.form.use(
    defineHelper(schema.form, form =>
      form.select("name").map(record => ({ ...record, form: { ...record, value }, value })),
    ),
  )
}

/** Inserts a form and returns what a helper of `map` makes of it; see the file header. */
export function insertFormWithLength(name: string) {
  return schema.form.insert({ id: name, name }).use(withNameLength)
}

/** Query of `map` of a helper, with further clauses; see the file header. */
export const firstFormByName = schema.form.use(withNameLength).orderBy("name").take()

/** Deletes a form and returns whether it did; see the file header. */
export function deleteForm(id: string) {
  return schema.form
    .find(id)
    .delete()
    .transform(count => count === 1)
}

/** Query of `$select` of a value of each form and of the records of a relation; see the file header. */
export const formPage = schema.$select({
  names: schema.form.pluck("name"),
  forms: namesWithFields,
})

/** Renames a form and returns its fields after the update; see the file header. */
export function renameForm(id: string, name: string) {
  return schema.form.find(id).update({ name }).select("id", "name")
}

/** Inserts a form and returns its ID; see the file header. */
export function insertForm(name: string) {
  return schema.form.insert({ id: "form-id", name }).get("id")
}

/** Starts an insert of a form whose conflict on its name needs an action; see the file header. */
export function insertFormConflict(name: string) {
  return schema.form.insert({ id: "form-id", name }).onConflict("name")
}

/** Methods of the conflict of an insert, standing for `export const doNothing = conflict.doNothing` and the like; see the file header. */
export const conflictMethods = {
  doNothing: insertFormConflict("Draft").doNothing,
  doSelect: insertFormConflict("Draft").doSelect,
  merge: insertFormConflict("Draft").merge,
  update: insertFormConflict("Draft").update,
  // oxlint-disable-next-line unicorn/no-thenable -- the method that makes awaiting a conflict a type error
  then: insertFormConflict("Draft").then,
}

/** Starts a query of the form of a name, which `upsert` applies to; see the file header. */
export function findFormByName(name: string) {
  return schema.form.findBy({ name })
}

const license = declareTable(
  "license",
  {
    id: t.uuid.primaryKey().hasDefault(),
    token: t.text,
  },
  { singleton: true },
)

/** Schema of a singleton table, whose entry point starts a query of its row; see the file header. */
export const licenseSchema = defineSchema({ license })

/** Query of the row of a singleton table; see the file header. */
export const licenseQuery = licenseSchema.license

/** Upserts the row of a singleton table and returns its ID; see the file header. */
export function upsertLicense(token: string) {
  return licenseSchema.license.upsert({ token }).get("id")
}

/** Reads the token of the row of a singleton table through a `Db` of its schema; see the file header. */
export function getLicenseToken(db: DbOf<typeof licenseSchema>) {
  return db.license.get("token")
}

const draft = declareTable(
  "draft",
  {
    id: t.uuid.primaryKey().hasDefault(),
    deletedAt: t.timestamptz.nullable(),
  },
  { softDelete: "deletedAt" },
)

/** Schema of a table with soft delete; see the file header. */
export const draftSchema = defineSchema({ draft })

/** Queries of a table with soft delete with its deleted records and of them alone; see the file header. */
export const draftQueries = {
  all: draftSchema.draft.use(includeDeleted),
  deleted: draftSchema.draft.use(onlyDeleted),
}

/** Deletes the rows of the deleted drafts; see the file header. */
export function deleteDrafts() {
  return draftSchema.draft.use(onlyDeleted).delete({ hard: true })
}

/** Reads a page of the forms of a table of their type, which a generic function takes; see the file header. */
export function pageOfForms<T extends typeof form>(table: T) {
  return from(table).limit(10).select("name")
}

/** Reads the token of the row of a singleton table of its type, which a generic function takes; see the file header. */
export function requireLicenseToken<T extends typeof license>(table: T) {
  return from(table).required().get("token")
}

/** Methods of the query of a singleton table, standing for `export const upsert = query.upsert` and the like; see the file header. */
export const licenseMethods = {
  upsert: licenseQuery.upsert,
  insert: licenseQuery.insert,
  insertMany: licenseQuery.insertMany,
  update: licenseQuery.update,
  delete: licenseQuery.delete,
  required: licenseQuery.required,
}

/** Deletes the forms of a name and returns the records of a relation of each; see the file header. */
export const deleteFormsWithFields = schema.form
  .where({ name: "Draft" })
  .delete()
  .select(form => ({
    fields: form.fields.pluck("id"),
  }))

/** Methods of a query that changes rows, standing for `export const select = mutation.select` and the like; see the file header. */
export const mutationMethods = {
  select: deleteFormsWithFields.select,
  get: schema.form.find("form-id").delete().get,
  pluck: deleteFormsWithFields.pluck,
  onConflict: schema.form.insert({ id: "form-id", name: "Draft" }).onConflict,
  toSQL: deleteFormsWithFields.toSQL,
}

/** Upserts a form by SQL text and returns its record through a `Db` of the schema; see the file header. */
export function upsertForm(db: DbOf<typeof schema>, name: string) {
  return db.$query`INSERT INTO ${db.form} (name) VALUES (${name}) ON CONFLICT (name) DO NOTHING RETURNING id, name`
    .select({
      id: t.uuid,
      name: t.text,
    })
    .take()
    .optional()
}

/** Methods of a query of SQL text, standing for `export const select = query.select` and the like; see the file header. */
export function getSqlQueryMethods(db: DbOf<typeof schema>) {
  const query = db.$query`SELECT name FROM ${db.form}`
  return {
    select: query.select,
    get: query.get,
    pluck: query.pluck,
    take: query.take,
    optional: query.select({ name: t.text }).take().optional,
    nullable: query.select({ name: t.text }).take().nullable,
    toSQL: query.toSQL,
  }
}

/** Relations of the table of forms that its queries hold; see the file header. */
export const formContext = schema.form.context

/** Methods of a query, standing for `export const take = query.take` and the like; see the file header. */
export const formMethods = {
  where: schema.form.where,
  select: schema.form.select,
  clearSelect: schema.form.clearSelect,
  take: schema.form.take,
  find: schema.form.find,
  findBy: schema.form.findBy,
  get: schema.form.get,
  pluck: schema.form.pluck,
  orderBy: schema.form.orderBy,
  limit: schema.form.limit,
  offset: schema.form.offset,
  optional: schema.form.optional,
  nullable: schema.form.nullable,
  required: schema.form.required,
  use: schema.form.use,
  insert: schema.form.insert,
  insertMany: schema.form.insertMany,
  upsert: schema.form.upsert,
  update: schema.form.update,
  delete: schema.form.delete,
  all: schema.form.all,
  toSQL: schema.form.toSQL,
}

/** Selects the name from a record query over forms of any state and binding; see the file header. */
export function selectName<
  S extends QueryStateOf<typeof form> & { readonly value: false },
  Binding extends QueryBinding,
>(query: SelectQuery<S, Binding>) {
  return query.select("name")
}

/** Selects the name as a title from a record query over forms of any state and binding; see the file header. */
export function selectNameAsTitle<
  S extends QueryStateOf<typeof form> & { readonly value: false },
  Binding extends QueryBinding,
>(query: SelectQuery<S, Binding>) {
  return query.select(form => ({
    title: form.name,
  }))
}

/** Converts the rows of a query over forms of any state and binding; see the file header. */
export function mapRows<S extends QueryStateOf<typeof form>, Binding extends QueryBinding, R>(
  query: SelectQuery<S, Binding>,
  convert: (row: S["result"]) => R & SynchronousResult<R>,
) {
  return query.map<S, Binding, R>(convert)
}

/** Returns the first rows of a query of a list over any table; see the file header. */
export function firstRows<S extends ListQueryState, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
  limit: number,
) {
  return query.limit(limit + 1).transform((rows: S["result"][]) => ({
    items: rows.slice(0, limit),
    hasMore: rows.length > limit,
  }))
}

/** Query of the first forms; see the file header. */
export const firstForms = firstRows(schema.form.orderBy("name").select("id", "name"), 20)

/** Replaces the fields of a query over forms of any state and binding with the expression of the name; see the file header. */
export function pluckName<
  S extends QueryStateOf<typeof form> & { readonly value: boolean; readonly aggregate: false },
  Binding extends QueryBinding,
>(query: SelectQuery<S, Binding>) {
  return query.pluck(form => form.name)
}

/** Selects the name with a helper from a record query over forms of any state and binding; see the file header. */
export function selectNameWithHelper<
  S extends QueryStateOf<typeof form> & { readonly value: false },
  Binding extends QueryBinding,
>(query: SelectQuery<S, Binding>, id: string) {
  return query.use(withName, id)
}
