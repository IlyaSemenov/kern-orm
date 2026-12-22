import { afterAll, beforeAll, describe, expect, it } from "bun:test"

import { getRejection } from "@kern-orm/test-harness/errors"
import { describePostgres } from "@kern-orm/test-harness/postgres"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { Pool } from "pg"
import postgres from "postgres"

import type { Database } from "../database"
import { createDatabase } from "../database"
import type { Driver, SqlStatement } from "../driver"
import { createStatement } from "../driver"
import { bunSqlDriver } from "../drivers/bun-sql"
import { nodePostgresDriver } from "../drivers/node-postgres"
import { postgresJsDriver } from "../drivers/postgres-js"

import { explainStatement } from "./explain"

const { DATABASE_URL } = process.env

/** Drivers of kern-db over clients of the test database; Bun SQL runs only on Bun. */
const drivers: { name: string; skip: boolean; createDriver: () => Driver }[] = [
  {
    name: "postgres.js",
    skip: false,
    createDriver: () => postgresJsDriver(postgres(DATABASE_URL!)),
  },
  {
    name: "node-postgres",
    skip: false,
    createDriver: () => nodePostgresDriver(new Pool({ connectionString: DATABASE_URL })),
  },
  {
    name: "Bun SQL",
    skip: !process.versions.bun,
    createDriver: () => bunSqlDriver(new Bun.SQL(DATABASE_URL!, { prepare: false })),
  },
]

/** Returns the first value of the first row of `text` on `database`. */
async function selectValue(database: Database, text: string) {
  const { rows } = await database.execute(createStatement(text))
  return rows[0]![0]
}

/** Returns the plan cache mode of the connection and the number of its prepared statements of the helper, which the helper must leave as they were. */
async function readConnectionState(database: Database) {
  return {
    planCacheMode: await selectValue(database, "SELECT current_setting('plan_cache_mode')"),
    preparedStatements: await selectValue(
      database,
      "SELECT count(*) FROM pg_prepared_statements WHERE name LIKE 'kern\\_db\\_explain\\_%'",
    ),
  }
}

const unchangedState = { planCacheMode: "auto", preparedStatements: "0" }

for (const { name, skip, createDriver } of drivers) {
  describe.skipIf(!DATABASE_URL || skip)(`explaining statements with ${name}`, () => {
    let database: Database
    // The driver is created only for a block that runs, since Vitest also collects a skipped block on Node.js, which has no Bun SQL.
    beforeAll(() => {
      database = createDatabase({ driver: createDriver() })
    })
    afterAll(() => database.close())

    it("explains the generic plan without the values of the parameters, and the custom plan with them", async () => {
      const statement = createStatement("SELECT x FROM generate_series(1, 10) AS x WHERE x = $1", [
        "5",
      ])

      const generic = await explainStatement(database, statement, { plan: "generic" })
      const custom = await explainStatement(database, statement, { plan: "custom" })

      expect(generic.plan["Filter"]).toBe("(x = $1)")
      expect(custom.plan["Filter"]).toBe("(x = 5)")
      expect(generic.plan["Actual Rows"]).toBe(1)
      expect(custom.plan["Actual Rows"]).toBe(1)
    })

    it("passes parameters with quotes, backslashes, NULL, arrays, and JSON as their values", async () => {
      // The statement returns its row only when every parameter has the value that its condition compares it with.
      const text = `SELECT WHERE $1::text = 'it''s' AND $2::text = 'C:\\path' AND $3::integer IS NULL
        AND $4::text[] = ARRAY['a''b', 'c\\d', NULL] AND $5::jsonb ->> 'quote' = 'it''s' AND $5::jsonb ->> 'backslash' = '\\'`
      const parameters = [
        "it's",
        "C:\\path",
        null,
        '{"a\'b","c\\\\d",NULL}',
        '{"quote": "it\'s", "backslash": "\\\\"}',
      ]

      for (const plan of ["generic", "custom"] as const) {
        const matching = await explainStatement(database, createStatement(text, parameters), {
          plan,
        })
        const changed = await explainStatement(
          database,
          createStatement(text, ["its", ...parameters.slice(1)]),
          { plan },
        )

        expect(matching.plan["Actual Rows"]).toBe(1)
        expect(changed.plan["Actual Rows"]).toBe(0)
      }
    })

    it("rolls back the changes of the statement and leaves the connection as it was", async () => {
      await database.session(async () => {
        await database.execute(
          createStatement("CREATE TEMPORARY TABLE explained_job (id integer, claimed boolean)"),
        )
        try {
          await database.execute(createStatement("INSERT INTO explained_job VALUES (1, false)"))

          const explained = await explainStatement(
            database,
            createStatement("UPDATE explained_job SET claimed = true WHERE id = $1", ["1"]),
            { plan: "generic" },
          )

          expect(explained.plan["Actual Rows"]).toBe(0)
          expect(explained.findNodes(node => node["Relation Name"] === "explained_job")).toEqual([
            expect.objectContaining({ "Node Type": "ModifyTable", "Actual Rows": 0 }),
            expect.objectContaining({ "Node Type": "Seq Scan", "Actual Rows": 1 }),
          ])
          expect(await selectValue(database, "SELECT claimed FROM explained_job")).toBe("f")
          expect(await readConnectionState(database)).toEqual(unchangedState)
        } finally {
          await database.execute(createStatement("DROP TABLE explained_job"))
        }
      })
    })

    it("rejects with the error of a statement that fails and deallocates it", async () => {
      await database.session(async () => {
        await expect(
          explainStatement(database, createStatement("SELECT 1 / $1::integer", ["0"]), {
            plan: "generic",
          }),
        ).rejects.toMatchObject({ name: "QueryError", code: "22012" })
        expect(await readConnectionState(database)).toEqual(unchangedState)
      })
    })

    it("rejects with the error of a statement that PostgreSQL cannot prepare", async () => {
      await database.session(async () => {
        await expect(
          explainStatement(database, createStatement("SELECT FROM missing_table"), {
            plan: "custom",
          }),
        ).rejects.toMatchObject({ name: "QueryError", code: "42P01" })
        expect(await readConnectionState(database)).toEqual(unchangedState)
      })
    })
  })
}

