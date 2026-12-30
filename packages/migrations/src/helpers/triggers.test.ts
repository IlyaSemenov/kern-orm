import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createDatabase, literal, sql } from "kern-db"
import { waitForLockedStatement } from "kern-db/testing"

import { describePooledPostgres, describePostgres } from "../../testing/postgres"
import { createRejectingDriver } from "../../testing/rejecting-driver"
import { defineMigrations } from "../history"
import { migrate, rollback } from "../migrate"
import { verifyMigrations } from "../verification/verify"

import { createFunction, defineFunction } from "./functions"
import { createTable } from "./tables"
import { applyStep } from "./testing"
import {
  buildTriggerModesSql,
  changeTriggerModes,
  createTrigger,
  defineTrigger,
  dropTrigger,
  readTriggerModes,
} from "./triggers"
import { createView, defineView } from "./views"

// Trigger function that records the name of each trigger that fires it and its first argument in table `fired` of the schema it was created in.
const recordFired = defineFunction(
  "record fired",
  {},
  `RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  INSERT INTO fired VALUES (TG_NAME, TG_ARGV[0]);
  RETURN NULL;
END
$$`,
)

const jobInserted = defineTrigger("Job", "Job Inserted", {
  timing: "after",
  events: ["insert"],
  forEach: "row",
  when: "NEW.state = 'pending'",
  function: recordFired.name,
  arguments: ["it's inserted"],
})

const jobUpdated = defineTrigger("Job", "Job Updated", {
  timing: "after",
  events: [{ update: ["state", "runAt", "queue"] }],
  forEach: "row",
  when: `NEW.state = 'pending' AND (
  OLD.state IS DISTINCT FROM NEW.state
  OR NEW."runAt" < OLD."runAt"
  OR NEW.queue IS DISTINCT FROM OLD.queue
) -- became pending, earlier, or moved`,
  function: recordFired.name,
})

// Trigger of the same table that the tests of `Job Inserted` and `Job Updated` must not change.
const jobDeleted = defineTrigger("Job", "Job Deleted", {
  timing: "after",
  events: ["delete"],
  forEach: "row",
  function: recordFired.name,
})

const createJob = createTable("Job", {
  id: "integer",
  state: "text NOT NULL",
  runAt: "integer",
  queue: "text",
})

const createFired = createTable("fired", {
  trigger: "text",
  argument: "text",
})

// SQL of the table `Job` with the trigger function and the trigger `Job Deleted`, for the steps of `applyStep`.
const setupJob = `
CREATE TABLE "Job" (id integer, state text NOT NULL, "runAt" integer, queue text);
CREATE TABLE fired (trigger text, argument text);
${createFunction(recordFired).up as string};
${createTrigger(jobDeleted).up as string};
`

describe("defineTrigger", () => {
  it("gives the table, the name, and the options of a trigger", () => {
    expect(jobDeleted).toEqual({
      table: "Job",
      name: "Job Deleted",
      timing: "after",
      events: ["delete"],
      forEach: "row",
      function: "record fired",
    })
  })

  it("keeps a fragment of the condition as its text", () => {
    expect(
      defineTrigger("job", "job_pending", {
        timing: "after",
        events: ["update"],
        forEach: "row",
        when: sql`NEW.state = ${literal("pending")}`,
        function: "record_fired",
      }).when,
    ).toBe("NEW.state = 'pending'")
  })

  it("throws for an empty name", () => {
    expect(
      getThrownError(() =>
        defineTrigger("Job", "", {
          timing: "after",
          events: ["delete"],
          forEach: "row",
          function: "f",
        }),
      ),
    ).toEqual(new TypeError("identifier() takes names as non-empty strings"))
  })

  it("throws for an unknown option, such as a misspelled when, which the trigger would lack", () => {
    expect(
      getThrownError(() =>
        defineTrigger("Job", "t", {
          timing: "after",
          events: ["insert"],
          forEach: "row",
          wehn: "NEW.state = 'pending'",
          function: "f",
        } as never),
      ),
    ).toEqual(new Error("Invalid trigger t of table Job: unknown option wehn"))
    expect(
      getThrownError(() => defineTrigger("Job", "t", { ...jobDeleted, table: "Other" } as never)),
    ).toEqual(new Error("Invalid trigger t of table Job: unknown option table"))
  })
})

