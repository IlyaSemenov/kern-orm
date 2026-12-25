# Queries

## A user `OR` and the condition of a relation

`where` adds to the filters of the user, which combine with the condition of a relation by `AND`, so a user `OR` never bypasses it.

- Orchid ORM, fails: a user `OR` bypassed the relation condition ([orchid-orm#845](https://github.com/romeerez/orchid-orm/issues/845)).

## A query known to find no records

`none()` filters a query by `FALSE`, and a `Db` resolves a query of its rows, and an update or a delete of them, from a result without rows without running the statement.

- Orchid ORM, same: `none` resolves a query without querying the database by what it returns, such as an empty array, `undefined` after `findOptional`, and `NotFoundError` after `find`, and compiles a nested query with `false` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#none), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/extra-features/none/none.ts#L37-L57)).
  It also applies after `insert`, `update`, and `delete`, which then resolve to `0` without a statement.
- Rails, same: `none` adds `1=0` to the conditions, the records and `exists?` of the relation resolve without a query, and `update_all` and `delete_all` resolve to `0` without one ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/query_methods.rb#L1310-L1320), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L1455-L1461), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/finder_methods.rb#L357-L358), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L602-L605), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L1037-L1038)).
- Django, same: `none` adds a `NothingNode` to the conditions, whose compilation raises `EmptyResultSet`, so iterating the query set and `update` resolve without a query ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L1519-L1523), [source](https://github.com/django/django/blob/6.0.10/django/db/models/sql/compiler.py#L1610-L1617)).

## An aggregate of a query known to find no records

A `Db` runs the statement of an aggregate and of `exists` of `none()`.

- Orchid ORM, differs: `count` of `none` resolves to `0` and another aggregate to `null` without a query, and a grouped aggregate, a window function, and an aggregate compared by an operator resolve as not found ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/extra-features/none/none.ts#L11-L34)).
- Rails, differs: `count` and `sum` of `none` resolve to `0`, and `average`, `minimum`, and `maximum` to `nil`, or each to an empty hash after `group`, without a query ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/calculations.rb#L216-L228)).
- Django, differs: `aggregate` of `none` resolves without a query only when every aggregate has a value over no rows, such as `0` of `Count` and `None` of `Sum`, and runs it with `0 = 1` otherwise ([source](https://github.com/django/django/blob/6.0.10/django/db/models/sql/query.py#L628-L640)).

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

## Reusable clauses

`defineHelper` defines clauses of a table that `use` applies to queries of the table and its relations, including a filter and an order followed by `pluck` for an array of related values.

- Orchid ORM, same: `makeHelper` takes a callback that can return a query of `pluck`, and `useHelper` or a direct call applies it to the table or a relation inside `select` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#makehelper), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/query-methods.ts#L806-L833)).
  The resulting query takes the return mode and the array type from the helper ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/extra-features/merge/merge.ts#L31-L55)).

## Columns and expressions in one selection

`select` takes the keys of columns and, after them, a callback that returns expressions and nested queries under the keys of their fields.

- Orchid ORM, same: the last argument of `select` after column names is an object of fields, each a column name, a query, a SQL expression, or a callback of its own ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#select)).
- Kysely, same: `select` takes an array of column names, aliased expressions, and callbacks of aliased expressions, or a callback that returns an array of column names and aliased expressions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/select-parser.ts#L28-L38)).

## Joins of tables

`join` and `leftJoin` take an object of one source under a name of its own and a condition, and the callbacks read the columns of the source under `$joined`, nullable after `leftJoin`.
The source is a table without clauses, a [query](#queries-as-sources) wrapped in `from`, or a result of [`cte`](#common-table-expressions), not a relation by its name.
A callback in place of the object returns an object of one query wrapped in `from`, which can read the current row, as `LATERAL`, or of a result of `cte`, which cannot.
The condition is optional with a callback.

- Kysely, differs: `innerJoin`, `leftJoin`, `rightJoin`, `fullJoin`, `innerJoinLateral`, and `leftJoinLateral` take a source and a condition, and `crossJoin` and `crossJoinLateral` only a source ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L587-L941)).
  The source is a table by name, optionally with an alias, such as `"pet as p"`, or a subquery.
  The condition is two columns or a callback that builds it.
  The later methods name the columns as `"p.name"`.
- Drizzle ORM, differs: it has the same kinds of joins, of which the cross joins take no condition ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.types.ts#L141-L165)).
  The source is a table, a view, a subquery, or SQL text, and that of a lateral join only a subquery or SQL text.
  The condition reads the columns of the tables themselves, so a table joined twice needs an alias.
  Drizzle ORM rejects a name already used by an earlier join ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.ts#L299-L317)).
  Without a list of fields, the result has a record of each table under its name.
- Orchid ORM, differs: `join`, `leftJoin`, `rightJoin`, `fullJoin`, `joinLateral`, and `leftJoinLateral` take a relation by its name, a table with its columns, a query, or an expression of `with` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/join.md)).
  The later methods name the columns as `"message.text"`, and `"author.*"` selects the joined record.
  `join` of a callback also writes `LATERAL` when the callback returns a query with more than conditions, such as with a limit ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/join.md#implicit-join-lateral)).
  Two equal joins without dynamic values become one ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/join.md#joins-deduplication)).

## Queries as sources

`from(query)` starts a query over the rows of another query, whose columns are the fields that the query selects, and a join takes the same source.
The compiler names the source.

- Kysely, differs: `selectFrom` takes a query named by `as`, and the later methods name its columns as `"p.identifier"` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-creator.ts#L93-L114)).
- Drizzle ORM, differs: `as("sq")` names a subquery for `from` and the joins, and the conditions read its columns and the SQL expressions that have an alias of their own ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.ts#L1157-L1164)).
- Orchid ORM, differs: `from` is a method of the query of a table, `db.table.from(db.otherTable.select("foo", "bar"))`, called before `select`, and also takes several sources or the name of a query of `with` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#from)).

## Common table expressions

`cte(query)` gives the rows of a query to any number of `from` and joins, and the outermost query around the reads defines them once at its start, under a name of the compiler.
The option `materialized` writes `MATERIALIZED` or `NOT MATERIALIZED`.

- Kysely, differs: `with("name", db => query)` adds the name to the tables of the query that follows ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-creator.ts#L560-L700)).
  A builder in place of the name has `materialized` and `notMaterialized` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/cte-builder.ts#L12-L35)).
- Drizzle ORM, differs: `db.$with("name").as(query)` gives a value for `from` and the joins, and `db.with(value)` adds its definition to a statement ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/db.ts#L111-L181)).
  It writes no `MATERIALIZED` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L125-L141)).
