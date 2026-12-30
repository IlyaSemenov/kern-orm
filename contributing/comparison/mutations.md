# Mutations

## Defaults of columns in code

`default` of a column gives a value, an expression, or a function that returns one for each record, which an insert adds for a record that omits the column, each time it runs.

- Orchid ORM, differs: it takes a value or a `sql` fragment of `.default` as a default of the database, which its migrations declare, and only a callback as a default at runtime ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#default)).
- Drizzle ORM, same: it calls `$defaultFn` for each record that omits the column when it builds the statement of the insert, and the callback returns a value or a SQL fragment ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L678-L698)).

## Defaults of updates

An update that sets other columns fills a column that it omits with the value of its `defaultOnUpdate`, a value, an expression, or a function that returns one, also in `DO UPDATE SET` of `merge`, `update` of `onConflict`, and `upsert`, apart from the columns of the conflict key; an update without values sets nothing, and an explicit value wins.

- Orchid ORM, differs: `timestamps()` gives both columns a database default of `now()`, and adds `updatedAt = now()` to an ordinary update, including an empty one, unless the update supplies the timestamp ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#timestamps), [tests](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/timestamps.test.ts#L24-L52)).
  Its `onConflict(key).set()` and `onConflict(key).merge()` build their own assignments and omit the automatic timestamp ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/insert.sql.ts#L367-L410)).
  `setOnUpdate` of a column ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#setonupdate)) also replaces a value that the update sets, unless its function returns `undefined` for it ([tests](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/column.test.ts)).
- Drizzle ORM, differs: `$onUpdate` of a column gives a value for an update that does not set the column, also in `onConflictDoUpdate`, which builds its `SET` as an update does, and an explicit value wins ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/insert.ts#L531-L543)).
  An update and `onConflictDoUpdate` reject a `set` without values, before `$onUpdate` adds its columns ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/utils.ts#L511-L516)).
  An insert also gives the value of `$onUpdate` to a column that a record omits and that has no `$defaultFn` or `default` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L678-L698)).
- Prisma ORM, differs: `@updatedAt` of a field of `DateTime` sets the time of the update unless the update gives it, and gives no other value ([docs](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference)).

## Increment of a column

An update increments a column with `add` in its callback, such as `update(form => ({ viewCount: form.viewCount.add(1) }))`.

- Orchid ORM, differs: `increment` and `decrement` of a query take a column, or an object of columns and their steps ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/update.md#increment)).
- Prisma ORM, differs: `increment`, `decrement`, `multiply`, and `divide` are values of a number field in `update`, one of them for each field ([docs](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference#atomic-number-operations)).
- Kysely, same: `set` takes `eb('age', '+', 1)` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L125-L141)).

## Queries as values of columns that are not nullable

A column that is not nullable takes a query of one value that requires its row, such as of `get`, and types reject a query that allows a missing row or whose value may be `NULL`.

