// Uses the entry points of `kern-orm`, other than the drivers of node-postgres and Bun SQL, without connecting to a database, as an application that does not require `kern-db` itself.

import type { AnyTable, ResultOf } from "kern-orm"
import {
  bindSchema,
  createDatabase,
  declareTable,
  defineSchema,
  defineType,
  equalityOperators,
  FALSE,
  notNull,
  or,
  orderingOperators,
  reverseOrderBy,
} from "kern-orm"
import { defineType as defineDbType, identifier, literal, param, sqlText } from "kern-orm/db"
import { startSqlQuery } from "kern-orm/db/builder"
import { postgresJsDriver } from "kern-orm/db/postgres-js"
import * as dbTypes from "kern-orm/db/types"
import type { SchemaMismatch, TestFixture } from "kern-orm/testing"
import { createTestHelpers, findSchemaMismatches } from "kern-orm/testing"
import * as t from "kern-orm/types"
import postgres from "postgres"

const form = declareTable("form", {
  id: defineType(dbTypes.uuid).withOperators(orderingOperators),
  name: t.text,
  path: defineType(defineDbType({ sqlType: "ltree" })).withOperators(equalityOperators),
})

/** Table exported with keys of partial unique indexes. */
export const submission = declareTable(
  "submission",
  {
    formId: t.uuid,
    userId: t.uuid.nullable(),
    deletedAt: t.timestamptz.nullable(),
  },
  {
    softDelete: "deletedAt",
    unique: [
      { columns: ["formId", "userId"], where: { userId: notNull } },
      { columns: ["formId"], where: { deletedAt: null } },
    ],
  },
)

/** Copy of the keys of any table, whose declaration names the types of the members of its keys. */
export const copyKeys = (table: AnyTable) => ({ ...table.keys })

const driver = postgresJsDriver(postgres())
const database = createDatabase({ driver })
const db = bindSchema(defineSchema({ form }), database, { schemaName: "app" })

const query = db.form.where({ name: "Survey" }).orderBy("id").use(reverseOrderBy).select("id")
const record: ResultOf<typeof query> = { id: "form-id" }
const page = db.$select({
  names: db.form.pluck("name"),
})

// The fragments of `kern-orm/db`, which a template of `kern-orm` interpolates.
const formId = param(dbTypes.uuid, "form-id")
const statement = db.$query`DELETE FROM ${identifier("app", "form")} WHERE id = ${formId}`

// The builder API of `kern-orm/db/builder`, which runs a compiled statement as a typed query of SQL text.
const compiled = statement.toSQL()
const compiledQuery = startSqlQuery(() => compiled, database).select({
  id: dbTypes.uuid,
})

// The hooks never run, so the fixture never opens.
const { useTestFixture } = createTestHelpers(createDatabase({ driver, test: true }), {
  before: () => {},
  after: () => {},
})
useTestFixture(async () => ({ formId: "form-id" })) satisfies TestFixture<{ formId: string }>
findSchemaMismatches satisfies (target: typeof db) => Promise<SchemaMismatch[]>

/** Returns the name of the error of a subscription to an empty channel: `TypeError`, or `ListenNotSupportedError` when the package loads another copy of postgres.js than the consumer. */
function getListenError(): string | undefined {
  // Calling a missing method would throw `TypeError` too.
  if (typeof driver.listen !== "function") {
    throw new Error("The driver has no listen")
  }
  try {
    driver.listen("", { onNotification() {} })
  } catch (error) {
    return (error as Error).name
  }
}

const { text, parameters } = query.toSQL()
console.log(
  JSON.stringify({
    text,
    parameters,
    record,
    pageText: page.toSQL().text,
    // A constant, created when the package loads.
    conditionText: db.form
      .where(or({ name: "Survey" }, FALSE))
      .select("id")
      .toSQL().text,
    statementText: statement.toSQL().text,
    compiledQueryText: compiledQuery.toSQL().text,
    sqlTexts: [
      sqlText(identifier("app", "form")),
      sqlText`COMMENT ON TABLE ${identifier("form")} IS ${literal("it's ready")}`,
    ],
    listenError: getListenError(),
  }),
)
await database.close()
