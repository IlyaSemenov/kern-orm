import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { Database } from "kern-db"

import { describePostgres } from "../../testing/postgres"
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
    [{ when: true }, "when must be a string"],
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

/** Gives the modes of the triggers of table `table` of schema `schema` as `pg_trigger.tgenabled` gives them, by the names of the triggers. */
async function readTriggerModes(
  database: Database,
  schema: string,
  table: string,
): Promise<Record<string, string>> {
  const { rows } = await database.execute({
    text: `SELECT trigger.tgname, trigger.tgenabled::text
FROM pg_catalog.pg_trigger AS trigger
JOIN pg_catalog.pg_class AS class ON class.oid = trigger.tgrelid
JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
WHERE namespace.nspname = $1 AND class.relname = $2 AND NOT trigger.tgisinternal`,
    parameters: [schema, table],
  })
  return Object.fromEntries(rows.map(row => [row[0]!, row[1]!]))
}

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
      expect(await readTriggerModes(database, schemaName, "Job")).toEqual({
        "Job Deleted": "O",
        "Job Inserted": "D",
        "Job Updated": "D",
      })
      expect(await write(`INSERT INTO "Job" VALUES (1, 'pending', 10, 'default')`)).toEqual([])

      await rollback(database, history, { schemaName })
      expect(await readTriggerModes(database, schemaName, "Job")).toEqual({ "Job Deleted": "O" })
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
      expect(await readTriggerModes(database, schemaName, "Job")).toEqual({
        "Job Deleted": "O",
        "Job Inserted": "O",
        "Job Updated": "O",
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
      expect(await readTriggerModes(database, schemaName, "Job")).toEqual({
        "Job Deleted": "O",
        "Job Inserted": "A",
        "Job Updated": "O",
      })
      expect(await write(`INSERT INTO "Job" VALUES (1, 'pending', 10, 'default')`)).toEqual([
        "Job Inserted it's inserted",
      ])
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
