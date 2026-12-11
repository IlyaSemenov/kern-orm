# Queries

## A user `OR` and the condition of a relation

`where` adds to the filters of the user, which combine with the condition of a relation by `AND`, so a user `OR` never bypasses it.

- Orchid ORM, fails: a user `OR` bypassed the relation condition ([orchid-orm#845](https://github.com/romeerez/orchid-orm/issues/845)).

## A query known to find no records

`none()` filters a query by `FALSE`, and a `Db` resolves a query of its rows, and an update or a delete of them, from a result without rows without running the statement; a statement that may return a row without matching records, such as of an aggregate, runs.

- Orchid ORM, same: `none` resolves a query without querying the database by what it returns, such as an empty array, `undefined` after `findOptional`, and `NotFoundError` after `find`, and compiles a nested query with `false` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#none), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/extra-features/none/none.ts#L37-L57)).
  It also applies after `insert`, `update`, and `delete`, which then resolve to `0` without a statement.
- Rails, same: `none` adds `1=0` to the conditions, the records and `exists?` of the relation resolve without a query, and `update_all` and `delete_all` resolve to `0` without one ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/query_methods.rb#L1310-L1320), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L1455-L1461), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/finder_methods.rb#L357-L358), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L602-L605), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L1037-L1038)).
- Django, same: `none` adds a `NothingNode` to the conditions, whose compilation raises `EmptyResultSet`, so iterating the query set and `update` resolve without a query ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L1519-L1523), [source](https://github.com/django/django/blob/6.0.10/django/db/models/sql/compiler.py#L1610-L1617)).

## A related value and a column under one key

A field of a nested query under the key of a column replaces the column in the result, and filters and `get` keep reading the column.

- Orchid ORM, fails: it typed a key that a relation value and a column share as their intersection ([orchid-orm#790](https://github.com/romeerez/orchid-orm/issues/790)).

## Fixed fields

A fixed field never reaches PostgreSQL: the result takes its value from code.

- Orchid ORM, differs: `sql.val` of its query builder, pqb, sends the value as a parameter and reads back what the driver gives, so the value has to survive the round trip ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/expressions/val-expression.ts)).

## Conditional clauses

`use` takes a callback that returns the query with or without a clause, and `where` takes `TRUE` in place of a condition left out.
The type of the query can leave out the fields that only one branch of the callback selects.

- Orchid ORM, differs: `modify` takes a callback as `use` does ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#modify)).
  `if` takes a condition and a callback, which must return the same kind of result, such as one record or many, and the fields that the callback adds become optional ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#conditional-select), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/query-methods.ts#L1016-L1022), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/query-methods.ts#L214-L232)).
- Kysely, differs: `$if` takes a condition and a callback, and the fields that the callback adds become optional; its documentation suggests assigning the query of a conditional `where` back to its variable instead, since `$if` affects the performance of TypeScript ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L1778-L1851)).

## Columns and expressions in one selection

`select` takes the keys of columns and, after them, a callback that returns expressions and nested queries under the keys of their fields.

- Orchid ORM, same: the last argument of `select` after column names is an object of fields, each a column name, a query, a SQL expression, or a callback of its own ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#select)).
- Kysely, same: `select` takes an array of column names, aliased expressions, and callbacks of aliased expressions, or a callback that returns an array of column names and aliased expressions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/select-parser.ts#L28-L38)).

## The first row of each group

`distinctOn` of keys is a method apart from `distinct`, and rejects an empty list of keys.

- Kysely, same: `distinctOn` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L413)).
- Drizzle ORM, differs: `selectDistinctOn` takes an empty list of keys and writes `DISTINCT ON ()` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/db.ts#L189-L191), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L512)).
- Orchid ORM, differs: `distinct` takes the columns of `DISTINCT ON` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#distinct)).

## Records in the order of a list

`positionIn(column, list)` as a key of `orderBy` sorts records in the order of the list without filtering them, and `in` filters by the list.

- Rails, differs: `in_order_of` of a column and a list both filters by the list and sorts by a `CASE` of its values, and `filter: false` keeps the other records, last; an empty list gives no records in either case ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/query_methods.rb#L670-L748)).
  `find` of a list of keys sorts the records by it in Ruby, unless the query has an order, and raises `RecordNotFound` when a record is missing ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/finder_methods.rb#L543-L587)).
- Django, differs: `in_bulk` of a list of keys gives a dictionary of the records by key, which leaves out a key without a record ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L1164-L1206)).

## Row locks of a query that selects related records

A row lock locks only the rows of its own query, since a nested query is a subquery of the select list, so a query names no tables to lock.
After waiting for a row that another transaction changed, PostgreSQL evaluates the select list again, so the nested queries read and lock the related records of the new row.

