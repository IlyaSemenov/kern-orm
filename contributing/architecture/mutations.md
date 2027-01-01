# Mutations

- **Mutation** (`query/mutation.ts`): immutable insert, update, or delete of a table, which `insert`, `insertMany`, `upsert`, `update`, and `delete` of a select query start, as a `MutationQuery` over the semantic mutation node (`MutationNode` of `query/node.ts`).
  It is a class apart from `SelectQuery`, like `RecordQuery`, with the members that differ by binding, `toSQL`, the methods that return the fields of the changed rows, `select`, `get`, and `pluck`, those that convert them, `map` and `transform`, and `use`, since the methods of a select query do not apply to it.
  It is covariant in its state and its binding, like `SelectQuery`, and can be bound or unbound.
  An unbound mutation starts from a schema and executes with `$execute`, and a bound one starts from a `Db` and executes when awaited.
  Its methods change its state by a mapped type of its own, apart from `ChangeState` of select queries, so that changes of a select query cost no more ([decision](../decisions/mutations/mutation-state-changes.md)).
- **Conflict** (`ConflictTarget` of `query/mutation.ts`): the conflict of the rows of an insert with existing records on a key, which `onConflict` starts, and whose methods choose its action and return the mutation.
- **Values** (`query/values.ts`): the records of an insert and the values of an update, their types, and their nodes.
- Lowering and the compiler turn a mutation into an `INSERT`, `UPDATE`, or `DELETE` statement of the SQL AST, as [SQL generation](sql.md) describes.

## Rows to change

