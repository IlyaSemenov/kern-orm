# A pair of steps of `recreateFunction`

`recreateFunction` gives two steps, one that drops a function and one that creates it of another definition with the owner and the privileges that it had, and a migration puts them around the steps that the function must not exist for:

```ts
const [dropEnqueue, createEnqueue] = recreateFunction(previousEnqueue, enqueue)
const [dropCheckEnqueue, createCheckEnqueue] = recreateFunction(previousCheckEnqueue, checkEnqueue)

export default defineMigration([
  dropEnqueue,
  dropCheckEnqueue,
  alterTable("job", { addColumns: { priority: "smallint NOT NULL DEFAULT 0" } }),
  createCheckEnqueue,
  createEnqueue,
])
```

A migration with nothing between them takes the pair as its steps, `defineMigration(recreateFunction(from, to))`, or spreads it among others.

The step that drops saves the owner and the privileges in a setting local to the transaction, and the step that creates restores them from it.

The design gives up a helper that is one step: a migration destructures the pair, and the step that creates fails when its migration lacks the step that drops.

## One step that takes the steps between

A helper could take the functions with the steps that run while they do not exist, and build one step that drops the functions in order, runs the steps, and creates the functions in reverse order:

```ts
recreateFunctions(
  [
    [previousEnqueue, enqueue],
    [previousCheckEnqueue, checkEnqueue],
  ],
  [alterTable("job", { addColumns: { priority: "smallint NOT NULL DEFAULT 0" } })],
)
```

The owner and the privileges would stay in the variables of one change, without a setting, and no step could run without its pair.
The steps of the migration would nest in the helper, a `MigrationError` would give the position of the helper rather than of the step that failed in it, and steps before and after the functions that depend on each other could not interleave with them.

## Options of `dropFunction` and `createFunction`

`dropFunction` could take an option that saves the privileges, and `createFunction` one that restores them.
Rollback of the step that creates saves the privileges of the new function, which rollback of the step that drops restores, so each step needs both definitions:

```ts
dropFunction(previousEnqueue, { privilegesFor: enqueue })
createFunction(enqueue, { privilegesOf: previousEnqueue })
```

A migration would name each pair twice, once in each step, and keep the two in agreement.

## State of the process

The steps could be functions that keep the owner and the privileges in a variable that they share, without a setting.
A history loads a migration once, so calls that migrate at once in one process, such as of several tenants, would share the variable, and one would restore the privileges that another saved.

## A temporary table

The step that drops could save the owner and the privileges in a temporary table that the transaction drops.
Creating one requires the `TEMPORARY` privilege on the database, which a database may revoke from the role of the migrations, and a setting requires none.