describePostgres("explaining statements", ({ database, testTransaction }) => {
  it("runs in a nested transaction of a test transaction, which keeps its changes and settings", async () => {
    await testTransaction(async () => {
      await database.script(`
        CREATE TABLE explained_job (id integer, claimed boolean);
        INSERT INTO explained_job VALUES (1, false);
        SET LOCAL plan_cache_mode = force_custom_plan;
      `)
      const claim = createStatement("UPDATE explained_job SET claimed = true WHERE id = $1", ["1"])

      await explainStatement(database, claim, { plan: "generic" })
      await expect(
        explainStatement(database, createStatement("SELECT 1 / $1::integer", ["0"]), {
          plan: "generic",
        }),
      ).rejects.toMatchObject({ code: "22012" })

      expect(await selectValue(database, "SELECT claimed FROM explained_job")).toBe("f")
      expect(await readConnectionState(database)).toEqual({
        planCacheMode: "force_custom_plan",
        preparedStatements: "0",
      })
    })
  })

  it("takes the types of the parameters from the text also beside a temporary table named unknown", async () => {
    const explained = await testTransaction(async () => {
      await database.script("CREATE TEMPORARY TABLE unknown (id integer) ON COMMIT DROP")
      return await explainStatement(database, createStatement("SELECT $1 + 1", ["2"]), {
        plan: "generic",
      })
    })

    expect(explained.plan["Actual Rows"]).toBe(1)
  })

  it("rejects a parameter that the statement does not use, as a driver does", async () => {
    await expect(
      testTransaction(() =>
        explainStatement(database, createStatement("SELECT 1", ["unused"]), { plan: "generic" }),
      ),
    ).rejects.toMatchObject({ name: "QueryError", code: "42P18" })
  })

  it("rejects a statement that a rule turns into several plans or none", async () => {
    await testTransaction(async () => {
      await database.script(`
        CREATE TABLE explained_job (id integer, claimed boolean);
        CREATE TABLE explained_claim (id integer);
        CREATE TABLE explained_ignored (id integer);
        CREATE RULE record_claim AS ON UPDATE TO explained_job DO ALSO INSERT INTO explained_claim VALUES (NEW.id);
        CREATE RULE ignore AS ON INSERT TO explained_ignored DO INSTEAD NOTHING;
      `)
      const claim = createStatement("UPDATE explained_job SET claimed = true WHERE id = $1", ["1"])
      const ignored = createStatement("INSERT INTO explained_ignored VALUES ($1)", ["1"])

      expect(await getRejection(explainStatement(database, claim, { plan: "generic" }))).toEqual(
        new Error(
          "explainStatement expected one plan of the statement, but PostgreSQL ran 2; a rule of a table can add statements or replace the statement",
        ),
      )
      expect(await getRejection(explainStatement(database, ignored, { plan: "generic" }))).toEqual(
        new Error(
          "explainStatement expected one plan of the statement, but PostgreSQL ran 0; a rule of a table can add statements or replace the statement",
        ),
      )
    })
  })

  it("reads the times and the shared buffer blocks of the plan", async () => {
    const explained = await testTransaction(() =>
      explainStatement(database, createStatement("SELECT count(*) FROM pg_class"), {
        plan: "custom",
      }),
    )

    const json = explained.json as {
      Plan: unknown
      Planning: { "Shared Hit Blocks": number; "Shared Read Blocks": number }
      "Planning Time": number
      "Execution Time": number
    }
    expect(json.Plan).toBe(explained.plan)
    expect(explained.planningMs).toBe(json["Planning Time"])
    expect(explained.executionMs).toBe(json["Execution Time"])
    expect(explained.sharedBlocks).toBe(
      explained.plan["Shared Hit Blocks"] + explained.plan["Shared Read Blocks"],
    )
    expect(explained.planningSharedBlocks).toBe(
      json.Planning["Shared Hit Blocks"] + json.Planning["Shared Read Blocks"],
    )
    // Scanning a catalog reads at least one block of it.
    expect(explained.sharedBlocks).toBeGreaterThan(0)
  })

  it("finds the nodes of the plan, the root first and each node before the nodes under it", async () => {
    const explained = await testTransaction(() =>
      explainStatement(
        database,
        createStatement(
          "SELECT * FROM generate_series(1, 3) AS a CROSS JOIN generate_series(1, $1::integer) AS b",
          ["3"],
        ),
        { plan: "generic" },
      ),
    )

    expect(explained.findNodes(() => true).map(node => node["Node Type"])).toEqual([
      "Nested Loop",
      "Function Scan",
      "Function Scan",
    ])
    expect(explained.findNodes(node => node["Node Type"] === "Nested Loop")).toEqual([
      explained.plan,
    ])
    // The search goes on under a node that does not match.
    const [outer, inner] = explained.plan.Plans!
    expect(explained.findNodes(node => node["Node Type"] === "Function Scan")).toEqual([
      outer!,
      inner!,
    ])
    expect(explained.findNodes(node => node["Node Type"] === "Seq Scan")).toEqual([])
  })
})