- Orchid ORM 1.78.37, fails: it selects a relation with `LEFT JOIN LATERAL`, so its `forUpdate()` of such a query fails with "FOR UPDATE cannot be applied to the nullable side of an outer join" and must name the table, as `forUpdate(["idea"])` ([docs](https://github.com/romeerez/orchid-orm/blob/c4d62ea0e82f6d06c3b715fcf790113b2921a7ba/docs/src/guide/transactions.md#forupdate)); PostgreSQL does not read the row of the join again after the wait, so its query gives and locks only the related record of the old row.

## Row locks without waiting

The `noWait` option of a row lock adds `NOWAIT`, such as `forUpdate({ noWait: true })`.

- Orchid ORM, fails: its `noWait()` compiles to `NO WAIT`, which PostgreSQL 18 rejects as a syntax error ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/for/for.ts#L13)).

## Queries as Promises

A query that executes when awaited has `catch` and `finally` of a Promise, each call of which executes it again, as each `await` does, and it fits `PromiseLike` and not `Promise` in types.

- Drizzle ORM, differs: `QueryPromise` implements `Promise` in types, with the `Symbol.toStringTag` `QueryPromise`, and each call of `then`, `catch`, and `finally` executes the query ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/query-promise.ts)).
- knex, differs: a builder declares `then`, `catch`, and `finally` of `Promise` and a `Symbol.toStringTag` in types ([types](https://github.com/knex/knex/blob/3.3.0/types/index.d.ts)), `object` at runtime, and each call of them runs the query ([source](https://github.com/knex/knex/blob/3.3.0/lib/builder-interface-augmenter.js)).
- Prisma ORM, differs: `PrismaPromise` extends `Promise` in types ([types](https://github.com/prisma/prisma/blob/7.10.1/packages/client/src/runtime/core/request/PrismaPromise.ts)); it sends its request with the first call of `then`, `catch`, or `finally`, and a later call does not send it again ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/client/src/runtime/core/request/createPrismaPromise.ts)).

## Comments of statements

`comment(label)` of a query, also of an insert, an update, a delete, or a statement of SQL text, starts the text of its statement with `/* label */`, so that `pg_stat_activity` shows the label within the text that it truncates; it rejects a label with `/*`, `*/`, or a NUL character, and a nested query leaves its comment out.

- Orchid ORM, lacks: columns take `.comment(text)` ([docs](https://github.com/romeerez/orchid-orm/blob/pqb%400.73.36/docs/src/guide/migration-column-methods.md#L728)) and tables take a `comment` option ([docs](https://github.com/romeerez/orchid-orm/blob/pqb%400.73.36/docs/src/guide/define-tables.md#L22-L23)), for migrations, and a query takes none.
- Drizzle ORM, differs: `comment()` of a select, an insert, an update, or a delete, and the `comment` option of a relational query, write the comment at the end of the query that they label, such as before `UNION` for its left part ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.ts#L1089-L1095), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L566-L572)), as `/*key='value'*/` with keys and values encoded by `encodeURIComponent` for an object of tags, or as the text of a string with `/*` and `*/` changed to `/ *` and `* /` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L899-L967)).
- Kysely, lacks: its maintainers declined `comment()` in favor of `modifyFront` and `modifyEnd` ([issue](https://github.com/kysely-org/kysely/issues/1489#issuecomment-2983625424)), which take raw SQL without checks: in a select, `modifyFront` writes after `SELECT`, and `modifyEnd` at the end of the statement, inside the parentheses of a nested select, so neither writes before `SELECT` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-compiler/default-query-compiler.ts#L175-L263)).
- Prisma ORM, differs: plugins of `comments` of a client give the tags of the comment of each statement, such as the tags that `withQueryTags` passes through the async context.
  When a tag has a value, Prisma writes the tags at the end of the statement as `/*key='value'*/` with keys and values encoded by `encodeURIComponent`, so that no label leaves the comment ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/client-engine-runtime/src/sql-commenter.ts#L17-L76), [docs](https://www.prisma.io/docs/orm/prisma-client/observability-and-logging/sql-comments)).
- TypeORM, fails: `comment()` of a query builder starts the statement with the comment, but removes `*/` from the label in one pass, so `**//` gives `*/`, and keeps `/*`, which leaves the comment open over the statement ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/QueryBuilder.ts#L841-L852)).
- knex, fails: `comment()` rejects a label with `/*`, `*/`, or `?`, but on PostgreSQL only a select writes it, after its `WITH`, and an insert, an update, or a delete leaves it out ([source](https://github.com/knex/knex/blob/3.3.0/lib/query/querycompiler.js#L175-L225), [Knex PostgreSQL compiler](https://github.com/knex/knex/blob/3.3.0/lib/dialects/postgres/query/pg-querycompiler.js#L29-L90), [docs](https://github.com/knex/documentation/blob/9b49f59e34297c212d10005e84770a8ffb7856a0/src/guide/query-builder.md#L1463-L1473)).