- Orchid ORM, differs: `with("name", query)` adds the name for `from` and the joins of the query, with the options `materialized` and `notMaterialized` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/advanced-queries.md#with)).
- SQLAlchemy, same: `select(...).cte()` gives a source, whose definition the statement that reads it has at its start, under a name of the compiler unless the call gives one; `prefix_with("MATERIALIZED")` writes the option ([source](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/selectable.py#L2726-L2790)).

## Unions of queries

`unionAll` matches the fields of its queries by key, in any order, and later calls of `where`, `orderBy`, and `limit` apply to the combined rows.
It can apply a limit inside each query too, where that gives the same rows.
Each query can also select fields that the others lack, nested rows, and fixed fields, and its records have only its own fields, typed as a union.
In the other projects below, all the records have the type of the first query, so an application selects `NULL` for the fields that a query lacks.

- Kysely, differs: `unionAll` is a method that takes queries or raw expressions of the output type of the query, and writes its fields as they are, so that PostgreSQL matches them by position ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L1328-L1385), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/set-operation-parser.ts)).
- Drizzle ORM, differs: `unionAll` is a method and a function, and rejects queries whose fields are in another order ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.ts#L606-L636)).
- Orchid ORM, differs: `unionAll` is a method that takes queries or SQL expressions; `order`, `limit`, and `offset` before it apply to the first query, and those after it to all the rows ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/union/union.ts)).

