# Objects to rename with a table found by their prefix

`renameTable` with `renamePrefixed` renames the table and each of its constraints, indexes, sequences, and extended statistics whose name starts with the name of the table and `_`, which the step finds in the catalog when it runs:

```ts
export default defineMigration(renameTable("config", "storage_config", { renamePrefixed: true }))
```

PostgreSQL derives the names of these objects from the name of the table when it creates them, and `ALTER TABLE … RENAME TO` keeps them, so a renamed table has other names than one created under its new name, and `dropIndex` of the new table does not find an index by its columns.

The design gives up a migration that shows which objects it renames, and a step whose effect does not depend on the database: a database with an object added by hand gets that object renamed too.
It renames an object whose name its author chose when the name has the prefix, and leaves one without the prefix, such as `positive_price`.

To undo exactly what it did, the step fails for an object that already has the new prefix without the old one, which rollback could not tell from a renamed object.

## A list of names

The option could take the names, or their suffixes:

```ts
renameTable("config", "storage_config", {
  constraints: ["free_gb_check", "min_free_gb_check"],
  indexes: ["singleton_idx"],
})
```

The migration would show every rename, and fail when an object is missing.
The list repeats what the database knows, and nothing reports a name left out, such as of a primary key or of the sequence of a `serial` column.

## Renaming by default

`renameTable` could rename the objects without an option.
A released migration that renames the objects with steps of its own would then fail on a new database, and so would a later one that refers to an old name, such as by dropping a constraint.
A major version could make it the default.
