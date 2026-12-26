import { expect, it } from "bun:test"

import {
  bindSchema,
  caseWhen,
  declareTable,
  defineSchema,
  param,
  positionIn,
  toSortKeyValues,
  withSortKeyText,
} from "kern-orm"
import * as t from "kern-orm/types"

import { describePostgres } from "../testing/postgres"

const status = t.enum("status", ["draft", "open"])

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  status,
})

const schema = defineSchema({ form })

describePostgres(
  "an enum in the PostgreSQL schema of each tenant",
  ({ database, testTransaction, useTestFixture }) => {
    let tenant = "tenant_1"
    const db = bindSchema(schema, database, { schemaName: () => tenant })

    // The enums have their values in another order, so that each query shows which of them it compares by.
    useTestFixture(() =>
      database.script(`
        CREATE SCHEMA tenant_1;
        CREATE TYPE tenant_1.status AS ENUM ('draft', 'open');
        CREATE TABLE tenant_1.form (id integer PRIMARY KEY, status tenant_1.status NOT NULL);
        INSERT INTO tenant_1.form VALUES (1, 'open'), (2, 'draft'), (3, 'open');
        CREATE SCHEMA tenant_2;
        CREATE TYPE tenant_2.status AS ENUM ('open', 'draft');
        CREATE TABLE tenant_2.form (id integer PRIMARY KEY, status tenant_2.status NOT NULL);
        INSERT INTO tenant_2.form VALUES (1, 'open'), (2, 'draft'), (3, 'open');
      `),
    )

    /** Runs `callback` for each tenant in a test transaction, whose search path has no schema of a tenant. */
    async function readTenants<T>(callback: () => Promise<T>): Promise<T[]> {
      const results: T[] = []
      for (tenant of ["tenant_1", "tenant_2"]) {
        results.push(await testTransaction(callback))
      }
      return results
    }

    it("starts a page after the text of sort keys", async () => {
      const query = db.form.orderBy("status", "id").pluck("id")

      const pages = await readTenants(async () => {
        const [first] = await withSortKeyText(query.limit(1))
        return [first!.item, await query.after(toSortKeyValues(query, first!.sortKeyText))]
      })

      expect(pages).toEqual([
        [2, [1, 3]],
        [1, [3, 2]],
      ])
    })

    it("compares and stores the values of param, positionIn, and caseWhen", async () => {
      const results = await readTenants(async () => [
        await db.$select({ isOrdered: param(status, "draft").lt(param(status, "open")) }),
        await db.form.orderBy(row => positionIn(row.status, ["open", "draft"]), "id").pluck("id"),
        await db.form
          .find(1)
          .update(row => ({ status: caseWhen(status, [[row.status.eq("open"), "draft"]], "open") }))
          .get("status"),
      ])

      expect(results).toEqual([
        [{ isOrdered: true }, [1, 3, 2], "draft"],
        [{ isOrdered: false }, [1, 3, 2], "draft"],
      ])
    })
  },
)