describe("createTrigger", () => {
  it("creates a trigger of quoted names on update of columns with a condition, and drops it", () => {
    expect(createTrigger(jobUpdated)).toEqual({
      up: `CREATE TRIGGER "Job Updated"
AFTER UPDATE OF "state", "runAt", "queue" ON "Job"
FOR EACH ROW
WHEN (NEW.state = 'pending' AND (
  OLD.state IS DISTINCT FROM NEW.state
  OR NEW."runAt" < OLD."runAt"
  OR NEW.queue IS DISTINCT FROM OLD.queue
) -- became pending, earlier, or moved
)
EXECUTE FUNCTION "record fired"()`,
      down: 'DROP TRIGGER "Job Updated" ON "Job"',
    })
  })

  it("passes the arguments of the function as string literals", () => {
    expect(createTrigger(jobInserted).up).toEqual(`CREATE TRIGGER "Job Inserted"
AFTER INSERT ON "Job"
FOR EACH ROW
WHEN (NEW.state = 'pending')
EXECUTE FUNCTION "record fired"('it''s inserted')`)
  })

  it("creates a trigger of several events for each statement", () => {
    expect(
      createTrigger(
        defineTrigger("Job", "audit", {
          timing: "before",
          events: ["insert", { update: ["state"] }, "delete", "truncate"],
          forEach: "statement",
          function: "audit",
          arguments: ["a", "b"],
        }),
      ).up,
    ).toEqual(`CREATE TRIGGER "audit"
BEFORE INSERT OR UPDATE OF "state" OR DELETE OR TRUNCATE ON "Job"
FOR EACH STATEMENT
EXECUTE FUNCTION "audit"('a', 'b')`)
  })

  it("creates a trigger instead of a change of a view", () => {
    expect(
      createTrigger(
        defineTrigger("public_job", "update_job", {
          timing: "instead of",
          events: ["update"],
          forEach: "row",
          function: "update_job",
        }),
      ).up,
    ).toEqual(`CREATE TRIGGER "update_job"
INSTEAD OF UPDATE ON "public_job"
FOR EACH ROW
EXECUTE FUNCTION "update_job"()`)
  })

  it.each([
    [{ timing: "around" }, "timing must be before, after, or instead of"],
    [{ forEach: "toString" }, "forEach must be row or statement"],
    [{ events: [] }, "events must be a non-empty array"],
    [
      { events: ["select"] },
      "each event must be insert, update, delete, truncate, or { update: columns }",
    ],
    [
      { events: [{ update: ["state"], delete: [] }] },
      "each event must be insert, update, delete, truncate, or { update: columns }",
    ],
    [{ events: ["insert", "insert"] }, "event insert is repeated"],
    [{ events: ["update", { update: ["state"] }] }, "event update is repeated"],
    [{ events: [{ update: [] }] }, "the columns of update must be a non-empty array"],
    [{ events: [{ update: ["state", "state"] }] }, "column state of update is repeated"],
    [{ when: true }, "when must be a string or a SQL fragment"],
    [{ arguments: [1] }, "arguments must be an array of strings"],
    [{ events: ["truncate"] }, "a truncate trigger must be for each statement"],
    [{ timing: "instead of", forEach: "statement" }, "an instead of trigger must be for each row"],
    [{ timing: "instead of", when: "true" }, "an instead of trigger takes no when"],
    [
      { timing: "instead of", events: [{ update: ["state"] }] },
      "an instead of trigger takes no columns of update",
    ],
  ])("throws for an invalid option %j", (options, problem) => {
    const definition = {
      table: "Job",
      name: "t",
      timing: "after",
      events: ["insert"],
      forEach: "row",
      function: "f",
      ...options,
    }
    expect(getThrownError(() => createTrigger(definition as never))).toEqual(
      new Error(`Invalid trigger t of table Job: ${problem}`),
    )
  })

  it("throws for an unknown property of a definition written as an object", () => {
    expect(
      getThrownError(() => createTrigger({ ...jobDeleted, mode: "disabled" } as never)),
    ).toEqual(new Error("Invalid trigger Job Deleted of table Job: unknown option mode"))
  })
})