## The first row of each group

`distinctOn` of keys is a method apart from `distinct`, and rejects an empty list of keys.

- Kysely, same: `distinctOn` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L413)).
- Drizzle ORM, differs: `selectDistinctOn` takes an empty list of keys and writes `DISTINCT ON ()` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/db.ts#L189-L191), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L512)).
- Orchid ORM, differs: `distinct` takes the columns of `DISTINCT ON` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md#distinct)).

## Sorting by selected fields

`orderBy` takes the keys of columns and of selected fields, with a column first when both have the key.

- Kysely, differs: `orderBy` takes the name of a column or of a selected field and writes it as it is, so PostgreSQL sorts by the field when both have the name ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/order-by-parser.ts#L22-L26), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/reference-parser.ts#L159-L164)).
- Orchid ORM, differs: `order` takes the names of columns and of selected fields other than arrays, objects, and fields computed in code, with a field first when both have the name ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/order/order.ts#L20-L50), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/column-to-sql.ts#L36-L53)).
- Drizzle ORM, differs: a callback of `orderBy` receives the selected fields ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/select.ts#L988-L1003)).

## Records in the order of a list

`positionIn(column, list)` as a key of `orderBy` sorts records in the order of the list without filtering them, and `in` filters by the list.

- Rails, differs: `in_order_of` of a column and a list both filters by the list and sorts by a `CASE` of its values, and `filter: false` keeps the other records, last; an empty list gives no records in either case ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/query_methods.rb#L670-L748)).
  `find` of a list of keys sorts the records by it in Ruby, unless the query has an order, and raises `RecordNotFound` when a record is missing ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/finder_methods.rb#L543-L587)).
