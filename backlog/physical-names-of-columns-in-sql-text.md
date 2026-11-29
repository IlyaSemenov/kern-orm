# Physical names of columns in SQL text

A reference to a column of a table of `aliasOf` or of rows of `rowsOf` is qualified by the alias or the name, such as `"j"."run_at"`, which PostgreSQL rejects where it takes the bare name of a column: the column list of `INSERT INTO job (run_at)`, a target of `UPDATE ... SET run_at = ...`, a column of `ON CONFLICT (...)`, and the name after `AS` of a list of `RETURNING` that gives the rows of a common table expression a column.
SQL text writes these names by hand, or with `identifier(job.columns.runAt.attributes.name ?? "runAt")`, which repeats the key.

- An API for the bare name is not chosen: a member of the alias would take a key that a column could have, so a function of the reference or of the table and the key, such as `columnName(j.runAt)`, fits the references that are the only properties of an alias.
- `attributes.name` of a column is typed `string | undefined`, though every column of a declared table, view, or rows holds its name, since a `RowSource` is structural and a column outside a declaration has a name only after `columnName`.
  Typing it as a string for a declared column, such as by a parameter of `Column`, would let such code read the name without the fallback to the key; measure its cost for the types of tables with `bench:types`, since every column of every table would carry the parameter.