describe("explaining statements whose cleanup fails", () => {
  /** Output of `EXPLAIN` of a statement that the recording driver answers with. */
  const output = JSON.stringify([
    {
      Plan: { "Node Type": "Result", "Shared Hit Blocks": 0, "Shared Read Blocks": 0 },
      Planning: { "Shared Hit Blocks": 0, "Shared Read Blocks": 0 },
      "Planning Time": 0.01,
      "Execution Time": 0.01,
    },
  ])
  const statement = createStatement("SELECT 1")
  const executionError = new Error("execution failed")
  const deallocationError = new Error("deallocation failed")
  const rollbackError = new Error("rollback failed")

  /** Explains `statement` on a database of a recording driver that fails the statements that `fail` names by their first words. */
  function explainFailing(fail: (statement: SqlStatement) => Error | undefined) {
    const { driver } = createRecordingDriver({
      respond: statement => {
        const error = fail(statement)
        if (error) {
          throw error
        }
        return statement.text.startsWith("EXPLAIN") ? { rows: [[output]] } : {}
      },
    })
    return getRejection(
      explainStatement(createDatabase({ driver }), statement, { plan: "generic" }),
    )
  }

  it("rejects with the error of a deallocation that fails after the execution", async () => {
    expect(
      await explainFailing(s => (s.text.startsWith("DEALLOCATE") ? deallocationError : undefined)),
    ).toBe(deallocationError)
  })

  it("rejects with the error of a deallocation that fails after a failed execution, suppressing the error of the execution", async () => {
    const error = await explainFailing(s =>
      s.text.startsWith("EXPLAIN")
        ? executionError
        : s.text.startsWith("DEALLOCATE")
          ? deallocationError
          : undefined,
    )

    expect(error).toBeInstanceOf(SuppressedError)
    expect((error as SuppressedError).error).toBe(deallocationError)
    expect((error as SuppressedError).suppressed).toBe(executionError)
  })

  it("rejects with the error of a rollback that fails after the execution", async () => {
    expect(await explainFailing(s => (s.text === "ROLLBACK" ? rollbackError : undefined))).toBe(
      rollbackError,
    )
  })

  it("rejects with the error of a rollback that fails after a failed execution, suppressing the error of the execution", async () => {
    const error = await explainFailing(s =>
      s.text.startsWith("EXPLAIN")
        ? executionError
        : s.text === "ROLLBACK"
          ? rollbackError
          : undefined,
    )

    expect(error).toBeInstanceOf(SuppressedError)
    expect((error as SuppressedError).error).toBe(rollbackError)
    expect((error as SuppressedError).suppressed).toBe(executionError)
  })
})