- Django, differs: `in_bulk` of a list of keys gives a dictionary of the records by key, which leaves out a key without a record ([source](https://github.com/django/django/blob/6.0.10/django/db/models/query.py#L1164-L1206)).

## Rows after the values of sort keys

`after` and `before` keep the rows after, or before, the values of the sort keys of a query in its order, given under the keys of columns and selected fields, such as in a record, as a filter that keeps the order, the limit, and the fields of the query; it builds no cursors or pages.

- MikroORM, differs: `em.findByCursor(Entity, { first, after, orderBy })` reads a page and its cursors, whose anchor is the values of the sort keys, as a `Cursor`, its string of base64url, or an object or an entity; an object or an entity without the value of a sort key throws `CursorError` ([docs](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/docs/docs/entity-manager.md?plain=1#L306-L366), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/EntityManager.ts#L1126-L1167), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/drivers/DatabaseDriver.ts#L300-L329)).
  It builds `a >= ? AND (a > ? OR ...)`, and handles `NULL` with `IS NULL`, `IS NOT NULL`, and `OR col IS NULL` ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/drivers/DatabaseDriver.ts#L583-L584), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/drivers/DatabaseDriver.ts#L603-L655)).
  Pages backward take `last` and `before`, sort in the opposite order, and reverse the rows in JavaScript ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/drivers/DatabaseDriver.ts#L367-L378), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/AbstractSqlDriver.ts#L320-L322)).
- Prisma ORM, differs: `findMany({ take, skip: 1, cursor: { id }, orderBy })` reads the rows from a cursor that names an existing row by a unique field; the cursor includes that row, which `skip: 1` leaves out ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/queries/pagination#cursor-based-pagination)).
  It reads the sort values of that row by scalar subqueries and builds `(A = s AND B = s AND C >= s) OR (A = s AND B > s) OR (A > s)` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-builders/sql-query-builder/src/cursor_condition.rs#L213-L223), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-builders/sql-query-builder/src/cursor_condition.rs#L235-L301)).
  A nullable sort field adds `OR col IS NULL OR (subquery) IS NULL`, and a query whose order is nullable or not unique is processed in memory ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-builders/sql-query-builder/src/cursor_condition.rs#L358-L367), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-structure/src/query_arguments.rs#L158-L160), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-structure/src/query_arguments.rs#L209-L220)).
  Pages backward take a negative `take` ([docs](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference#findmany)).
- Hibernate ORM, differs: `query.getKeyedResultList(Page.first(25).keyedBy(Order.asc(Book_.isbn)))`, marked `@Incubating`, reads a page of `KeyedPage` into a `KeyedResultList`, whose next or previous page takes the key values of the last or the first result ([docs](https://github.com/hibernate/hibernate-orm/blob/7.4.18/documentation/src/main/asciidoc/introduction/Querying.adoc?plain=1#L637-L670)).
  It builds `a > :a OR (b > :b AND a = :a)`, without handling `NULL` ([source](https://github.com/hibernate/hibernate-orm/blob/7.4.18/hibernate-core/src/main/java/org/hibernate/query/sqm/internal/KeyBasedPagination.java#L72-L92), [source](https://github.com/hibernate/hibernate-orm/blob/7.4.18/hibernate-core/src/main/java/org/hibernate/query/sqm/internal/KeyBasedPagination.java#L122-L142)), and the previous page sorts in the opposite order ([source](https://github.com/hibernate/hibernate-orm/blob/7.4.18/hibernate-core/src/main/java/org/hibernate/query/sqm/internal/SqmSelectionQueryImpl.java#L212-L215)).
- Drizzle ORM, lacks: its guide writes the condition `or(gt(a, x), and(eq(a, x), gt(id, y)))` by hand ([docs](https://github.com/drizzle-team/drizzle-orm-docs/blob/da4799761c443c42d688e4ef0290865aba0d7237/src/content/docs/guides/cursor-based-pagination.mdx?plain=1#L110-L171)).
- Kysely, lacks: `refTuple` and `tuple` build the rows of a condition written by hand ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L596-L669)).
- Orchid ORM, lacks: the documentation of `transform` shows a cursor of one key written by hand ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/query-methods.md?plain=1#L801-L818)).
- Rails, lacks: `find_each` and `in_batches` read batches after the values of their `cursor:` columns as `a > x OR (a = x AND b > y)`, but queries have no such filter ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/batches.rb#L348-L361)).
- Django, lacks: `Paginator` slices the query by an offset ([source](https://github.com/django/django/blob/6.0.10/django/core/paginator.py#L175-L182)).
- TypeORM, lacks: `find` pages by `skip` and `take` ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/find-options/FindManyOptions.ts#L6-L16)).
- Doctrine ORM, lacks: queries page by `setFirstResult` and `setMaxResults` ([docs](https://github.com/doctrine/orm/blob/3.5.0/docs/en/tutorials/pagination.rst?plain=1#L15-L16)).
- knex, lacks: queries page by `offset` and `limit` ([docs](https://github.com/knex/knex/blob/3.3.0/docs/src/guide/query-builder.md?plain=1#L517-L535)).

## Pages with cursors

`@kern-orm/pagination` returns the items and directed cursors of a page from a lazy query, reading the PostgreSQL text of sort columns apart from mapped items and rejecting a malformed cursor.

- Drizzle ORM, lacks: [the guide](https://github.com/drizzle-team/drizzle-orm-docs/blob/da4799761c443c42d688e4ef0290865aba0d7237/src/content/docs/guides/cursor-based-pagination.mdx?plain=1#L110-L171) builds the filter by hand and takes the cursor from the returned rows.
- Kysely, lacks: [`execute`](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L2646-L2655) returns the rows, leaving the [filter](#rows-after-the-values-of-sort-keys) and the cursors to the application.
- Prisma ORM, differs: [`findMany`](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference#findmany) accepts a unique key as `cursor` and a negative `take` for a previous page, but the [application takes the key from a returned record](https://www.prisma.io/docs/orm/v7/prisma-client/queries/pagination#cursor-based-pagination) and encodes the cursors itself.
- orchid-pagination, differs: [the paginator](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/paginator.ts) provides a lazy query with a separate finalizer, converts decoded values to strings and starts at the beginning for an unparseable cursor or a different number of values.
  It [captures the fields before mapping](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/alias.ts) and [adds a NULL rank](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/order.ts) for nullable columns and fields of unknown nullability.

## Pages with a total

`@kern-orm/pagination` counts the rows and reads the page in one statement unless the count chooses the page number.

- orchid-pagination, differs: [the page paginator](https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/page/paginator.ts) counts first whenever totals are requested, optionally clamps the number to the last page, then reads the items.
  Both count an empty list as one page.

## Row locks of a query that selects related records

A row lock locks only the rows of its own query, since a nested query is a subquery of the select list, so a query names no tables to lock.
After waiting for a row that another transaction changed, PostgreSQL evaluates the select list again, so the nested queries read and lock the related records of the new row.

- Orchid ORM 1.78.37, fails: it selects a relation with `LEFT JOIN LATERAL`, so its `forUpdate()` of such a query fails with "FOR UPDATE cannot be applied to the nullable side of an outer join" and must name the table, as `forUpdate(["idea"])` ([docs](https://github.com/romeerez/orchid-orm/blob/c4d62ea0e82f6d06c3b715fcf790113b2921a7ba/docs/src/guide/transactions.md#forupdate)); PostgreSQL does not read the row of the join again after the wait, so its query gives and locks only the related record of the old row.

## Row locks without waiting

The `noWait` option of a row lock adds `NOWAIT`, such as `forUpdate({ noWait: true })`.

- Orchid ORM, fails: its `noWait()` compiles to `NO WAIT`, which PostgreSQL 19 rejects as a syntax error ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/for/for.ts#L13)).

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

## Logging statements

`onStatement` of a database receives each statement and script once it completes or fails, with its parameters, its duration, and the row count of a completed statement or the error, including `BEGIN`, `COMMIT`, and savepoints, which have a kind of their own; an error of the handler goes to `console.error`.
`log: true` writes them to the console.

- Orchid ORM, differs: `log: true` writes each query with its values, duration, and error to `logger`, the console by default, and an object of `beforeQuery`, `afterQuery`, and `onError` replaces that output ([docs](https://github.com/romeerez/orchid-orm/blob/pqb%400.73.36/docs/src/guide/orm-setup.md#log), [source](https://github.com/romeerez/orchid-orm/blob/pqb%400.73.36/packages/pqb/src/query/basic-features/log/log.ts)).
  `log()` of a query and the `log` option of a scope turn it on or off for a part of the queries, which `onStatement` leaves to the handler.
- Drizzle ORM, differs: `logQuery` of `logger` receives the text and the parameters of a query before it runs, without its duration, outcome, or error ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/logger.ts), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/runtime/core.ts#L46-L66)).
  The transactions of its postgres.js driver run through `begin` and `savepoint` of the client, whose statements it does not log ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres-js/session.ts#L141-L175)).
- Kysely, differs: a function in `log` receives the compiled query with its duration, and with its error when it failed, also for `begin`, `commit`, and savepoints, without a mark of their own ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/util/log.ts), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-driver.ts#L77-L155)).
  A query waits for the promise of the function and rejects with its error ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/driver/runtime-driver.ts#L209-L232)).
- Prisma ORM, differs: a `query` event has the statement, its parameters, and its duration, also for `COMMIT` and `ROLLBACK`, and a failed statement gives no such event ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/observability-and-logging/logging), [source](https://github.com/prisma/prisma/blob/7.10.1/packages/client-engine-runtime/src/tracing.ts#L47-L77), [source](https://github.com/prisma/prisma/blob/7.10.1/packages/client-engine-runtime/src/transaction-manager/transaction-manager.ts#L529-L559)).