describe("dropTrigger", () => {
  it("drops a trigger, and creates it again as createTrigger does", () => {
    const step = createTrigger(jobUpdated)
    expect(dropTrigger(jobUpdated)).toEqual({ up: step.down!, down: step.up })
  })

  it("throws for a repeated column before it drops the trigger, whose rollback could not create it again", () => {
    expect(
      getThrownError(() =>
        dropTrigger({ ...jobUpdated, events: [{ update: ["state", "state"] }] }),
      ),
    ).toEqual(
      new Error("Invalid trigger Job Updated of table Job: column state of update is repeated"),
    )
  })
})

describe("buildTriggerModesSql", () => {
  it("sets the modes of the triggers in one ALTER TABLE of the table qualified with its schema", () => {
    expect(
      buildTriggerModesSql(
        "Job",
        { "Job Inserted": "enabled", "Job Updated": "always", audit: "replica", other: "disabled" },
        { schema: "Job Schema" },
      ),
    ).toEqual(
      'ALTER TABLE "Job Schema"."Job" ENABLE TRIGGER "Job Inserted", ENABLE ALWAYS TRIGGER "Job Updated", ENABLE REPLICA TRIGGER "audit", DISABLE TRIGGER "other"',
    )
  })

  it("names the table without a schema by default", () => {
    expect(buildTriggerModesSql("Job", { "Job Inserted": "disabled" })).toEqual(
      'ALTER TABLE "Job" DISABLE TRIGGER "Job Inserted"',
    )
  })

  it("throws for empty modes and for an unknown mode", () => {
    expect(getThrownError(() => buildTriggerModesSql("Job", {}))).toEqual(
      new Error("Cannot set the modes of the triggers of table Job: the modes are empty"),
    )
    expect(getThrownError(() => buildTriggerModesSql("Job", { t: "toString" as never }))).toEqual(
      new Error(
        "Cannot set the modes of the triggers of table Job: mode toString of trigger t must be enabled, replica, always, or disabled",
      ),
    )
  })

  it("throws for schemaName in place of schema", () => {
    expect(
      getThrownError(() =>
        buildTriggerModesSql("Job", { t: "enabled" }, { schemaName: "Job Schema" } as never),
      ),
    ).toEqual(new TypeError('buildTriggerModesSql has no option "schemaName"'))
  })
})

describe("readTriggerModes", () => {
  it("rejects schemaName in place of schema without a statement", async () => {
    const database = createDatabase({ driver: createRejectingDriver() })

    await expect(
      readTriggerModes(database, "Job", { schemaName: "Job Schema" } as never),
    ).rejects.toEqual(new TypeError('readTriggerModes has no option "schemaName"'))
  })
})

describe("changeTriggerModes", () => {
  it("changes the modes of the triggers in one ALTER TABLE, and changes them back", () => {
    expect(
      changeTriggerModes("Job", {
        "Job Inserted": ["enabled", "disabled"],
        "Job Updated": ["always", "replica"],
      }),
    ).toEqual({
      up: 'ALTER TABLE "Job" DISABLE TRIGGER "Job Inserted", ENABLE REPLICA TRIGGER "Job Updated"',
      down: 'ALTER TABLE "Job" ENABLE TRIGGER "Job Inserted", ENABLE ALWAYS TRIGGER "Job Updated"',
    })
  })

  it("changes a trigger named __proto__", () => {
    expect(
      changeTriggerModes("Job", {
        ["__proto__"]: ["enabled", "disabled"],
        audit: ["disabled", "enabled"],
      }),
    ).toEqual({
      up: 'ALTER TABLE "Job" DISABLE TRIGGER "__proto__", ENABLE TRIGGER "audit"',
      down: 'ALTER TABLE "Job" ENABLE TRIGGER "__proto__", DISABLE TRIGGER "audit"',
    })
  })

  it("throws for empty changes, for a change to the same mode, for a change without both modes, and for an unknown mode", () => {
    expect(getThrownError(() => changeTriggerModes("Job", {}))).toEqual(
      new Error("Cannot set the modes of the triggers of table Job: the modes are empty"),
    )
    expect(getThrownError(() => changeTriggerModes("Job", { t: ["enabled", "enabled"] }))).toEqual(
      new Error(
        "Cannot change the mode of trigger t of table Job: it changes from mode enabled to the same mode",
      ),
    )
    expect(getThrownError(() => changeTriggerModes("Job", { t: ["enabled"] as never }))).toEqual(
      new Error(
        "Cannot change the mode of trigger t of table Job: give its modes before and after the change",
      ),
    )
    expect(
      getThrownError(() => changeTriggerModes("Job", { t: ["enabled", "off" as never] })),
    ).toEqual(
      new Error(
        "Cannot set the modes of the triggers of table Job: mode off of trigger t must be enabled, replica, always, or disabled",
      ),
    )
  })
})

