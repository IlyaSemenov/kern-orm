// Uses the types and queries of `kern-db` and `kern-orm` together, as an application that requires both; prints whether `kern-db`, `kern-orm`, and their entry points of types recognize the types of each other, without PostgreSQL.

import type { Driver } from "kern-db"
import { createDatabase, defineType as defineDbType, param } from "kern-db"
import { isType as isDbType } from "kern-db/builder"
import * as dbTypes from "kern-db/types"
import { bindSchema, declareTable, defineSchema, defineType, equalityOperators } from "kern-orm"
import { defineType as defineOrmDbType } from "kern-orm/db"
import { isType as isOrmDbType } from "kern-orm/db/builder"
import * as ormDbTypes from "kern-orm/db/types"
import * as t from "kern-orm/types"

const formId = "6f1c1f5e-4e8f-4c2a-9a55-9f5a3c4b2d10"
const reject = (): never => {
  throw new Error("The fixture only executes statements")
}
/** Driver that answers a statement with a form, and with its count when the statement selects it. */
const driver: Driver = {
  async execute({ text }) {
    const row = text.includes("count") ? { id: formId, count: "2" } : { id: formId }
    const columns = Object.keys(row).map(name => ({ name, type: 25 }))
    return { command: "SELECT", count: 1, columns, rows: [Object.values(row)] }
  },
  executeScript: reject,
  acquire: reject,
  listen: reject,
  close: async () => {},
}
// A database of kern-db, which the ORM binds a schema to.
const database = createDatabase({ driver })
const form = declareTable("form", {
  id: defineType(dbTypes.uuid).withOperators(equalityOperators).primaryKey(),
  path: defineType(defineDbType({ sqlType: "ltree" })),
})
const db = bindSchema(defineSchema({ form }), database)

console.log(
  JSON.stringify({
    // The entry points of the built-in types of kern-db export the same types.
    sameBuiltInTypes: Object.keys(dbTypes).every(
      key => dbTypes[key as keyof typeof dbTypes] === ormDbTypes[key as keyof typeof dbTypes],
    ),
    // A type of the ORM is a type of kern-db, and the types of kern-db are types of `kern-orm/db`.
    ormTypeIsDbType: isDbType(t.uuid),
    ormDbTypeIsDbType: isDbType(defineOrmDbType({ sqlType: "ltree" })),
    dbTypeIsOrmDbType: isOrmDbType(dbTypes.uuid),
    // A query of SQL text of kern-db decodes with the types of the ORM, and `$query` of a `Db` with the types of kern-db.
    record: await database.query`SELECT id, count FROM form`
      .select({
        id: t.uuid,
        count: dbTypes.integer,
      })
      .take(),
    value: await database.query`SELECT id FROM form`.get(t.uuid),
    ormRecord: await db.$query`SELECT id, count FROM form`
      .select({
        id: dbTypes.uuid,
        count: ormDbTypes.integer,
      })
      .take(),
    // `param` of kern-db encodes with a type of the ORM.
    parameter: database.query`SELECT ${param(t.integer, 7)}`.toSQL(),
    // A query of the ORM filters a column of a type defined from a type of kern-db.
    ormQuery: db.form.where({ id: formId }).select("path").toSQL(),
  }),
)
await database.close()
