# Execution

## Statement recovery

`recover(predicate, handler)` of a bound query executes it once, as awaiting it does, and resolves to the result of `handler` when its statement fails with a `QueryError` that `predicate` accepts ([decision](../../decisions/queries/statement-recovery.md)).

- It compiles the query, resolves the database, and rejects a [row lock](locks.md) outside a transaction once, in the context of the caller, as `$execute` does, also for a query of `none`, which runs no statement.
- In a transaction block, also of a test transaction alone, the statement runs alone in a nested level, so that the enclosing transaction continues after its error, by the rules of nested levels: in a transaction, the level rejects other statements of the enclosing one while it runs, so the caller must await `recover` before starting another query of the transaction; in a test transaction alone, they wait for their turns.
  A test transaction alone needs the nested level too, since its level would otherwise wrap the statement in a savepoint whose errors `recover` could not tell from those of the statement.
  Outside a transaction block, the statement runs directly, and an insert of [two statements](../mutations.md#existing-rows-before-postgresql-19) in a transaction of its own.
- `predicate` gets only the error of the statement, after the nested level ends, and `handler` runs in the enclosing transaction.
  An error that `predicate` does not accept rejects as it is, with the enclosing transaction still usable.
  A serialization failure, `40001`, and a deadlock, `40P01`, reject without `predicate`, so that the caller runs the transaction again; so do a `ConnectionError` and an error of the savepoint.
- Decoding of the result runs after the nested level, so that its error, such as of `transform`, keeps the changes of the statement, as when the query is awaited.
- The `Db` holds the implementation under the symbol `recoverKey`, so that a bundle that only compiles queries leaves out the classes of the errors that it checks.
- `BoundQueryRecover` has one call signature, which TypeScript can call on a union of bound queries, and takes the type of the error of `handler` from the type predicate of `predicate`; `isUniqueViolation` declares its overload without a name last for it, as [drivers.md](../drivers.md#errors) states.

## Comments

- `comment(label)` starts the text of the statement of a query with `/* label */`, also in `toSQL`, and in `$compile` of the queries that it takes.
  Monitoring of PostgreSQL finds the statement by the label, such as `pg_stat_activity`, which truncates the text to `track_activity_query_size`, and the log.
- A query of a table, of `transform`, of `$select`, a mutation, and a [query of SQL text](../sql-queries.md#comments) have the method.
- The comment belongs to the statement: only the query that runs the statement writes it, and the comment of a query nested anywhere, such as in a selection, a condition, `in`, the values of a mutation, a query of `$select`, or SQL text, is left out, so that a query with a comment can be nested as any other ([decision](../../decisions/queries/comments-of-nested-queries.md)).
  - A query of the ORM holds the label in its semantic node, `QueryNode`, `RecordQueryNode`, or the `MutationNode` of a mutation.
    The two places that compile such a query as a statement, `compileToSQL` of `query/binding.ts` and the compilation of a `Db`, pass it to `compileStatement`; lowering does not read it, so no nested query writes one.
- A later call replaces an earlier one, and `null` removes it.
- Every query derived from a query with a comment keeps it, also of another class: an aggregate, `exists`, `find` and `findBy`, `map`, `transform`, and the insert, update, delete, and upsert of a query, and a mutation of its `select`, `get`, `pluck`, `map`, `transform`, and the action of `onConflict`.
  - It keeps the state in types and the values of the key of `find` and `findBy` at runtime, so that `upsert` applies after it, and an insert keeps its part `insert` of the state, so that `onConflict` applies after it.
  - A query of a table with a comment and no clauses is still a query of a table without clauses for `isTableQuery`, since a comment does not change the rows.
- `createComment` of `kern-db`, which the builder API exports to the ORM, rejects with `TypeError` a label of `comment` other than a string or `null`, a label with `/*` or `*/`, and a label with a NUL character:
  - a value of another type would reach SQL as the string it converts to, and `undefined` would remove a comment by mistake;
  - `*/` would end the comment early, and `/*` opens a comment nested in it, as PostgreSQL nests block comments, whose end leaves the outer comment open over the statement ([PostgreSQL](https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-COMMENTS));
  - PostgreSQL rejects a NUL character in the text of a statement.
    `addComment` of `sql/comment.ts` of `kern-db` writes a space before `*/`, so a label that ends with `*`, `/`, or `-` stays in the comment, and PostgreSQL ignores a placeholder in a comment, such as `$1`, which the drivers send as they are.
- `pg_stat_statements` computes the identifier of a statement without its comments, so statements that differ only in their comments share an entry, which shows the text of the first of them ([PostgreSQL](https://www.postgresql.org/docs/current/pgstatstatements.html)).

## Queries of a Db

- A `Db` compiles a statement before it resolves its database, apart from an insert that keeps the existing row, whose statements [the version of the database chooses](../mutations.md#existing-rows-before-postgresql-19).
- A `Db` rejects a query bound to another `Db`.
- A `Db` compiles a statement with the tables of its schema, and the compiler rejects an occurrence of any other table at any depth of the statement, such as in a scalar subquery, `EXISTS`, a join, or a derived source, when it compiles the occurrence.
- A `Db` compiles a query with the relation definitions of its schema, and lowering rejects a query of any other definition at any depth, by identity rather than by name, so a relation that another schema declares with the same name and keys is rejected, while a tenant schema adds relations of its own and keeps the shared ones.
  In types, `$compile` and `$execute` reject a query whose state selects a relation that the relations of the `Db` lack by table key, name, kind, target, and `required`; types cannot tell two definitions of the same shape apart.
  A query that a callback of `get`, `pluck`, an aggregate method, or `update` returns adds its relations to the state, as a nested query of a selection does.
  A condition or another expression, such as of `expr`, does not carry the relations of its queries, so they stay out of the state, and only lowering rejects a relation of one that the `Db` lacks, at runtime.
  The relations of a query only accumulate in its state: `clearSelect`, `get`, `pluck`, the aggregate methods, and replacing a field keep them in types after the runtime drops their nested queries, which never under-approximates the relations that its selections need.
  An awaited query of a `Db` is checked only at runtime: the references of its `select` give the relations of the `Db`, but a nested query of another schema can select others.
- `$execute` and `recover` of a query of rows, an update, or a delete whose user filter as a whole is the constant `FALSE`, such as of [`none`](filters.md), of `in([])`, or of `after` that no row can follow, and of `insertMany` without records, compile and check the statement, such as for a row lock outside a transaction, and decode the result of no rows without running the statement (`query/can-skip-statement.ts`, [decision](../../decisions/queries/statements-of-a-false-filter.md)).
  - The filter is what `and`, `or`, and `not` reduce their constants to: a contradiction of other conditions, such as two values of one column, runs.
  - PostgreSQL does not see a skipped statement, so it checks no privileges, raises no error that `recover` would check, and fires no trigger `FOR EACH STATEMENT`; `onStatement` does not receive it either.
  - The statement of an aggregate query and of a query of `exists` returns one row, so it runs, and so does the statement of `$select`.
    A nested query of a filter of `FALSE` does not skip the statement of its parent query, whose own filter and fields decide.
  - Without groups, a statement aggregates its rows into one row when its select list or order holds an aggregate, also of a query nested in it whose arguments refer only to the statement.
    It runs when its fields, its sort keys, or the keys of `distinctOn` hold an `aggregate` node or a SQL fragment, or a nested query holds a SQL fragment, also of `identifier` or `unsafeSql`, or an `aggregate` node that reads a column of its table or of a source that it joins, or a query.
    The check reads every clause of a nested query, also the conditions of its [joins](joins.md).
    It does not parse SQL fragments, and the text of one in a nested query may name a column of its table without interpolating it, such as `count(name)`.
    For [fragments marked `scalar`](../sql/nested-rows.md), such as the comparisons of [`after` and `before`](sorting.md#rows-after-the-values-of-sort-keys), built-in calls such as `coalesce`, text operators, sequence functions and `caseWhen`, it checks only their operands.
    A query of groups has no group without rows, so it does not run.
  - An update without values compiles to a select, so it runs in the same cases.
    An update with values or a delete runs when its fields hold an `aggregate` node or a fragment of `sql` or `joinSql`, or a nested query holds one that interpolates a column of its table or a query, since PostgreSQL rejects an aggregate in `RETURNING`.
    A fragment of `identifier` or `unsafeSql`, and any other fragment of a nested query, does not count there, since running the statement would fire its triggers.
    An insert without records does not run, whatever its fields.
