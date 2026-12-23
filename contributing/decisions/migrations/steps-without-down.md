# Rejecting the rollback of a step without `down`

A step without `down` can mean that a rollback has nothing to undo, that the change cannot be undone, or that its author forgot `down`.
The author marks the first case with `down: null`, and `rollback` skips such a step:

```ts
defineMigration([
  addColumn("form", "slug", "text"),
  { up: "UPDATE form SET slug = lower(name)", down: null },
])
```

A step without `down` makes its migration irreversible: `migrate` applies it, and `rollback` and `redo` reject before they change anything when they reach it.
`verifyMigrations` applies it without rolling it back.

The design gives up the short form of a data change with nothing to undo, which needs an explicit `down: null`, and a rollback of every migration when one that it must undo has a step without `down`.
The verification may miss a forgotten `down`; the first rollback that must undo the migration then rejects with the step that lacks `down` and leaves the target as it was.

## Skipping a step without `down`

`rollback` could skip the step and record the migration as not applied, so that data changes need no property.
The records would then tell that a migration is undone whose changes stay: the next `migrate` fails on a table that exists, or runs a change of data twice, such as `UPDATE item SET price = price * 100`, without an error.
`verifyMigrations` compares structures, so it would miss such a change of data.

## Skipping a migration without `down` and keeping it applied

`rollback` could leave an irreversible migration recorded as applied and undo the migrations before it, as Kysely does.
The earlier migrations would be undone from under it, and the records would have a gap, which `migrate` rejects as a pending migration before an applied one.

## `down: false`

`false` could mark a step with nothing to undo.
node-pg-migrate gives `down = false` the opposite meaning, a migration whose rollback rejects.

## An empty function

`down: async () => {}` skips a step without a value of its own, and works as any function.
It does not read as a statement that there is nothing to undo, and `combineSteps` would turn the scripts beside it into a function.

## Rejecting a step without `down` in the verification

`verifyMigrations` could reject a step without `down`, so that a forgotten `down` fails in a test, and take the keys of the migrations that cannot be undone in an option.
The option would repeat what the migration already tells, since `down: null` marks the other case.
