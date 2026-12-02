# Triggers

Create and drop PostgreSQL triggers in migrations, and control when they fire from migrations or application code.

## Create a trigger

Create the trigger function with [`createFunction`](./functions), without parameters and with `RETURNS trigger`, and define the trigger with `defineTrigger`: its table, its name, and its options.
Export the definition from the module of the migration and pass it to `createTrigger`; a later migration that drops the trigger imports the definition:

```ts [src/migrations/0007_create_job_triggers.ts]
import { createTrigger, defineMigration, defineTrigger } from "kern-migrations"

import { notifyJob } from "./0006_create_notify_job.ts"

export const jobInserted = defineTrigger("job", "job_inserted", {
  timing: "after",
  events: ["insert"],
  forEach: "row",
  when: "NEW.state = 'pending'",
  function: notifyJob.name,
})

export const jobUpdated = defineTrigger("job", "job_updated", {
  timing: "after",
  events: [{ update: ["state", "run_at", "queue"] }],
  forEach: "row",
  when: `NEW.state = 'pending' AND (
    OLD.state IS DISTINCT FROM NEW.state
    OR NEW.run_at < OLD.run_at
    OR NEW.queue IS DISTINCT FROM OLD.queue
  )`,
  function: notifyJob.name,
})

export default defineMigration([createTrigger(jobInserted), createTrigger(jobUpdated)])
```

The options are:

- `timing`: `"before"`, `"after"`, or `"instead of"`, which is for a view.
- `events`: the events that fire the trigger, any of `"insert"`, `"update"`, `"delete"`, and `"truncate"`, or `{ update: columns }` for an update of any of the columns.
- `forEach`: `"row"` to fire the trigger for each row that a statement changes, or `"statement"` to fire it once for the statement.
- `when`: the SQL condition that fires the trigger only when it is true, such as `"NEW.state = 'pending'"`; the condition of a trigger for each row can reference `NEW` on insert and update and `OLD` on update and delete, and that of a trigger for each statement neither.
- `function`: the name of the trigger function.
- `arguments`: strings that the function receives, such as in `TG_ARGV` of PL/pgSQL.

Rolling back drops the trigger alone: the function and the other triggers of the table stay.

## Create a trigger disabled

To create a trigger that application code enables later, change its mode in the same migration with `changeTriggerModes`:

```ts
export default defineMigration([
  createTrigger(jobInserted),
  createTrigger(jobUpdated),
  changeTriggerModes("job", {
    job_inserted: ["enabled", "disabled"],
    job_updated: ["enabled", "disabled"],
  }),
])
```

The steps run in the transaction of the migration, so no write fires the triggers before they are disabled.

## Change the mode of a trigger

Pass `changeTriggerModes` the mode of each trigger before and after the change by its name.
It changes the modes of these triggers in one `ALTER TABLE`, and keeps the modes of the other triggers of the table; rolling back changes them back to the modes before the change.
Give the modes that the triggers have before the change: the step sets the modes without checking them, so rolling back gives the triggers the modes that it names.

The mode tells when a trigger fires, by the setting `session_replication_role` of the session that writes:

- `"enabled"`: in the modes `origin`, the default, and `local`, as a trigger that `createTrigger` creates.
- `"replica"`: in the mode `replica`, such as for the writes of logical replication.
- `"always"`: in every mode.
- `"disabled"`: never.

On a partitioned table, the change of a trigger also changes its clones on the partitions, and rolling back gives them the mode before the change of the trigger.

## Read and change the modes from application code

To read the modes of the triggers of a table, such as to decide whether to rely on them, call `readTriggerModes` of a database.
To enable or disable triggers after the migrations have run, such as by a setting of your application or package, also build the statement that changes them with `buildTriggerModesSql` and run it with `script` of the database:

```ts [src/notifications.ts]
import type { MigrationTarget, TriggerMode } from "kern-migrations"
import { buildTriggerModesSql, getTargetDatabase, readTriggerModes } from "kern-migrations"

export async function enableJobNotifications(target: MigrationTarget) {
  const database = getTargetDatabase(target)
  await database.ensureTransaction(async () => {
    const modes = await readTriggerModes(database, "job", { schema: "jobs" })
    const changes: Record<string, TriggerMode> = {}
    for (const trigger of ["job_inserted", "job_updated"]) {
      // Triggers that ordinary writes do not fire: disabled, or enabled only for replication.
      if (modes[trigger] === "disabled" || modes[trigger] === "replica") {
        changes[trigger] = "enabled"
      }
    }
    if (Object.keys(changes).length === 0) {
      return
    }
    await database.script(buildTriggerModesSql("job", changes, { schema: "jobs" }))
  })
}
```

`readTriggerModes` gives the mode of each trigger of the table by its name, in the shape that `buildTriggerModesSql` takes.
`schema` qualifies the name of the table, since the code runs outside a migration, whose search path gives the schema of the table; without it, the table resolves by the search path of the session.
`readTriggerModes` and `database.script` run in the current transaction of the database, if any, so the change commits or rolls back with it, and a later `readTriggerModes` in the transaction gives the modes that it set.
See [Run statements of your own](../package-migrations#run-statements-of-your-own) for the database that `getTargetDatabase` gives.

`readTriggerModes` reads the catalog of PostgreSQL alone, so it needs no privilege on the table, such as for a role that only reads and writes its rows, and it waits for no lock of the table, also while an `ALTER TABLE` of another session waits for one.
It gives the triggers that you create, but not the internal triggers of PostgreSQL, such as those of foreign keys; on a partitioned table, it gives the triggers of the table itself, not their clones on the partitions.
It throws when the table does not exist or its name resolves to a relation that cannot have triggers, such as an index, without aborting the transaction.
The record has no prototype, so `modes[trigger]` gives `undefined` for a trigger that the table lacks, also for a name such as `toString`.
Check whether the record has a trigger with `Object.hasOwn(modes, trigger)` or `trigger in modes`: it has no `hasOwnProperty` method.

The statement of `buildTriggerModesSql` sets the modes of the named triggers in one `ALTER TABLE`, and keeps the modes of the other triggers of the table.
`ALTER TABLE` locks the table until the end of its transaction and blocks writes to it meanwhile, also when the triggers already have the modes that it sets, so skip the statement when nothing changes, as the example does, and keep its transaction short.
The role that runs the statement must own the table.

## Drop a trigger

Import the definition of the trigger from the migration that created it and pass it to `dropTrigger`: rolling back creates the trigger again from it.

Rolling back creates the trigger enabled.
To create it again in another mode, such as disabled, as the migration that created it did, change the mode to `"enabled"` in a step before the one of `dropTrigger`:

```ts [src/migrations/0012_drop_job_triggers.ts]
import { changeTriggerModes, defineMigration, dropTrigger } from "kern-migrations"

import { jobInserted, jobUpdated } from "./0007_create_job_triggers.ts"

export default defineMigration([
  changeTriggerModes("job", {
    job_inserted: ["disabled", "enabled"],
    job_updated: ["disabled", "enabled"],
  }),
  dropTrigger(jobInserted),
  dropTrigger(jobUpdated),
])
```

Rolling back then gives the triggers the modes that the step names, whatever modes they had before the migration, such as after application code enabled them.
