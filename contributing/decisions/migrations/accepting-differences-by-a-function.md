# Accepting differences of structures by a function

`checkStructure` takes `acceptDifference`, and `adoptOrCreate` takes `adopt.acceptDifference`, a function that decides about each difference between two structures:

```ts
checkStructure(actual, expected, {
  acceptDifference: difference =>
    difference.type === "unexpected" &&
    ((difference.object === "table" && difference.name === "form_backup") ||
      difference.object === "view"),
})
```

One rule covers installations that differ in ways that the project does not know one by one, such as any extra view.
By default, every difference fails the check: an extra object may break a later migration, such as a view of a column that the migration drops.

The design gives up:

- A check that an accepted difference still exists, so a condition may outlive it.
- Options that can be written as JSON.

## A list of ignored tables

`ignoreTables` is shorter for the table of versions of another migrator, but covers neither an extra view nor an extra column, so each such case would need an option of its own.

## A list of known differences

`knownDifferences` could list the definitions of the accepted differences, such as `+ column form.note text`, and fail when one of them no longer exists.
It names every difference exactly, which suits one database, but a project with many installations would list the differences of each of them, and they would fail on the installations that lack them.

## Attributes of objects

A difference could tell attributes of its object, such as whether a column is nullable, next to its definition.
Each kind of object has attributes of its own, so any of them alone would serve one case; a condition reads the definition instead, or names the object.

## Built-in leniency

An option such as `lenient: true` could accept what an application rarely notices, such as extra views and extra columns that accept `NULL`.
Which of them later migrations tolerate depends on the project, so the option would accept a difference that breaks one of them without telling.
