// Exports values of inferred types from a module that imports only `kern-orm` and `kern-orm/types`, as a module of presets does.
// The package test also emits its declarations in a program of its own, for a consumer that cannot resolve kern-db, where they name the types of kern-db through `kern-orm` and `kern-orm/internal`.

import type {
  AnyDb,
  AnySelectQuery,
  Database,
  RecordOf,
  RelatedQueryOf,
  RelationNameOf,
} from "kern-orm"
import {
  aliasOf,
  assumeNotNull,
  columnNameOf,
  columnsOf,
  declareRows,
  declareSequence,
  declareTable,
  defineSchema,
  defineType,
  from,
  orderingOperators,
  param,
  rowsOf,
  sql,
  textOperators,
} from "kern-orm"
import * as t from "kern-orm/types"

/** Custom type with the operators of text; see the file header. */
export const email = defineType({ sqlType: "citext" }).withOperators({
  ...orderingOperators,
  ...textOperators,
})

/** Type accepting a JavaScript null as an empty stored email. */
export const optionalEmail = email.transformWithNull({
  decode: value => (value === "" ? null : value),
  encodeNull: () => "",
})
const forms = from(
  declareTable("form", {
    id: t.integer.primaryKey(),
    ownerEmail: optionalEmail,
  }),
)
/** Scalar expression carrying the email conversion. */
export const emailExpression = forms.get("ownerEmail").expr()
/** Parameter that binds a JavaScript null as an empty email. */
export const emptyEmail = param(emailExpression, null)
/** Email asserted non-null, whose declaration names `NonNullExpression` (see the file header). */
export const knownEmail = assumeNotNull(emailExpression)
/** Comparison binding a JavaScript null as an email. */
export const emailMatches = emailExpression.eq(null)
/** Aggregate retaining the email conversion. */
export const firstEmail = forms.min("ownerEmail")
/** Value query retaining the email conversion after a fallback. */
export const fallbackEmail = forms.get("ownerEmail").coalesce("unknown")

/** Custom type of another representation of its values, with type parameters; see the file header. */
export const vector = defineType({ sqlType: "vector" })
  .transform({
    decode: text => JSON.parse(text) as number[],
    encode: (value: number[]) => JSON.stringify(value),
  })
  .withParameters((dimensions: number) => `vector(${dimensions})`)

/** Query of SQL text, whose declaration names the query of kern-db; see the file header. */
export function countForms(database: Database) {
  return database.query`SELECT count(*) FROM form`.get(t.integer)
}

/** Template of the queries of SQL text of `database`, whose declaration names the template of kern-db; see the file header. */
export function getQueryTemplate(database: Database) {
  return database.query
}

/** Starter of the templates of `$queryOn` of a `Db`, whose declaration names the executor of kern-db; see the file header. */
export function getQueryOn(db: AnyDb) {
  return db.$queryOn
}

/** Query with the names of its relations that a caller gives. */
export function defineResource<Q extends AnySelectQuery>(query: Q, includes: RelationNameOf<Q>[]) {
  return { query, includes }
}

/** Names that `defineResource` returns, whose inferred declaration names `RelationNameOf`; see the file header. */
export function getIncludes<Q extends AnySelectQuery>(query: Q, includes: RelationNameOf<Q>[]) {
  return defineResource(query, includes).includes
}

/** Query, the name of its relation, and a callback that changes the related query. */
export function defineRelation<Q extends AnySelectQuery, Name extends RelationNameOf<Q>>(
  query: Q,
  name: Name,
  change: (related: RelatedQueryOf<Q, Name>) => AnySelectQuery,
) {
  return { query, name, change }
}

/** Callback that `defineRelation` returns, whose inferred declaration names `RelatedQueryOf`; see the file header. */
export function getRelationChange<Q extends AnySelectQuery, Name extends RelationNameOf<Q>>(
  query: Q,
  name: Name,
  change: (related: RelatedQueryOf<Q, Name>) => AnySelectQuery,
) {
  return defineRelation(query, name, change).change
}

const job = declareTable("job", {
  id: t.integer.primaryKey(),
  lockedBy: t.text.nullable().columnName("locked_by"),
})

/** Alias of a table for a statement of SQL text, whose declaration names the references to its columns; see the file header. */
export const jobAlias = aliasOf(job, "j")

/** Bound comparison with a typed column of the alias; see the file header. */
export const matchesJobId = jobAlias.id.eq.bind(jobAlias.id)

/** Bound list membership test for the job ID. */
export const jobIdIn = jobAlias.id.in.bind(jobAlias.id)

/** Bound addition that retains the integer operators of the job ID. */
export const addToJobId = jobAlias.id.add.bind(jobAlias.id)

/** Name of a column of the alias without the alias, whose declaration names an expression; see the file header. */
export const lockedByName = columnNameOf(jobAlias.lockedBy)

/** Bound comparison with the unqualified column name, a SQL fragment without a runtime type; see the file header. */
export const matchesLockedBy = lockedByName.eq.bind(lockedByName)

/** Timestamp fallback whose declaration names `NonNullUntypedExpression` (see the file header). */
export const now = sql`now()`.assumeNotNull()

/** Value of any JSON, which refers to itself. */
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

const payload = param(t.jsonb.of<{ url: string; meta: JsonValue }>(), { url: "/", meta: null })

/** Property of JSON, whose declaration names the operators of JSON; see the file header. */
export const payloadMeta = payload.get("meta")

/** Bound operators of JSON that retain the shape of the payload. */
export const readPayload = {
  get: payload.get.bind(payload),
  getText: payload.getText.bind(payload),
  contains: payload.contains.bind(payload),
  containedIn: payload.containedIn.bind(payload),
  hasKey: payload.hasKey.bind(payload),
  hasAnyKey: payload.hasAnyKey.bind(payload),
}

/** Changed JSON, whose declaration names the operators of JSON, and bound operators that change it; see the file header. */
export const changedPayload = payload.set("url", "/new")
export const changePayload = {
  set: payload.set.bind(payload),
  remove: payload.remove.bind(payload),
}

const claimedJob = declareRows({
  ...job.columns,
  claimId: t.bigint,
})

/** Named rows for a statement of SQL text, whose declaration names the references to their columns; see the file header. */
export const claimedJobRows = rowsOf(claimedJob, "c")

/** Columns of a table for a statement of SQL text, whose declaration names the columns of kern-db; see the file header. */
export const jobColumns = columnsOf(jobAlias, "*", { prefix: "job" })

/** Record of the columns of a table; see the file header. */
export type JobRecord = RecordOf<typeof jobColumns>

/** Columns of a record that is `null` without its row; see the file header. */
export const joinedJobColumns = jobColumns.nullable()

/** Query of SQL text of the columns of a table; see the file header. */
export function findLockedJobs(database: Database) {
  return database.query`SELECT ${jobColumns} FROM job j WHERE j.locked_by IS NOT NULL`.select({
    job: jobColumns,
  })
}

/** Schema of a table and a sequence, whose declaration names the sequences of kern-orm; see the file header. */
export const jobSchema = defineSchema({ job, claimSeq: declareSequence("claim_seq") })

/** Next value of the sequence of the schema, whose declaration names the expression of a sequence; see the file header. */
export const nextClaim = jobSchema.claimSeq.nextval()