- Orchid ORM, differs: the callback of a value takes a query whose value is that of the column, so types accept `get` and reject `getOptional`, whose value includes `undefined`, and `get` of a nullable column, but they also accept `takeOptional` after `get`, which keeps the value that they check ([callback](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/update.ts#L86-L95), [`get` and `getOptional`](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/get/get.utils.ts#L49-L70), [`takeOptional`](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/query.ts#L243-L253)).
- Kysely, differs: a value takes a select query of a column of its values, so types reject a query of a nullable column, but a query does not tell whether its row may be missing ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/expression-parser.ts#L17-L27)).
- Drizzle ORM, lacks: a value takes a `sql` fragment, whose value types do not check, and no query, which goes there in a fragment ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/insert.ts#L42-L54)).

## Update and delete without a restriction

`update` and `delete` reject a query whose filters combine into `TRUE`, such as of `where({})`, unless `all` allows it, and a filter that matches no row, such as `in([])`, restricts the rows.

- Orchid ORM, fails: `delete` and `update` with `{ notIn: [] }` changed all records ([orchid-orm#847](https://github.com/romeerez/orchid-orm/issues/847)), and `delete` with `join` and a `where` without conditions produced invalid SQL ([orchid-orm#854](https://github.com/romeerez/orchid-orm/issues/854)).

## Update without values

`update` without a column to set, such as of the empty values of a PATCH, changes no row and resolves as the update would: a select of the rows of its filters gives their number, or the fields selected after it.

- Orchid ORM, differs: it turns such an update into a select of the rows, `SELECT count(*)` without selected fields, unless the table has its `updatedAt` timestamp, which the update sets even without values ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/update.md#empty-set)).

## Related records selected by a mutation

A mutation reads the related records that it selects in its own statement, atomic without a transaction or a savepoint.

- Orchid ORM, fails: it loaded them with a second query; for a mutation whose failure is caught, it left the savepoint across both open, and kept the changes of the mutation when an after hook between them threw ([orchid-orm#824](https://github.com/romeerez/orchid-orm/pull/824)).

## Inserts that skip the rows that conflict

`onConflict` of an insert takes the columns of a key of the table, or none for any key, and `doNothing` skips each row that conflicts on it, for which the insert returns no row.

- Orchid ORM, same: `onConflictDoNothing` takes the columns of a primary or unique key of the table definition, or none, and adds `undefined` to the result of one record ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/create.md#onconflictdonothing)).

## Inserts that update the records they conflict with

`onConflict` of an insert with `merge` or `update` updates the existing record of each row that conflicts on a key, as `DO UPDATE`, from the values of the row or of a callback that receives the existing row and the row proposed for insertion.

- Orchid ORM, same: `onConflict` with `merge` and `set` is `DO UPDATE` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/create.md#onconflict)).

## Inserts that return the existing record

`onConflict` of an insert with `doSelect` returns the inserted record, or the existing one unchanged, in one statement of `ON CONFLICT ... DO SELECT`, or before PostgreSQL 19 by a select after `DO NOTHING`, so that concurrent inserts of one record do not reject with a unique violation.

- Orchid ORM, fails: `orCreate` after `find` or `findBy` runs a `SELECT`, and without a row a second statement that looks for the record again and inserts it, which misses an insert that a concurrent transaction has not committed yet, and rejects with a unique violation once it commits ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/create.md#orcreate), [the second statement](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/to-sql.ts#L186-L253)).

## Upserts of the record of a key

`upsert` of a query of `find` or `findBy` inserts the record of the key with its values, or sets the values of the existing record, in one statement of `ON CONFLICT ... DO UPDATE`, so that concurrent upserts of a missing record do not reject with a unique violation.

- Orchid ORM, fails: `upsert` of a query of `find` or `findBy`, which takes the values of the update and of the insert apart, runs an `UPDATE`, and without a row a second statement that inserts the record unless the update in it finds one ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/create.md#upsert), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/to-sql.ts#L196-L280)).
  So of two concurrent upserts of a missing record, one rejects with a unique violation, and its scopes, such as soft delete, filter the update but not the insert, so the upsert of a soft-deleted record by its key rejects with a unique violation too, unless the query includes the deleted records.

## Upserts without values

`upsert` without values, such as of an empty PATCH, returns the existing record unchanged, or inserts a missing one with its defaults, in one statement of `ON CONFLICT ... DO SELECT`, so that concurrent upserts of a missing record do not reject with a unique violation.

- Orchid ORM, fails: `upsert` without the values of the update becomes `orCreate`, a `SELECT`, and without a row a second statement that looks for the record again and inserts it, which misses an insert that a concurrent transaction has not committed yet, and rejects with a unique violation once it commits ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/upsert.ts#L47-L66), [the second statement](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/to-sql.ts#L186-L253)).

## Upserts of the row of a singleton table

`upsert` of the query of a singleton table inserts its row, or sets the values of the existing row, in one statement of `ON CONFLICT ((true)) DO UPDATE`, so that concurrent upserts of the missing row do not reject with a unique violation.

- Orchid ORM, fails: `all().take().upsert({ data, create })` over a unique index of `(true)` runs an `UPDATE`, and without a row a second statement that inserts it, as its `upsert` of a query of `find` does, so of two concurrent upserts of the missing row one rejects with a unique violation ([orchid-orm#752](https://github.com/romeerez/orchid-orm/issues/752), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/to-sql.ts#L196-L280)).

## Soft delete

`delete` of a table declared with `softDelete` sets its column, queries leave the deleted records out unless `includeDeleted` or `onlyDeleted` is applied, and `delete({ hard: true })` deletes the rows.

- Orchid ORM, differs: `softDelete` of a table makes `delete` set its column to `now()` and filters the queries, and `includeDeleted` removes the filter.
  But `hardDelete` removes the filter too, so it also deletes records that are already deleted, and `delete` after `includeDeleted` sets the time of a deleted record again ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/soft-delete.md), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/soft-delete.ts)).

## Inserts beyond the parameter limit

A mutation is one statement, and the compiler rejects a statement of more than 65535 parameters, so an insert of more values must be split.

- Orchid ORM, fails: it split such an insert into several statements in one savepoint, and a failure of a later one left the transaction aborted ([orchid-orm#811](https://github.com/romeerez/orchid-orm/pull/811)).

## Bulk insert of an empty array

`insertMany` of an empty array resolves to `0`, or to an empty array of the selected fields, without running a statement.

- Orchid ORM, same: `createMany` and `insertMany` of an empty array resolve as a query of `none` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/create.ts#L711)).
- Rails, same: `insert_all` and `upsert_all` of an empty array return an empty result without a statement ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/insert_all.rb#L48-L49)).
- Django, same: `bulk_create` of an empty list returns it without a statement ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L788-L789)).
- Drizzle ORM, differs: `values` of an empty array throws an error ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/insert.ts#L157-L159)).

## Order of the rows of a bulk insert

`insertMany` does not promise the order of the rows it returns, so matching them to its records requires a key.

- Django, differs: `bulk_create` pairs the returned rows with its objects by position ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L824)).

## Moving a record to a position in an ordered list

`reorder` of `@kern-orm/reorder` moves the record of a primary key to a position among the records of a query, ordered by an integer sort column and then by the primary key, after it locks the record and the target list within the query.
The list is the whole query or the records matching `group`.

- objection-reorder, differs: `reorder` takes the ID and the position in one object, whose other key names the sort column, and runs two updates in a nested transaction: the records after the position, ordered by the column alone, gain 2, and the record takes the value of the first of them minus 1, or the largest value plus 1 ([source](https://github.com/IlyaSemenov/objection-reorder/blob/v2.0.0/src/index.ts#L36-L75)).
  It locks no record before it reads the order, only the records that its updates change, and it shifts the records also when the query has no record of the ID, whose update then changes no row.