- `insert` and `insertMany` apply only to a query of a table without clauses: no relation, [joins](queries/joins.md), filters other than the [default scope of the table](queries/filters.md#default-scope-of-a-table), selected fields, [`groupBy`](queries/aggregates.md#groups), order, limit, offset, `distinct`, `distinctOn`, row lock, rows other than those that the table starts with, `many` or `optional` of a [singleton table](queries/filters.md#queries-of-a-singleton-table), or `all`.
  `insert` changes rows `one` and `insertMany` rows `many`.
  `insertMany` rejects a singleton table, which holds one row, in types by `SingletonInsertMany` and at runtime.
- `update` and `delete` change the rows that the filters of the query choose, in the rows mode of the query, such as `one` of `find` or `optional` after `optional`; `delete` without `hard` of a table with [soft delete](#soft-delete) leaves out those that are already deleted.
  They reject a query of a relation, a query with [joins](queries/joins.md), a query with selected fields, which a mutation selects after it, and a query with an order, a limit, an offset, `distinct`, or `distinctOn`: PostgreSQL has no limit or order of the rows of `UPDATE` and `DELETE`, so a query of `take` would change every row it filters.
  They also reject a query with a [row lock](queries/locks.md), since they lock the rows they change themselves, and a query of [`groupBy`](queries/aggregates.md#groups), since a group is no row to change.
  `find` and `findBy` of a query without joins add no limit, since the values of a key match at most one row, so a mutation of their query changes its row, and tells it from a query of `take`; a value that depends on the row, such as ``find(sql`id`)``, may match several, which the mutation changes before it rejects them.
- `update` and `delete` require an effective restriction or `all`: they reject a query whose filters combine into `TRUE`, such as of `where({})` or of `whereDefined` without values, unless `all` allows it.
  A query of a singleton table needs neither, since the table holds one row at most, so that `update` and `delete` of its entry change its row in the rows mode `optional` of the entry.
  - A filter that matches no row, such as `in([])`, which is `FALSE`, restricts the rows, and so does a SQL fragment, whose text kern-orm does not read.
  - The [default scope of the table](queries/filters.md#default-scope-of-a-table) restricts no row here, since the query does not state it.
  - `all` applies to a query of many rows and is recorded by the node of the query; a later filter restricts the rows as without it.
  - Types do not check the restriction: `where` keeps the state of a query whose row is not guaranteed, so that a union of queries takes it, and types cannot tell `where({})` from a filter.

## Soft delete

- `delete` of a query of a table with [soft delete](schemas.md) creates an update that sets its column to `now()`, so it takes the defaults of updates.
  It adds the default scope of the table even when the query leaves it out, so that it changes no record that is already deleted.
- `delete({ hard: true })` deletes the rows of the query, and takes any table, so that code shared by several tables can pass it ([decision](../decisions/mutations/soft-delete.md)).
- `DO UPDATE` of `merge`, `update` of `onConflict`, and `upsert`, and `DO SELECT` of `doSelect` and `upsert` without values take the `scope` filter of the query as their `WHERE` on the existing row, so that they change or return a deleted record only after `includeDeleted`.
  The insert keeps the filter as `scope` of `InsertNode`, though the insert itself does not check it, and the action of the conflict takes it as its `where`.
  With the filter, a row that conflicts with a deleted record is neither inserted, updated, nor returned: a mutation of rows `one`, of `insert` or `upsert`, rejects with `NotFoundError`, and one of `insertMany` skips the row.
- Inserts and updates may set the column.

## Values

- A value is what the type of its column encodes, `null` for `NULL`, or an expression of the values of the column, whose node it keeps; a parameter is encoded by the type of its column without a cast, since the column types it, as for a compared value.
  A raw SQL fragment can supply a value for any column, including in its defaults.
  For an expression with a type, TypeScript checks that its values other than `NULL` are values of the column, and that the column is nullable when the expression can be `NULL`.
  A column whose type accepts any object, such as `jsonb` without a shape, takes any expression.
- A key of `undefined` is omitted, as a key that an object lacks, so that an optional property of TypeScript, which may hold `undefined` without `exactOptionalPropertyTypes`, omits its column.
- Mutations read the keys and values of their objects when they are called, and reject a key that is not a column.
- A value may be a query of one value, such as of `get`, of an aggregate, or of `exists`, which is a scalar subquery or `EXISTS` in `VALUES` or `SET`, as an operand of an expression is ([queries](queries/filters.md#queries-in-expressions)); other queries are rejected at runtime.
  - Types accept any query whose object matches the values of the column, as it does for `jsonb` without a shape, whatever the rules below.
  - For a nullable column, types take a query of one value by its value in an expression or `NULL`, or, for a value with [conversions](types.md#values-of-null), by what they decode its stored values other than `NULL` to.
  - For a column that is not nullable, types take a query of one value in rows `one`, such as of `get`, whose value is never `NULL`, rather than by its value in an expression, which is `NULL` without the row: the query requires its row, and PostgreSQL rejects the `NULL` that the column would get without it ([decision](../decisions/mutations/queries-that-require-their-row.md)).
    So they reject a query in rows `optional`, unless `required` follows, a query of a nullable column, and an aggregate that is `NULL` without values, unless `coalesce` replaces its `NULL`; an expression of a query, such as of `expr`, is checked as any expression, and may be `NULL` without the row.
    For a value with [conversions](types.md#values-of-null), they read `NULL` from the stored value, as for an expression.
  - The types of a column hold the queries that it takes, `assignmentQuery`, apart from the other values of the column, since a default takes no query.
  - A query among the values of an insert or of an object of an update does not add its relations to the state of the mutation, as a condition does not, so only lowering rejects a relation that the `Db` lacks, at runtime.
- An insert may omit a column with a default, of the database or of kern-orm, and a nullable column, which get their defaults, `NULL` for a nullable column without one; types require the other columns, and the database rejects a record that misses one.
  - Lowering adds the default of kern-orm of a column to each record that omits it, each time the insert runs, calling a function of a default record by record in the order of the columns, and adds the columns that no record gives after the others ([decision](../decisions/mutations/runtime-defaults-when-the-insert-runs.md)).
    The node of the mutation keeps the records as given, so `merge` sees such a column as one that a record does not give.
    A function that returns `undefined`, which types reject, leaves `DEFAULT` of the database.
    The value or expression of a default is a value of its column, as one of a record is, so a query in it is lowered and checked as in the values of the insert.
  - The columns of the mutation are those that some record gives a value other than `undefined`, in the order that the records first give them, and a record that lacks one inserts `DEFAULT`; the statement adds the columns that only defaults of kern-orm give after them.
  - Without such columns, one record without values inserts `DEFAULT VALUES`, and several insert the `DEFAULT` of the first column of the table, since `DEFAULT VALUES` inserts one row.
  - The values of an insert see no source, so they cannot refer to a column.
  - `insertMany` without records inserts no rows: it compiles to `INSERT INTO ... SELECT WHERE FALSE`, since PostgreSQL rejects `VALUES` without rows, and a `Db` [never runs it](queries/execution.md#queries-of-a-db), whatever its returned fields.
- `update` takes the values of its columns or a callback that receives the columns and the relations of the changed rows and returns them.
  - Values without a column to set change no row: PostgreSQL rejects `SET` without assignments, so the update compiles to `SELECT` of its returned fields from the rows of its filters, whose command tag gives their number, and the rows checks of the mutation apply to them, such as `NotFoundError` of a query of `find` without its row.
    - The select takes no row lock of its own, since it changes no row, so it does not hold the rows until the transaction ends, as an update does ([decision](../decisions/mutations/update-without-values.md)).
      A lock in a query of its filters or of its returned fields requires a transaction, as of a select statement ([row locks](queries/locks.md)).
    - It reads the rows under the row security policies of `SELECT`, so it may give a row that a policy of `UPDATE` would hide from the update.
  - `update` of `onConflict` rejects values without a column to set, since `DO UPDATE SET` requires one; `doNothing` skips the rows instead.
  - A query of a relation among the values of the callback is correlated with the changed row.
    It reads the snapshot of the statement, apart from a row that its [row lock](queries/locks.md) waited for, so a relation of the table of the update reads the rows as they were before it, under an alias of its own.
  - The queries among the values of the callback add their relations to the state of the mutation, as the nested queries of a selection do, so types reject them where the `Db` lacks them; an expression, such as of `expr` or `coalesce`, does not carry them, and only lowering rejects them, at any depth of the statement ([queries of a Db](queries/execution.md#queries-of-a-db)).
    The values of a callback annotated with `UpdateValues` may hold a query of any relation, as a `Selection` may, so types reject them on a `Db` of known relations.
  - `update` has an overload that infers the type of a callback for the relations of its values, and then one of a value of `UpdateSet`, which takes an object or a callback, so that a call that matches no overload reports the error of its own form and a value of `UpdateSet` applies, whose relations stay out of the state ([decision](../decisions/mutations/update-overloads.md)).
    The overload infers the callback rather than its values, so that the constraint of the callback types its body by the columns of the table.
- An update sets the default of updates of a column that its assignments omit, of `defaultOnUpdate`, which lowering adds after them each time it builds the statement, such as when the update runs or by `toSQL`, calling a function once for each such column, also when no row matches ([decision](../decisions/mutations/defaults-of-updates.md)).
  - It applies to `SET` of `update` of a query, and to `DO UPDATE SET` of `merge`, `update` of `onConflict`, and `upsert`; a default of kern-orm of an insert never adds a column to `merge`, which reads only the columns that the records give.
  - `DO UPDATE SET` gets no default of updates of a column of the key of its conflict, by its physical name, so that it keeps the key on which it found the record, as `merge` and `upsert` do, and a repeated upsert finds the same record; an assignment of `update` of `onConflict` still sets such a column.
  - An assignment of the column wins, also of `EXCLUDED` by `merge`, and a function that returns `undefined`, which types reject, adds no assignment.
  - A column is set by its physical name, so an assignment under another key of the same physical column wins too, and of several defaults of one physical column only the first that gives a value, in the order of the columns, applies, since PostgreSQL rejects two assignments of one column.
  - An update without assignments gets no defaults of updates, so it stays a select of its rows; neither does an `upsert` without values, which updates nothing.
  - The node of the mutation keeps the assignments as given, as it keeps the records of an insert.

## Conflicts

- `onConflict` takes the columns of exactly one key of the table, primary or unique, in any order, checked as the object of `findBy` is: by `KeyCheck` in types, and by `findKey` at runtime, which gives the key in its own order for the target of `ON CONFLICT`.
  Without columns, the conflict is on any key for `doNothing`, and on the row of a singleton table for `doSelect`, `merge`, and `update`.
  - For a key whose [declaration gives the predicate of its index](schemas.md), the compiler writes the predicate after the columns of the target, `ON CONFLICT (...) WHERE "user_id" IS NOT NULL`, also for `upsert`, since PostgreSQL infers a partial index only from a condition that implies its predicate.
    It differs from the `WHERE` of the action, which checks the existing row, and does not filter the rows of the insert.
  - For a key that holds only among the records that are not deleted, `checkConflictScope` rejects an insert after `includeDeleted`, since a deleted record never conflicts on the key.
- It applies only to an insert of `insert` or `insertMany` without returned fields, a conversion, or a conflict, such as right after them or after a [`comment`](queries/execution.md#comments) of the insert, in types and at runtime, as `ON CONFLICT` precedes `RETURNING`.
  - The state of an insert has the part `insert` outside of `MutationQueryState`, so that every change of the state by `ChangeMutationState` drops it and other mutations do not carry it; types reject `onConflict` without it, such as after `select` of an insert, as on an update or a delete.
- It returns a `ConflictTarget`, whose methods choose the action and return the mutation ([decision](../decisions/mutations/conflict-actions.md)): `doNothing` gives the insert of `ON CONFLICT ... DO NOTHING`, which skips each row that conflicts on the key.
  - A row that conflicts only on another key rejects, as without `onConflict`.
  - The insert changes rows `optional` after `insert`, which resolve to `0` or to `undefined` of the returned fields when the row conflicts, and rows `many` after `insertMany`, whose number and returned fields are those of the inserted rows.
- `doSelect` gives the insert of `ON CONFLICT ... DO SELECT`, which returns the existing row of each row that conflicts on the key without writing it, or [two statements](#existing-rows-before-postgresql-19) before PostgreSQL 19, and keeps rows `one` of `insert` and `many` of `insertMany`, unless [soft delete](#soft-delete) hides the row.
  - It takes no lock on the existing row, unlike `DO UPDATE`, so another transaction may change the row before the transaction of the insert ends.
  - It requires the columns of a key, as `merge` and `update` do.
  - Rows of one statement may conflict on one existing row, also on one that the statement inserts, which each of them returns and counts.
  - It needs the privileges `INSERT` and `SELECT` but not `UPDATE`, and with `DO SELECT`, an existing row that a row security policy of `SELECT` hides rejects with the error of the policy rather than `NotFoundError`.
  - `DO SELECT` requires `RETURNING`, so without selected fields the statement returns the constant `1` for each row, and the result reads the number of the rows from the command tag, as of another mutation.
- `merge` and `update` give the insert of `ON CONFLICT ... DO UPDATE SET`, which updates the existing record of each row that conflicts on the key, and keep rows `one` of `insert` and `many` of `insertMany`, since each row is inserted or updated, unless [soft delete](#soft-delete) skips it.
  - They require the columns of a key, as PostgreSQL requires a target of `DO UPDATE`: types reject them on a target of no columns by `ConflictKeyRequired`, which the type of its columns, `never`, gives, and they reject it at runtime.
    An insert into a singleton table is the exception: they take a target of no columns as the row of the table, `ON CONFLICT ((true))`, whose expression PostgreSQL matches to the unique index of `(true)`, whatever its name; `doNothing` keeps a conflict on any key.
  - `merge` sets each of its columns to the value of the row proposed for insertion, `EXCLUDED`, and without columns every column of the statement apart from the key.
    It rejects a column that a record does not give, also without columns, since `EXCLUDED` holds the default of such a column, which would replace the value of the record; it also rejects a column of the key, which types reject too, a repeated column, and a statement without a column apart from the key.
    For `insertMany` without records, it takes a column that no record gives, and without columns it is `doNothing`, since `DO UPDATE SET` requires an assignment.
  - `update` takes what `update` of a query takes, and its callback receives the columns of the row proposed for insertion as a second argument, which refer to their own occurrence of the table, `excluded` of `ConflictUpdateNode`; its overloads and the relations of its values follow those of `update` of a query.
  - The values of `DO UPDATE SET` see the existing row under the alias of the target and the proposed row as `excluded`, so the statement takes the alias `excluded` before any source, since PostgreSQL finds `excluded` ambiguous beside a source of that alias, even the table of the insert.
  - PostgreSQL rejects a statement whose rows update one existing record twice, with SQLSTATE `21000`; kern-orm does not compare the values of the records.
  - PostgreSQL checks `NOT NULL` and `CHECK` of a row before its conflict, so a record must be complete even when it updates the existing one; the row also takes the values of sequences and fires `BEFORE INSERT` triggers.
- The node of the insert holds what the action does with an existing row, to skip, keep, or update it, rather than its SQL, so that only the compiler chooses `DO NOTHING`, `DO SELECT`, or `DO UPDATE`.
- A `ConflictTarget` is no query: its `then` takes no callback and rejects, so that TypeScript rejects awaiting it and an insert without an action rejects instead of resolving without running.

## Upserts

- `upsert` of a query of `find` or `findBy` inserts the record of the values of the key with its values and, on a conflict on that key, sets the columns of its values of the existing record: it is the insert of the record with `onConflict` of the key and `merge` without columns, as `INSERT ... ON CONFLICT (key) DO UPDATE SET column = EXCLUDED.column`, one statement, so that concurrent upserts of a missing record do not reject with a unique violation.
  An update of other values than the inserted ones, such as an increment of a counter, is an insert with `onConflict` and `update`.
- When the object of values is empty or every value is `undefined`, the existing record stays unchanged, as after an update without values: it is the insert of the record with `onConflict` of the key and `doSelect` ([decision](../decisions/mutations/upsert-without-values.md)).
  It still attempts the insert, whose checks, sequences, and `BEFORE INSERT` triggers run as in any [conflict](#conflicts).
- It applies only to a query that keeps the key of `find` or `findBy` of a query of a table without clauses, such as right after them or after a [`comment`](queries/execution.md#comments) or `includeDeleted`, by that key ([finding by a key](queries/filters.md#finding-by-a-key)), and to a [query of a singleton table](queries/filters.md#queries-of-a-singleton-table) without clauses, by the key without columns that it keeps, whose conflict is on the row of the table, as of `onConflict()` and `merge` of an insert into it.
  - Types reject it on a query whose state has no part `foundKey`, such as after `optional`, `select`, or `get`, but not after the methods that keep the state, such as `where`, `orderBy`, and the row locks; after `use`, the state is that of the query that its callback returns.
  - At runtime, it rejects a query whose node keeps no values of the key, such as with `where` before or after `find`, `optional`, a relation, selected fields, an order, or a row lock, also on a singleton table, such as after `take` or `where`.
- Its values are those of an insert without the columns of the key, `UpsertValues`, a mapped type of its own ([decision](../decisions/mutations/upsert-types.md)).
  - A column that they omit or give as `undefined` gets its default in an inserted record, also a default of kern-orm, and keeps its value in an updated one, unless it has a default of updates.
  - Types take no values only where the record of the key is complete without them, since PostgreSQL checks `NOT NULL` of the inserted row before its conflict.
  - At runtime, it rejects values that are no object and a value of a column of the key.
- The key has no `NULL`, of which `ON CONFLICT` finds no conflict, so that a repeated upsert does not insert another record: for a nullable column of the key, `upsert` takes, at runtime, only a parameter that is not `NULL`, such as of a value or of `param`, rather than a query or another expression ([decision](../decisions/mutations/nullable-keys-of-upsert.md)).
  PostgreSQL rejects `NULL` of another column.
- By a key that holds only among the records that are not deleted, `upsert` takes only a parameter that is `NULL` for the physical column of `softDelete`, for the same reason: a deleted record is outside the index, so each upsert would insert another one beside the existing record.
  It reads the encoded values of the insert, so that the conversions of the type run once.
- It changes rows `one`, since the statement inserts, updates, or returns the record, so it resolves to `1`, and the fields selected after it are those of the record.
  When [soft delete](#soft-delete) skips the record, it rejects with `NotFoundError`; by a key that holds only among the records that are not deleted, a deleted record does not conflict, and the upsert inserts a new one, unless the database also has a full index of the key, on which it conflicts.

## Existing rows before PostgreSQL 19

An insert that keeps the existing row, of `doSelect` or of an `upsert` without values, runs by `execution/keep.ts` when `$execute` and `recover` run it: as `ON CONFLICT DO SELECT`, or, on a `Database` whose `postgresVersion` is below 19, as two statements ([decision](../decisions/mutations/upsert-without-values.md)).

- The first is the insert with `DO NOTHING`; when it returns no row, a select returns the same fields of the row by the values that the insert gives the key and by the default scope.
  - In read committed, the select has a snapshot of its own, so it reads the row of a concurrent transaction that the insert waited for; in stricter levels, the insert rejects with a serialization failure, as `DO SELECT` does.
  - Neither runs again: a row deleted between them rejects with `NotFoundError`, since another insert would repeat the effects of the first, such as of its triggers.
- They run in `ensureTransaction` of the database, and in a transaction or a savepoint of `recover`, so that a failure of the select undoes the effects of the insert, such as of a `BEFORE INSERT` trigger.
- Both compile before the first runs, with one call of each default of kern-orm and of the functions that give the database and the PostgreSQL schema.
- The plan of the mutation decodes the result of either, and a row lock among the returned fields needs no transaction of the caller, as in another insert.
- It applies to `insert` alone: `insertMany` of records rejects before a statement runs, since the inserted rows do not tell which records the insert skipped.
- A value of the key must be a parameter: a query, an expression, or `DEFAULT` rejects before a statement runs, since the select could find another row by a value computed again.
  `NULL` conflicts only on a key of `NULLS NOT DISTINCT`, so the select tests for it by `IS NOT DISTINCT FROM NULL`, since `IS NULL` also matches a composite value whose fields are all `NULL`.
- The select compares the values as given, so it may find no row or another one where the insert changes them, such as by the precision of the column or a `BEFORE INSERT` trigger, which kern-orm cannot tell.
- A row that a policy of `SELECT` hides rejects with `NotFoundError` rather than with the error of the policy, unless the policies reject the row proposed for insertion too.
- `toSQL` and `$compile` give the statement of `DO SELECT` whatever the version, since no other single statement does the same.
- The syntax error of an older server at `DO SELECT` gets a hint to set `postgresVersion`, when the error of the client gives its position, as those of the drivers of kern-db do.

## Results

- A mutation resolves to the number of the rows it changes, or keeps by `doSelect` and an `upsert` without values, which the command tag of its statement gives, also beside the constant that `RETURNING` of such a mutation returns.
  - A mutation of rows `one`, such as of `find`, rejects with `NotFoundError` without a row, and one of rows `optional` or `nullable` resolves to `0`.
  - A mutation of one row rejects several rows, as a query of one row rejects them, such as of a database that lacks a key of its table or of `find` with an expression of a column, such as ``find(sql`id`)``.
  - Its state has `number` as the value of rows `one`, the rows mode of the changed rows as `changed`, and `returning: false`, so that `QueryResult` and the `then` of a query type its result.
- `select`, `get`, and `pluck` after a mutation return the fields of the changed rows instead, as `RETURNING`, in the rows mode of the changed rows: records of `select`, which adds fields as `select` of a query does, or values of `get` and `pluck`, which replace the fields.
  - Their callbacks receive the columns and the relations of the changed rows, and those of `get` and `pluck` return a value as those of a query do ([nested queries and relations](queries/selection.md#nested-queries-and-relations)).
  - `get` applies only to a mutation of one row, and makes rows `nullable` `optional`, as for a query; `pluck` keeps the rows of a mutation of many rows.
  - `select` rejects a mutation of `get` or `pluck`, in types and at runtime, as for a query of values.
  - PostgreSQL rejects `RETURNING` without fields, so a mutation of `select` without fields resolves to as many records without fields as the command tag reports.
- An update returns the values of the rows after the update, and a delete the values of the deleted rows.
- `insertMany` does not promise the order of the rows it returns, so matching them to its records requires a key ([decision](../decisions/mutations/order-of-inserted-rows.md)).
- The fields of `RETURNING` may nest the rows of queries, such as of the relations of the changed rows, which lowering packs as scalar subqueries of `RETURNING`, as in a select list, so the mutation and the reads of its nested rows are one statement, atomic without a transaction or a savepoint of their own, apart from an insert of [two statements](#existing-rows-before-postgresql-19).
  - The nested queries read the snapshot of the statement ([PostgreSQL](https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-MODIFYING)): the database before the mutation, apart from the columns of the changed row, which are its values after an insert or an update.
    So a nested query of the table of the mutation, such as of the form of a changed field after an update of forms, reads its records before the change.
    The existing row of a conflict may be newer than the snapshot, so a nested query may miss a row that `RETURNING` gives, such as one that a concurrent transaction inserted.
    A nested query with a [row lock](queries/locks.md) reads a row that it waited for as it is after the wait.
- A mutation checks its rows and decodes its result after the statement, so its rejection there, such as with `NotFoundError` of a nested `find`, with several rows of a mutation of one row, or with a value that fails to decode, comes after the change and does not undo it.
  Undoing the change with the error requires a transaction around the mutation; awaiting a mutation of one statement adds no transaction or savepoint of its own, which would cost two roundtrips for each mutation, and the nested transaction of [`recover`](queries/execution.md#statement-recovery) and the transaction that an insert of [two statements](#existing-rows-before-postgresql-19) opens outside another one end before decoding.
- A selection rejects a mutation as a field, in types and at runtime: PostgreSQL takes a data-modifying statement only in `WITH`.
- `map` and `transform` [convert the result in code](queries/results.md#converting-results) after these checks, and return a mutation, which stays no field of a selection and no operand of an expression.
  - `map` converts what the mutation returns, so it applies only to a mutation of a selection: types require `returning: true`, and it rejects at runtime a mutation that resolves to the number of the rows, whose `0` would read as a row to convert.
  - `transform` converts what the mutation resolves to, also the number of the rows, and `0` of a mutation of rows `optional` or `nullable` without its row.
  - `select`, `get`, and `pluck` reject a mutation that they convert, in types and at runtime, since their callbacks read what it returns; types tell it by the `value` part of the state, `"mapped"` of `map` and `"transformed"` of `transform`, which `map` also rejects.
    A failure of a callback comes after the change and does not undo it, as a failure of decoding does.

## Helpers

- `use` takes a callback or a helper of [`defineHelper`](queries/helpers.md), so that one helper that selects fields and maps them serves a query of a table and a mutation alike; the callback returns the mutation it receives or one derived from it, in types and at runtime, as `use` of a query does.
  - The callback of a helper receives the mutation at runtime, typed as a query of a table, and may call only `select` and `map`, with the columns and the relations of the changed rows.
  - Types reject a helper with a branch that filters, takes one row or returns values, and one that joins in every branch, since the effect of a helper on a mutation describes only the fields of records and their conversion.
    Returning values requires `pluck` or `get` on the mutation itself.
    Types allow joins in some branches, sorting, pagination, distinct rows, and row locks because the effect omits them, and grouping because `use` ignores that part of the effect.
    They also allow `includeDeleted`, which keeps the state of its query.
    These operations fail at runtime because a mutation lacks the corresponding methods, and `reverseOrderBy` and `includeDeleted` require a select query.
  - Types also accept `map` without `select` in a helper, which rejects at runtime on a mutation without earlier fields, since the state does not keep the fields before `map`.
  - The effect does not tell a selection of no fields from no selection, so types keep the number of the rows, whereas that selection returns empty records; a selection that `use` adds to a mutation of the number of its rows must therefore have at least one field, also in a callback, which `use` does not tell from a helper, and `use` rejects it before the mutation runs.
  - The effect gives a mutation of the fields it selects, or whose records `map` extends or replaces as those of a [query](queries/helpers.md), in the rows mode of the changed rows; a helper that does neither leaves the number of the rows.
  - A mutation applies a helper only with `use`, not as a function of a query: an overload of `Helper` for a mutation would make `use` of a query infer from its last overload only, whereas `use` of a mutation infers the parameters of `Helper` by the interface.
  - A callback of `use` comes first among the overloads, since TypeScript keeps the type that the first overload gives to the parameter of a callback.

## Statements

- A statement takes at most 65535 parameters, which the protocol of PostgreSQL counts in 16 bits; the compiler rejects a further parameter of any statement, so an insert of more values must be split into several statements, such as in a transaction.
  A mutation is one statement, which the compiler never splits; only an insert that keeps the existing row [before PostgreSQL 19](#existing-rows-before-postgresql-19) runs two.