describePostgres("trigger helpers in PostgreSQL", ({ database, testTransaction }) => {
  // Schema of a consumer that chooses it when it migrates, with a name that requires quotes.
  const schemaName = "Job Schema"

  const history = defineMigrations({
    "0001_create_job": [
      createJob,
      createFired,
      createFunction(recordFired),
      createTrigger(jobDeleted),
    ],
    "0002_create_job_triggers": [
      createTrigger(jobInserted),
      createTrigger(jobUpdated),
      changeTriggerModes("Job", {
        "Job Inserted": ["enabled", "disabled"],
        "Job Updated": ["enabled", "disabled"],
      }),
    ],
  })

  /** Runs SQL `text` of writes on the tables of schema `Job Schema`, and gives the triggers that fired, with their arguments, and empties the log. */
  async function write(text: string): Promise<string[]> {
    await database.transaction(() => database.script(text), {
      searchPath: [schemaName],
    })
    const { rows } = await database.execute({
      text: `DELETE FROM "${schemaName}".fired RETURNING concat_ws(' ', trigger, argument)`,
      parameters: [],
    })
    return rows.map(row => row[0]!)
  }

  it("verifyMigrations accepts a migration that creates two triggers disabled", async () => {
    await testTransaction(() => verifyMigrations(database, history))
  })

  it("migrate creates the triggers disabled in a schema chosen when it migrates, beside an unrelated trigger, and rollback drops only them", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
      expect(await write(`INSERT INTO "Job" VALUES (1, 'pending', 10, 'default')`)).toEqual([])

      await rollback(database, history, { schemaName })
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
      })
      expect(await write(`DELETE FROM "Job"`)).toEqual(["Job Deleted"])
    })
  })

  it("buildTriggerModesSql enables both triggers in one statement outside the search path of the schema, and they fire on the writes that meet their events and conditions", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      const statement = buildTriggerModesSql(
        "Job",
        { "Job Inserted": "enabled", "Job Updated": "enabled" },
        { schema: schemaName },
      )
      await database.script(statement)
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "enabled",
        "Job Updated": "enabled",
      })

      expect(
        await write(`
          INSERT INTO "Job" VALUES (1, 'pending', 10, 'default');
          INSERT INTO "Job" VALUES (2, 'active', 10, 'default');
        `),
      ).toEqual(["Job Inserted it's inserted"])
      // An update of a column other than those of the trigger, and updates of them that do not meet its condition.
      expect(
        await write(`
          UPDATE "Job" SET id = 3 WHERE id = 1;
          UPDATE "Job" SET "runAt" = 20 WHERE id = 3;
          UPDATE "Job" SET queue = 'other' WHERE id = 2;
          UPDATE "Job" SET state = 'active' WHERE id = 3;
        `),
      ).toEqual([])
      expect(await write(`UPDATE "Job" SET state = 'pending' WHERE id = 3`)).toEqual([
        "Job Updated",
      ])
      expect(await write(`UPDATE "Job" SET "runAt" = 5 WHERE id = 3`)).toEqual(["Job Updated"])
      expect(await write(`UPDATE "Job" SET queue = 'urgent' WHERE id = 3`)).toEqual(["Job Updated"])
    })
  })

  it("buildTriggerModesSql in a transaction that rolls back leaves the modes that the triggers had", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(
        buildTriggerModesSql(
          "Job",
          { "Job Inserted": "always", "Job Updated": "enabled" },
          { schema: schemaName },
        ),
      )
      const rolledBack = new Error("Roll back")
      await expect(
        database.transaction(async () => {
          await database.script(
            buildTriggerModesSql(
              "Job",
              { "Job Inserted": "disabled", "Job Updated": "disabled" },
              { schema: schemaName },
            ),
          )
          expect(await write(`INSERT INTO "Job" VALUES (1, 'pending', 10, 'default')`)).toEqual([])
          throw rolledBack
        }),
      ).rejects.toBe(rolledBack)
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "always",
        "Job Updated": "enabled",
      })
      expect(await write(`INSERT INTO "Job" VALUES (1, 'pending', 10, 'default')`)).toEqual([
        "Job Inserted it's inserted",
      ])
    })
  })

  it("readTriggerModes gives every mode of the triggers of a table qualified with its schema, without its internal triggers, also of a trigger named __proto__", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(`
        SET LOCAL search_path TO "${schemaName}";
        CREATE TABLE queue (name text PRIMARY KEY);
        ALTER TABLE "Job" ADD FOREIGN KEY (queue) REFERENCES queue;
        CREATE TRIGGER "__proto__" AFTER TRUNCATE ON "Job" FOR EACH STATEMENT EXECUTE FUNCTION "record fired"();
        ALTER TABLE "Job" ENABLE REPLICA TRIGGER "Job Inserted", ENABLE ALWAYS TRIGGER "Job Updated", DISABLE TRIGGER "__proto__";
        RESET search_path;
      `)
      const modes = await readTriggerModes(database, "Job", { schema: schemaName })
      expect(Object.entries(modes).toSorted()).toEqual([
        ["Job Deleted", "enabled"],
        ["Job Inserted", "replica"],
        ["Job Updated", "always"],
        ["__proto__", "disabled"],
      ])
      expect(modes["toString"]).toBeUndefined()
      // The foreign key gives the referenced table internal triggers alone.
      expect(await readTriggerModes(database, "queue", { schema: schemaName })).toEqual({})
    })
  })

  it("readTriggerModes resolves a table without a schema by the search path, in its order", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(
        `CREATE SCHEMA migrations_other; CREATE TABLE migrations_other."Job" (id integer)`,
      )
      expect(
        await database.transaction(() => readTriggerModes(database, "Job"), {
          searchPath: [schemaName, "migrations_other"],
        }),
      ).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
      expect(
        await database.transaction(() => readTriggerModes(database, "Job"), {
          searchPath: ["migrations_other", schemaName],
        }),
      ).toEqual({})
    })
  })

  it("readTriggerModes resolves a name by the functions and types of pg_catalog, also when the search path lists a schema of functions and types of the same names before it", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      // Functions that hide every table and reverse the order of the search path, and tables whose types hide the types of the casts.
      await database.script(`
        CREATE SCHEMA migrations_app;
        CREATE FUNCTION migrations_app.current_schemas(boolean) RETURNS name[] LANGUAGE sql RETURN '{}'::name[];
        CREATE FUNCTION migrations_app.array_position(anycompatiblearray, anycompatible) RETURNS integer LANGUAGE sql AS 'SELECT -pg_catalog.array_position($1, $2)';
        CREATE TABLE migrations_app.name (id integer);
        CREATE TABLE migrations_app.text (id integer);
        CREATE SCHEMA migrations_other;
        CREATE TABLE migrations_other."Job" (id integer);
      `)
      expect(
        await database.transaction(() => readTriggerModes(database, "Job"), {
          searchPath: ["migrations_app", "pg_catalog", schemaName, "migrations_other"],
        }),
      ).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
    })
  })

  it("readTriggerModes resolves schema pg_temp to the temporary table of the session, and a name without a schema by the place of pg_temp in the search path, as ALTER TABLE does", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(`
        CREATE TEMPORARY TABLE "Job" (id integer) ON COMMIT DROP;
        CREATE TRIGGER "Job Inserted" AFTER INSERT ON pg_temp."Job" FOR EACH ROW EXECUTE FUNCTION "${schemaName}"."record fired"();
      `)
      expect(await readTriggerModes(database, "Job", { schema: "pg_temp" })).toEqual({
        "Job Inserted": "enabled",
      })
      await database.script(
        buildTriggerModesSql("Job", { "Job Inserted": "replica" }, { schema: "pg_temp" }),
      )
      expect(
        await database.transaction(() => readTriggerModes(database, "Job"), {
          searchPath: [schemaName],
        }),
      ).toEqual({ "Job Inserted": "replica" })
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
      // The order of the search path of migrations, which lists pg_temp last.
      expect(
        await database.transaction(() => readTriggerModes(database, "Job"), {
          searchPath: [schemaName, "pg_temp"],
        }),
      ).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
    })
  })

  it("readTriggerModes gives the triggers of a partitioned table, not those of its partitions", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(`
        SET LOCAL search_path TO "${schemaName}";
        CREATE TABLE "Partitioned Job" (id integer) PARTITION BY LIST (id);
        CREATE TABLE "Partitioned Job 1" PARTITION OF "Partitioned Job" FOR VALUES IN (1);
        CREATE TRIGGER "Job Inserted" AFTER INSERT ON "Partitioned Job" FOR EACH ROW EXECUTE FUNCTION "record fired"();
        CREATE TRIGGER "Job 1 Inserted" AFTER INSERT ON "Partitioned Job 1" FOR EACH ROW EXECUTE FUNCTION "record fired"();
        ALTER TABLE "Partitioned Job 1" DISABLE TRIGGER "Job Inserted";
        RESET search_path;
      `)
      expect(await readTriggerModes(database, "Partitioned Job", { schema: schemaName })).toEqual({
        "Job Inserted": "enabled",
      })
      expect(await readTriggerModes(database, "Partitioned Job 1", { schema: schemaName })).toEqual(
        {
          "Job 1 Inserted": "enabled",
          "Job Inserted": "disabled",
        },
      )
    })
  })

  it("readTriggerModes throws for a missing table or schema and for a name of another kind of relation without aborting the transaction", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(`
        CREATE SCHEMA migrations_other;
        CREATE TABLE migrations_other.queue (id integer);
        CREATE INDEX "Job" ON migrations_other.queue (id);
      `)
      // One transaction, in which a later statement fails if a failed read aborted it.
      await database.transaction(
        async () => {
          await expect(
            readTriggerModes(database, "Missing", { schema: schemaName }),
          ).rejects.toEqual(
            new Error(
              "Cannot read the modes of the triggers of table Job Schema.Missing: the table does not exist",
            ),
          )
          await expect(
            readTriggerModes(database, "Job", { schema: "Missing Schema" }),
          ).rejects.toEqual(
            new Error(
              "Cannot read the modes of the triggers of table Missing Schema.Job: the table does not exist",
            ),
          )
          await expect(readTriggerModes(database, "Missing")).rejects.toEqual(
            new Error(
              "Cannot read the modes of the triggers of table Missing: the table does not exist",
            ),
          )
          // The index hides the table of the later schema, as in ALTER TABLE.
          await expect(readTriggerModes(database, "Job")).rejects.toEqual(
            new Error(
              "Cannot read the modes of the triggers of table Job: the name does not resolve to a table, view, or foreign table",
            ),
          )
          expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
            "Job Deleted": "enabled",
            "Job Inserted": "disabled",
            "Job Updated": "disabled",
          })
        },
        { searchPath: ["migrations_other", schemaName] },
      )
    })
  })

  it("readTriggerModes reads the triggers of a view and of a foreign table, and gives no modes for a table without triggers", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      await database.script(`
        SET LOCAL search_path TO "${schemaName}";
        CREATE VIEW "Public Job" AS SELECT id, state FROM "Job";
        CREATE FUNCTION "update public job"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
        CREATE TRIGGER "Public Job Updated" INSTEAD OF UPDATE ON "Public Job" FOR EACH ROW EXECUTE FUNCTION "update public job"();
        CREATE FOREIGN DATA WRAPPER migrations_wrapper;
        CREATE SERVER migrations_server FOREIGN DATA WRAPPER migrations_wrapper;
        CREATE FOREIGN TABLE "Remote Job" (id integer) SERVER migrations_server;
        CREATE TRIGGER "Remote Job Inserted" AFTER INSERT ON "Remote Job" FOR EACH ROW EXECUTE FUNCTION "record fired"();
        RESET search_path;
      `)
      expect(await readTriggerModes(database, "Public Job", { schema: schemaName })).toEqual({
        "Public Job Updated": "enabled",
      })
      expect(await readTriggerModes(database, "Remote Job", { schema: schemaName })).toEqual({
        "Remote Job Inserted": "enabled",
      })
      expect(await readTriggerModes(database, "fired", { schema: schemaName })).toEqual({})
    })
  })

  it("readTriggerModes sees the changes of modes in the current transaction and their rollback", async () => {
    await testTransaction(async () => {
      await migrate(database, history, { schemaName })
      const rolledBack = new Error("Roll back")
      await expect(
        database.transaction(async () => {
          const modes = await readTriggerModes(database, "Job", {
            schema: schemaName,
          })
          await database.script(
            buildTriggerModesSql("Job", { "Job Inserted": "enabled" }, { schema: schemaName }),
          )
          expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
            ...modes,
            "Job Inserted": "enabled",
          })
          throw rolledBack
        }),
      ).rejects.toBe(rolledBack)
      expect(await readTriggerModes(database, "Job", { schema: schemaName })).toEqual({
        "Job Deleted": "enabled",
        "Job Inserted": "disabled",
        "Job Updated": "disabled",
      })
    })
  })

  it("rolling back createTrigger drops the trigger, and keeps the function and the other triggers", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        createTrigger(jobUpdated),
        `${setupJob}; ${createTrigger(jobInserted).up as string}`,
      ),
    )
    expect(result.up).toContain(
      `trigger CREATE TRIGGER "Job Updated" AFTER UPDATE OF state, "runAt", queue ON migrations_helpers."Job" FOR EACH ROW WHEN (((new.state = 'pending'::text) AND ((old.state IS DISTINCT FROM new.state) OR (new."runAt" < old."runAt") OR (new.queue IS DISTINCT FROM old.queue)))) EXECUTE FUNCTION "record fired"()`,
    )
    expect(result.down).toEqual(result.before)
  })

  it("dropTrigger drops a trigger that SQL created, and its rollback creates the same trigger again", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        dropTrigger(jobInserted),
        `${setupJob}; CREATE TRIGGER "Job Inserted" AFTER INSERT ON "Job" FOR EACH ROW WHEN (NEW.state = 'pending') EXECUTE FUNCTION "record fired"('it''s inserted')`,
      ),
    )
    expect(result.up).not.toEqual(result.before)
    expect(result.down).toEqual(result.before)
  })

  it("changeTriggerModes changes the modes of the named triggers, and its rollback restores them, keeping the mode of another trigger", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        changeTriggerModes("Job", {
          "Job Inserted": ["always", "disabled"],
          "Job Updated": ["replica", "enabled"],
        }),
        `${setupJob};
        ${createTrigger(jobInserted).up as string};
        ${createTrigger(jobUpdated).up as string};
        ALTER TABLE "Job" ENABLE ALWAYS TRIGGER "Job Inserted", ENABLE REPLICA TRIGGER "Job Updated", DISABLE TRIGGER "Job Deleted"`,
      ),
    )
    const describeModes = (lines: string[]) =>
      lines
        .filter(line => line.startsWith("trigger "))
        .map(line =>
          line.replace(/^trigger CREATE TRIGGER ("[^"]+").*?( (DISABLED|ENABLE \w+))?$/s, "$1$2"),
        )
    expect(describeModes(result.before)).toEqual([
      '"Job Deleted" DISABLED',
      '"Job Inserted" ENABLE ALWAYS',
      '"Job Updated" ENABLE REPLICA',
    ])
    expect(describeModes(result.up)).toEqual([
      '"Job Deleted" DISABLED',
      '"Job Inserted" DISABLED',
      '"Job Updated"',
    ])
    expect(result.down).toEqual(result.before)
  })

  it("changeTriggerModes of a trigger of a partitioned table also changes its clones on the partitions, and its rollback changes them back", async () => {
    const result = await testTransaction(() =>
      applyStep(
        database,
        changeTriggerModes("Job", { "Job Inserted": ["enabled", "disabled"] }),
        `CREATE TABLE "Job" (id integer, state text NOT NULL) PARTITION BY LIST (id);
        CREATE TABLE "Job 1" PARTITION OF "Job" FOR VALUES IN (1);
        CREATE TABLE fired (trigger text, argument text);
        ${createFunction(recordFired).up as string};
        ${createTrigger(jobInserted).up as string}`,
      ),
    )
    const triggers = (lines: string[]) => lines.filter(line => line.startsWith("trigger "))
    const definition = `FOR EACH ROW WHEN ((new.state = 'pending'::text)) EXECUTE FUNCTION "record fired"('it''s inserted')`
    expect(triggers(result.up)).toEqual([
      `trigger CREATE TRIGGER "Job Inserted" AFTER INSERT ON migrations_helpers."Job 1" ${definition} DISABLED`,
      `trigger CREATE TRIGGER "Job Inserted" AFTER INSERT ON migrations_helpers."Job" ${definition} DISABLED`,
    ])
    expect(result.down).toEqual(result.before)
  })

  it("verifyMigrations accepts triggers for each statement and instead of a change of a view", async () => {
    const recordStatement = defineFunction(
      "record statement",
      {},
      `RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$`,
    )
    const updatePublicJob = defineFunction(
      "update public job",
      {},
      `RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`,
    )
    await testTransaction(() =>
      verifyMigrations(
        database,
        defineMigrations({
          "0001_create_job": [
            createJob,
            createFunction(recordStatement),
            createFunction(updatePublicJob),
            createView(defineView("public job", `SELECT id, state FROM "Job"`)),
          ],
          "0002_create_triggers": [
            createTrigger(
              defineTrigger("Job", "Job Truncated", {
                timing: "after",
                events: ["delete", "truncate"],
                forEach: "statement",
                function: recordStatement.name,
                arguments: ["truncated"],
              }),
            ),
            createTrigger(
              defineTrigger("public job", "Public Job Updated", {
                timing: "instead of",
                events: ["insert", "update"],
                forEach: "row",
                function: updatePublicJob.name,
              }),
            ),
          ],
        }),
      ),
    )
  })
})

