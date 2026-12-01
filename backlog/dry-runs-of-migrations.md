# Dry runs of migrations

Printing the SQL that the pending migrations would run without running it.
`--dry-run` of node-pg-migrate skips the SQL that the operations of `pgm` build, but a query of `pgm.db` in a migration still runs ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts)).

For each pending step, a dry run would print the SQL text that the run selects, or name the migration and the step when the selected operation is a function, without calling it: `createIndex` with `concurrently` selects SQL text inside a transaction and, outside one, a function that checks the catalog before it builds the index.
