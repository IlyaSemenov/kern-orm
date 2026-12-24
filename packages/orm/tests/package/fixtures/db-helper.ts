// Exports values of inferred types from a module that imports only `kern-orm/db`, as a module of SQL queries does.
// The package test also emits its declarations in a program of its own, where they name the types of kern-db through the modules that `kern-orm/db` loads.

import type { Database } from "kern-orm/db"
import { defineType, sql } from "kern-orm/db"

/** Custom type with a conversion; see the file header. */
export const date = defineType({ sqlType: "date" }).transform({ decode: text => new Date(text) })

/** Nullable custom type; see the file header. */
export const nullableDate = date.nullable()

/** Method for defining conversions; its declaration retains the callback types. */
export const transformDate = date.transformWithNull

/** Query of SQL text without a chosen result, whose declaration names its initial state; see the file header. */
export function createCountQuery(database: Database) {
  return database.query`SELECT count(*) FROM form`
}

/** Methods of a query of SQL text, whose declarations name the types of their signatures; see the file header. */
export function getQueryMethods(database: Database) {
  const query = database.query`SELECT created_on FROM form`
  return { select: query.select, get: query.get, pluck: query.pluck }
}

/** Query of the dates of forms; see the file header. */
export function listDates(database: Database) {
  return database.query`SELECT created_on FROM form WHERE ${sql`true`}`.pluck(date)
}
