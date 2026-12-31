# Marking a step that cannot be undone

A step can lack a change that undoes it because a rollback has nothing to undo, because the change cannot be undone, or because its author forgot `down`.
The author marks the first case with `down: null` and the second with `irreversible: true`, and a step with neither is rejected by its type and when its migration loads:

```ts
defineMigration([
  addColumn("form", "slug", "text"),
  { up: "UPDATE form SET slug = lower(name)", down: null },
  { up: "DELETE FROM form WHERE archived", irreversible: true },
])
```

`rollback` skips a step with `down: null`, and `migrate` skips a step with `up: null`.
An irreversible step makes its migration irreversible: `migrate` applies it, `rollback` and `redo` reject before they change anything when they reach it, and `verifyMigrations` applies it without rolling it back.

The design gives up the short form of a step without `down`, and a rollback of every migration when one that it must undo is irreversible.

## A step without `down` as irreversible

A missing `down` could itself mean that the step cannot be undone, which needs no property.
A forgotten `down` would then turn off the check of the rollback of its whole migration in `verifyMigrations` without an error, and only the first rollback of the migration would tell.

## Rejecting a step without `down` only in the verification

`verifyMigrations` could reject a step without `down` and take the keys of the irreversible migrations in an option.
The option would keep a fact about a migration apart from it, and a history without such a test would not be checked.

## A value of `down`

- `down: "irreversible"` keeps one property for the rollback, but a string there is a SQL script: the type of `down` would accept a misspelled mark, which would then run as SQL.
- `down: false` rejects the rollback in node-pg-migrate too, but reads like `down: null`, which means the opposite.
- `down: irreversible`, a constant of `kern-migrations`, gives a type error that always names `down`, while that of a step with neither property may name `irreversible`.
  It needs an import in each such migration, and a value other than plain data.

## A mark of a change that a rollback leaves in place

A third mark could let a rollback skip a step whose change stays, such as the removal of a function that the application no longer needs, and tell `verifyMigrations` to accept the difference.
The migrations before it would then roll back from a schema that they did not leave: the `down` of the one that created the function fails, since the function is missing.
A `down` that creates the function again, as a drop helper gives, keeps both the rollback and its check.
Revisit it when a migration removes something that its `down` cannot build again and a rollback past it is still needed.

## Skipping an irreversible step

`rollback` could skip the step and record the migration as not applied.
The records would then tell that a migration is undone whose changes stay: the next `migrate` fails on a table that exists, or runs a change of data twice, such as `UPDATE item SET price = price * 100`, without an error.
`verifyMigrations` compares structures, so it would miss such a change of data.

## Skipping an irreversible migration and keeping it applied

`rollback` could leave an irreversible migration recorded as applied and undo the migrations before it, as Kysely does with a migration without `down`.
The earlier migrations would be undone from under it, and the records would have a gap, which `migrate` rejects as a pending migration before an applied one.

## An empty function for nothing to do

An empty function, such as `async () => {}`, in `up` or `down` needs no special value in the API.
It leaves the intent implicit, and `combineSteps` turns the SQL scripts of the same direction into a function.
