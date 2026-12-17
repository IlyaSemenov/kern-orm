# Views

- The view helpers take a view as a definition, a plain value of its name, its query, and its options, which `defineView` checks, so that a migration exports the definition and a later migration that replaces or drops the view imports it rather than copying it, as the [function helpers](functions.md) do ([decision](../../../decisions/migrations/definitions-as-values.md)).
  - A migration must export the definition of each view that it creates or replaces, and a migration that replaces or drops a view must import the definition from the migration that defined it last.
- `replaceView` replaces a view of one definition with another by `CREATE OR REPLACE VIEW`, which keeps its grants, comment, and triggers, and PostgreSQL accepts only a query that keeps its columns and may append others.
  - It requires the definitions to give the same name.
  - Before each `CREATE OR REPLACE VIEW`, it casts the name qualified with the current schema to `regclass`, which fails for a view missing from the target schema, since `CREATE OR REPLACE VIEW` would create it, such as of a name with a typo, rather than fail as the statements of other helpers do.
  - Its rollback replaces the view with `from`, or, with `rollback: "recreate"`, drops the view and creates it again from `from`, for a change that PostgreSQL cannot replace back, such as of appended columns; the helper does not detect such a change ([decision](../../../decisions/migrations/view-rollback-option.md)).
  - `CREATE OR REPLACE VIEW` replaces the options of the view with those of the statement, so each direction sets the options of its definition, and `from` must give every option that the view has.
- The view helpers check the name and the values of the options of a view when they are called, as `defineView` does, since a value that the types reject would otherwise fail only when the step runs, such as on rollback of `dropView`.
- The view helpers write the options of a view in `WITH` before the query, including `check_option`, rather than as `WITH CHECK OPTION` after it, which a query that ends with a line comment would comment out.
