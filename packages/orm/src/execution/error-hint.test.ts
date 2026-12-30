import { describe, expect, it } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, isQueryError, QueryError } from "kern-db"

import { describePostgres, serverVersion } from "../../testing/postgres"
import { count } from "../expression/aggregates"
import type { AnyExpression, TypedExpression } from "../expression/expression"
import { sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { Db } from "./db"
import { bindSchema } from "./db"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text.hasDefault(),
})
const schema = defineSchema({ form })
type FormDb = Db<(typeof schema)["$tables"]>
type FormRow = { id: AnyExpression<number>; name: AnyExpression<string> }

const next = (row: FormRow) => sql(t.integer)`${row.id} + 1`

/** Groups by an expression, with a nested query that reads `expression` of the groups. */
const nestInGroups = (db: FormDb, expression: (row: FormRow) => TypedExpression<number>) =>
  db.form.groupBy(next).select(row => ({
    nested: db.form.where({ id: 1 }).get(() => expression(row)),
  }))

const hint =
  "; PostgreSQL versions older than 19 reject a nested query that repeats an expression of groupBy"

describe("grouping error", () => {
  /** Binds the schema to a database whose server rejects the statements that `rejects` matches, by default all but those of transactions, and gives no rows to others. */
  function connect({
    code = "42803",
    postgresVersion,
    rejects = /^(SELECT|INSERT)/,
  }: { code?: string; postgresVersion?: number; rejects?: RegExp } = {}) {
    const { driver } = createRecordingDriver({
      respond: ({ text }) => {
        if (rejects.test(text)) {
          throw new QueryError("rejected", { code, cause: "cause" })
        }
        return { rows: [] }
      },
    })
    return bindSchema(schema, createDatabase({ driver, postgresVersion }))
  }

  it("gets a hint when a query of groups by an expression has a nested query, and retains its code and cause", async () => {
    const db = connect()
    const query = nestInGroups(db, next)

    await expect(db.$execute(query)).rejects.toMatchObject({
      message: `rejected${hint}`,
      code: "42803",
      cause: "cause",
    })
    expect(
      await query.recover(
        error => isQueryError(error, "grouping_error"),
        error => error.message,
      ),
    ).toBe(`rejected${hint}`)
  })

  it("gets the hint in the returned fields of mutations, also of those that keep the existing record", async () => {
    for (const db of [
      connect(),
      connect({ postgresVersion: 17 }),
      connect({ postgresVersion: 17, rejects: /^SELECT/ }),
    ]) {
      const fields = () => ({
        groups: nestInGroups(db, next),
      })
      const doSelect = db.form.insert({ id: 1 }).onConflict("id").doSelect().select(fields)
      const upsert = db.form.find(1).upsert({}).select(fields)

      for (const query of [doSelect, upsert]) {
        await expect(db.$execute(query)).rejects.toMatchObject({ message: `rejected${hint}` })
      }
    }
    const db = connect()
    const insert = db.form.insert({ id: 1 }).select(() => ({
      groups: nestInGroups(db, next),
    }))
    await expect(db.$execute(insert)).rejects.toMatchObject({ message: `rejected${hint}` })
  })

  it("stays unchanged without a nested query or an expression key, or with another code", async () => {
    const db = connect()
    const plain = db.form.groupBy(next).select(() => ({
      total: count(),
    }))
    const byColumn = db.form.groupBy("id").select(row => ({
      nested: db.form.where({ id: 1 }).get(() => next(row)),
    }))
    const besideGroups = db.form.select(() => ({
      groups: db.form.groupBy(next).select(() => ({
        total: count(),
      })),
      ids: db.form.pluck("id"),
    }))

    for (const query of [plain, byColumn, besideGroups]) {
      await expect(db.$execute(query)).rejects.toMatchObject({ message: "rejected" })
    }
    const other = connect({ code: "42703" })
    await expect(other.$execute(nestInGroups(other, next))).rejects.toMatchObject({
      message: "rejected",
    })
  })
})

describePostgres(
  "grouping error in PostgreSQL",
  ({ database, testTransaction, useTestFixture }) => {
    useTestFixture(() =>
      database.script(`
        CREATE TABLE form (id integer PRIMARY KEY, name text NOT NULL DEFAULT 'x');
        INSERT INTO form VALUES (1), (2);
      `),
    )
    const db = bindSchema(schema, database)
    const rejected = { code: "42803", message: expect.stringContaining(hint) }

    it.skipIf(serverVersion >= 19)(
      "gets the hint for a repeated key before PostgreSQL 19, even with different whitespace",
      async () => {
        for (const copy of [next, (row: FormRow) => sql(t.integer)`${row.id}+1`]) {
          await expect(
            testTransaction(async () => await nestInGroups(db, copy)),
          ).rejects.toMatchObject(rejected)
        }
      },
    )

    it("gets the same hint on every version for other mistakes, such as a column that is not grouped", async () => {
      const queries = [
        // The key is only a prefix of this expression.
        nestInGroups(db, row => sql(t.integer)`${row.id} + 1 * 2`),
        nestInGroups(db, row => sql(t.integer)`${next(row)} + length(${row.name})`),
        nestInGroups(db, next).select(() => ({
          total: sql(t.integer)`sum(count(*))`,
        })),
      ]

      for (const query of queries) {
        await expect(testTransaction(async () => await query)).rejects.toMatchObject(rejected)
      }
    })
  },
)
