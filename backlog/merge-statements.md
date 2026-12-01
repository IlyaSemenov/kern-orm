# `MERGE` statements

`MERGE` of the rows of a source into a table, with branches that update, delete, or insert by whether a row matches, as `mergeInto` of Kysely does ([docs](https://kysely.dev/docs/examples/merge/source-row-existence)).

- `upsert` and `onConflict` insert or update a record by a key: decide what `MERGE` would add to them, such as deleting the rows that the source lacks.
