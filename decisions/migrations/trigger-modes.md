# Modes of triggers apart from their definitions

A trigger definition has no mode: `createTrigger` creates the trigger enabled, as `CREATE TRIGGER` does, and `changeTriggerModes` changes the modes of named triggers of one table from the modes before the change, which its rollback restores.
`buildTriggerModesSql` builds the same `ALTER TABLE` as SQL text for code that runs outside a migration, such as a package that enables its triggers by a setting of the application, and `readTriggerModes` reads the modes that such code compares with the setting:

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

```ts
await database.script(buildTriggerModesSql("job", { job_updated: "enabled" }, { schema: "jobs" }))
```

The mode of a trigger is state that application code may change after the migrations have run, such as by a setting of a package, while a definition is a fixed artifact of the migration that exported it.
A migration that changes a mode names the mode before the change, which its rollback sets, and one way expresses a mode in a migration and in application code.

The design gives up the shortest migration that creates a trigger disabled, and a `dropTrigger` that creates a trigger in a mode other than `"enabled"` on rollback by itself: a migration that drops such a trigger changes its mode to `"enabled"` in a step before, whose rollback sets the mode that it names after `dropTrigger` creates the trigger again.

## A mode in the definition

A definition could give the mode of the trigger, such as `mode: "disabled"`, which `createTrigger` would set after `CREATE TRIGGER` and the rollback of `dropTrigger` would restore:

```ts
export const jobInserted = defineTrigger("job", "job_inserted", {
  timing: "after",
  events: ["insert"],
  forEach: "row",
  function: "notify_job",
  mode: "disabled",
})

export default defineMigration([createTrigger(jobInserted), createTrigger(jobUpdated)])
```

A migration would create a trigger disabled without a step of its own, and dropping a trigger would restore its mode without one.
The mode of the definition would be that of its migration, while application code may change the mode later, so the rollback of a later `dropTrigger` would restore the mode of the definition rather than the one the trigger had, unless the migration defines the trigger again with that mode.
A mode would then be expressed both by the definition and by `changeTriggerModes`, which a migration still needs to change the mode of an existing trigger.

## A function that changes the modes on a target

Application code could call a function of the migrator that takes a target, such as `setTriggerModes(target, "job", modes, { schemaName })`, which would resolve the schema of the target as `migrate` does and run the statement.
The code would neither build nor run SQL itself.
Code that changes modes by a setting reads the modes first with `readTriggerModes` and decides which to change, such as to keep a trigger that fires `"always"`, in a transaction of its own database; a statement that it runs itself joins that transaction, and the function would duplicate the resolution of the target and of its schema that the code has already done.
`readTriggerModes` takes a database rather than a target for the same reason.

## A fragment of `kern-db` rather than SQL text

`buildTriggerModesSql` could return a SQL fragment, which the template of `database.query` or `script` would take.
A database of another copy of `kern-db` than the one of the migrator rejects such a fragment, while SQL text runs on any database, as the steps of the helpers do.