describePooledPostgres("readTriggerModes beside other sessions", ({ database }) => {
  const schema = "migrations_trigger_modes"

  it("reads the modes under a role without privileges on the table while an ALTER TABLE of another session waits for its lock", async () => {
    const released = Promise.withResolvers<void>()
    const locked = Promise.withResolvers<void>()
    const operations: Promise<unknown>[] = []
    try {
      await database.script(`
        CREATE SCHEMA ${schema};
        CREATE TABLE ${schema}.job (id integer);
        CREATE FUNCTION ${schema}.notify_job() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
        CREATE TRIGGER job_inserted AFTER INSERT ON ${schema}.job FOR EACH ROW EXECUTE FUNCTION ${schema}.notify_job();
      `)
      const { rows } = await database.execute({
        text: `SELECT '${schema}.job'::regclass::oid`,
        parameters: [],
      })
      const tableOid = rows[0]![0]!
      // A transaction that writes rows, whose lock the ALTER TABLE waits for.
      const holding = database.transaction(async () => {
        await database.script(`LOCK TABLE ${schema}.job IN ROW EXCLUSIVE MODE`)
        locked.resolve()
        await released.promise
      })
      operations.push(holding)
      // A failure of the transaction before it locks the table ends the wait.
      await Promise.race([locked.promise, holding])
      const altered = database.script(
        buildTriggerModesSql("job", { job_inserted: "disabled" }, { schema }),
      )
      operations.push(altered)
      await waitForLockedStatement(database, 'DISABLE TRIGGER "job_inserted"')

      // The transaction rolls back the role; a failed assertion in it rejects with its own error.
      const rolledBack = new Error("Roll back")
      await database
        .transaction(async () => {
          // A lock of the table that waits would fail the read at the timeout rather than wait for the ALTER TABLE.
          await database.script(`
            CREATE ROLE migrations_trigger_reader;
            SET LOCAL ROLE migrations_trigger_reader;
            SET LOCAL lock_timeout = '1s';
          `)
          expect(await readTriggerModes(database, "job", { schema })).toEqual({
            job_inserted: "enabled",
          })
          // A lock that the read took and that does not wait, such as ACCESS SHARE, lasts until the transaction ends.
          const { rows } = await database.execute({
            text: "SELECT count(*) FROM pg_catalog.pg_locks WHERE pid = pg_backend_pid() AND locktype = 'relation' AND relation = $1::oid",
            parameters: [tableOid],
          })
          expect(rows[0]![0]).toBe("0")
          throw rolledBack
        })
        .catch((error: unknown) => {
          if (error !== rolledBack) {
            throw error
          }
        })

      released.resolve()
      await altered
      expect(await readTriggerModes(database, "job", { schema })).toEqual({
        job_inserted: "disabled",
      })
    } finally {
      released.resolve()
      await Promise.allSettled(operations)
      // Keeps PostgreSQL from sending a notice of each object that the drop cascades to.
      await database.script(`
        SET LOCAL client_min_messages = warning;
        DROP SCHEMA IF EXISTS ${schema} CASCADE;
      `)
    }
  })
})
