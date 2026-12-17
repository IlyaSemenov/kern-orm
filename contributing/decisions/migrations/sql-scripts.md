# Building migration scripts with SQL fragments

A migration helper uses the `sqlText` tag of `kern-db` to build SQL text for a step.
Names and literals use the same quoting rules as database queries.
The tag takes fragments, and rendering rejects a parameter anywhere in a fragment.

Helpers compose fragments with `sql` and `joinSql` and mark SQL definitions they accept as text with `unsafeSql`.
A helper that supports an empty list must handle it explicitly because `joinSql` requires at least one item.

## A tag and a function in one `sqlText`

`sqlText` is both a template tag and a function of one fragment.
The tag catches an accidental bare value in composed SQL: TypeScript rejects a string where a name needs `identifier` or a value needs `literal`.
The function serves a caller that already holds a fragment, such as the migrator, which renders the qualified name of the table of versions as the key of its advisory lock, without a template that wraps the fragment.

A tag alone would make such a caller write `` sqlText`${fragment}` ``, which only wraps the fragment to render it.
A function alone would make composed SQL a fragment of `sql` first, whose template takes a bare value as a parameter, so that TypeScript would not catch it and only rendering would reject it.

## The name `script`

A tag named `script` matches the scripts that most of its text becomes.
It reads as running a script, which `database.script` does, and misnames text that is not a script, such as the key of a lock.

## String-returning quoting helpers

With `quoteIdentifier` and `quoteLiteral` of the migrator, helpers can compose ordinary strings with template literals and array joins.
A template also inserts a bare string verbatim, so omitting `quoteLiteral` in a helper for `COMMENT ON TABLE` would turn the comment into SQL.
Separate implementations of quoting can diverge on invalid input such as a string containing NUL.

## Fragments as steps

A step could hold a `SqlFragment` for the runner to compile.
The runner would then have to recognize fragments created by the copy of `kern-db` that each migration module imports.
Rendering when a helper builds the step lets any target database take its text and reports a parameter before the step runs.

## Compiled statements as steps

A `SqlStatement` can carry bound parameters for a single data change.
A multi-command script requires the script execution path, and DDL such as `COMMENT` requires literal values.
A migration callback can run a parameterized query on the target database.
