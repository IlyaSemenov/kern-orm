# Filters and expressions

## Empty groups of conditions

An empty group of conditions compiles to valid SQL beside the conditions around it.

- Orchid ORM, fails: `orWhere` with only `undefined` values left a dangling `OR` in invalid SQL ([orchid-orm#850](https://github.com/romeerez/orchid-orm/issues/850)).

## `undefined` in an object of column values

`where({ id: undefined })` throws, naming the column, unless the type of the column replaces `eq`, and `whereDefined({ id: undefined })` leaves out the column.

- Orchid ORM, differs: `where` omits the column, so a query whose only condition is `undefined` selects every record ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/where/where.sql.ts#L352)).
  `update` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/update.sql.ts#L264-L269)) and `delete` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/delete.sql.ts#L125-L130)) without another condition throw, and so do `find` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/query-methods.ts#L504-L509)) and `findBy` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/where/where.ts#L312-L320)).
  `whereNot` compiles such an object to `NOT undefined`, which is invalid SQL ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/where/where.sql.ts#L366-L368)).

## `IN` of an empty list

`in([])` is `FALSE`, and the other branch of an `OR` stays.
A `Db` resolves a query of rows, an update, and a delete whose filter as a whole is `FALSE` without a statement where the empty result is known.

- Orchid ORM, fails: `whereNotIn`, `orWhereIn`, and `orWhereNotIn` of an empty list returned nothing, dropping the other branch ([orchid-orm#842](https://github.com/romeerez/orchid-orm/issues/842)).
  It resolves a query of `whereIn` of an empty list without querying the database ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md#wherein)).
- Rails, same: it resolves the records of a condition of an empty list without a query ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation.rb#L1465-L1466), [source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/where_clause.rb#L99-L107)).
- Django, same: it resolves a filter of `__in` of an empty list without a query, since its compilation raises `EmptyResultSet` ([source](https://github.com/django/django/blob/6.0.10/django/db/models/lookups.py#L535-L536)).

## Filters by related records

An object of conditions under the name of a relation, to one or to many and nested at any depth, compiles to a correlated `EXISTS`.
For example, `where({ fields: { label: "Email", position: 1 } })` finds forms with a field matching both conditions, and `not({ fields: {} })` finds forms without fields.

- Drizzle ORM, differs: `where` of its relational queries takes an object of conditions under the name of a relation, such as `where: { posts: { title: "a" } }`, which compiles to a correlated `EXISTS`, for relations to one and to many at any depth, so the conditions of one object match the same related record ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/relations.ts#L2239-L2284)).
  `posts: true` and `posts: false` find the records with and without any related record, `NOT: { posts: { title: "a" } }` finds those without a matching one, and `posts: {}` adds no condition ([types](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/relations.ts#L1635-L1644), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/relations.ts#L2242-L2278)).
  `where` of an update or a delete takes a SQL expression instead ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/update.ts#L613), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/query-builders/delete.ts#L242)).
- Prisma ORM, differs: a relation to many takes the words `some`, `none`, and `every`, such as `posts: { some: { title: "a" } }`, and a relation to one takes the conditions directly, as in `author: { name: "a" }`, or under `is` and `isNot` ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/queries/relation-queries#relation-filters), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L57-L102)).
  `some` compiles to a correlated `EXISTS`, `none` and `every` to `NOT EXISTS`, and `author: { name: "a" }` to a `LEFT JOIN` in a query of records, which repeats no rows ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-builders/sql-query-builder/src/filter/visitor.rs#L374-L453)).
  `some: {}` and `none: {}` find the records with and without any related record of a relation to many, and `isNot: null` and `null` those of an optional relation to one ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/core/src/query_graph_builder/extractors/filters/relation.rs#L14-L24), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/core/src/query_graph_builder/extractors/filters/mod.rs#L300-L313)).
  The conditions of one `some` match the same related record.
- Orchid ORM, differs: an object of `where` has no keys of relations ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/where/where.ts#L60-L103)).
  `whereExists("messages")`, and `whereExists((q) => q.messages.where({ text: "a" }))` with conditions, which match the same related record, compile to a correlated `EXISTS` for relations to one and to many, and `whereNotExists` to `NOT EXISTS` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md#whereexists), [test](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/orm/src/relations/has-many/has-many.test.ts#L174-L222)).
  In a callback of `where`, `q.messages.exists()` compiles to a scalar subquery, `(SELECT true … LIMIT 1)`, which is `NULL` rather than `false` without messages ([test](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/orm/src/relations/has-many/has-many.test.ts#L282-L303)).
- Kysely, lacks: it has no relations, so a filter writes the subquery of `exists` or `not(exists(…))`, which compares its columns with those of the outer table, by hand ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/recipes/0001-relations.md), [docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/recipes/0006-expressions.md#creating-reusable-helpers)).
- TypeORM, differs: an object of conditions under the name of a relation in `where` of `find`, such as `{ posts: { title: "a" } }`, joins the related table once, so its conditions match the same related record, with a `LEFT JOIN` for a relation to many and for an optional relation to one ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/SelectQueryBuilder.ts#L4640-L4681), [source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/find-options/FindOptionsUtils.ts#L95-L113)).
  With `IsNull()` of a column, the `LEFT JOIN` also finds the records without a related record.
  The join over a relation to many repeats rows, which become one entity by its primary key, and with `take` or `skip` a query of the distinct primary keys runs first ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/transformer/RawSqlResultsToEntityTransformer.ts#L108-L180), [source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/SelectQueryBuilder.ts#L3506-L3579)).
  `posts: MoreThan(0)` and `posts: LessThan(1)` find the records with and without any related record by a subquery of `COUNT(*)`, for a relation to many only, and `posts: {}` adds no condition ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/SelectQueryBuilder.ts#L4515-L4639), [source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/query-builder/SelectQueryBuilder.ts#L4488-L4494), [test](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/test/functional/find-options/basic-usage/find-options-where.test.ts#L608-L650)).
- MikroORM, differs: an object of conditions under the name of a relation, such as `{ books: { title: "a" } }`, joins the related table, with a `LEFT JOIN` for a relation to many and for an optional relation to one ([docs](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/docs/docs/entity-manager.md#searching-by-referenced-entity-fields), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/query/ObjectCriteriaNode.ts#L425-L431)).
  With `null` of a column, the `LEFT JOIN` also finds the records without a related record ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/query/QueryBuilderHelper.ts#L749)).
  The join over a relation to many repeats rows, which become one entity, and with a limit a subquery selects the primary keys of the records ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/EntityManager.ts#L320), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/query/QueryBuilder.ts#L3941-L3958)).
  The conditions of one object match the same related record, while objects of `$and` join a relation to many once each ([test](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/tests/features/query-builder/query-builder-pivot.test.ts#L225-L236)).
  The words `$some`, `$none`, and `$every` of a relation to many compile to `IN` and `NOT IN` of a subquery of primary keys instead, and `$some: {}` and `$none: {}` find the records with and without any related record ([docs](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/docs/docs/query-conditions.md#collection), [source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/query/ObjectCriteriaNode.ts#L85-L121)).
- Rails, differs: a query joins the association itself, and a hash of conditions names the joined table, such as `Customer.joins(:orders).where(orders: { state: "approved" })`, whose conditions match the same related record ([docs](https://github.com/rails/rails/blob/v8.1.4.1/guides/source/active_record_querying.md#specifying-conditions-on-the-joined-tables)).
  The `INNER JOIN` over a relation to many returns a record once per matching related record, unless the query adds `distinct` ([docs](https://github.com/rails/rails/blob/v8.1.4.1/guides/source/active_record_querying.md?plain=1#L2453-L2454)).
  `where.associated(:orders)` finds the records with any related record by an `INNER JOIN`, which repeats them too, and `where.missing(:orders)` those without one by a `LEFT OUTER JOIN` and `IS NULL` ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/relation/query_methods.rb#L57-L137)).
- Django, differs: a lookup spans a relation by a double underscore, such as `Blog.objects.filter(entry__state="approved")`, at any depth, and compiles to a join ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L526-L553)).
  The join over a relation to many returns a record once per matching related record, unless the query adds `distinct()` ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/models/querysets.txt#L504-L511)).
  `isnull=True` of a column of a related record also finds the records without a related record ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L564-L572)).
  The conditions of one `filter()` match the same related record, while chained calls of `filter()` join the relation once each ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L578-L614)).
  `entry__isnull=False` and `entry__isnull=True` find the records with and without any related record by a join ([test](https://github.com/django/django/blob/6.0.10/tests/queries/tests.py#L606-L614)).
  `exclude()` over a relation to many compiles to `NOT EXISTS`, and each of its conditions may match another related record ([source](https://github.com/django/django/blob/6.0.10/django/db/models/sql/query.py#L2108-L2126), [docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L657-L681)).

## Operators of a query of one value

The operators of the value of a query are those of the expression that `expr` gives, such as `form.fields.count().expr().gt(3)`.

- Orchid ORM 1.78.37, differs: the operators are methods of the query, such as `q.sum("points").gt(0)` ([docs](https://github.com/romeerez/orchid-orm/blob/c4d62ea0e82f6d06c3b715fcf790113b2921a7ba/docs/src/guide/aggregate.md)).

## Ranges

`between` of ordered types, such as `field.position.between(1, 10)`, compiles to `BETWEEN`, which includes both bounds.

- Orchid ORM, same: `between` of an object of `where` takes an array of two bounds, such as `{ position: { between: [1, 10] } }` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md?plain=1#L571)).
- Drizzle ORM, same: `between(column, min, max)`, and `notBetween` for the opposite ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/expressions/conditions.ts#L471-L490)).
- Kysely, same: `eb.between(expr, start, end)`, and `eb.betweenSymmetric` for bounds in any order ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L867-L920)).
- Django, same: the lookup `range`, such as `filter(pub_date__range=(start, end))` ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/models/querysets.txt#L3470-L3492)).
- Prisma ORM, lacks: a filter has `gte` and `lte` together, such as `{ position: { gte: 1, lte: 10 } }` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L424-L435)).

## Searching text

`contains`, `startsWith`, and `endsWith` of text match case, and `icontains`, `istartsWith`, and `iendsWith` ignore it.
All of them escape `%`, `_`, and `\` in the searched text, also of an expression or a query.

- Orchid ORM, differs: `contains`, `startsWith`, and `endsWith` ignore case, and `containsSensitive`, `startsWithSensitive`, and `endsWithSensitive` match it ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md#text-operators)).
  They escape `%` and `_` of a string, but not `\`, so `contains: "C:\\"` matches text that ends with `C:%`.
  In the value of a query, they put two backslashes before `%` and `_`, which `LIKE` reads as a backslash and a wildcard, and they escape nothing in an expression ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L226-L250)).
- Prisma ORM, differs: `contains`, `startsWith`, and `endsWith` match case, and ignore it with `mode: "insensitive"` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L524-L545)).
  They escape nothing, so `%` and `_` of the searched text match any characters ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/query-builders/sql-query-builder/src/filter/visitor.rs#L997-L1041)).
- Django, same: the lookups `contains`, `startswith`, and `endswith`, and `icontains`, `istartswith`, and `iendswith`, which compare the text in upper case, escape the three characters, also of an expression ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/models/querysets.txt#L3219-L3468), [source](https://github.com/django/django/blob/6.0.10/django/db/backends/postgresql/base.py#L150-L171)).
- Rails, lacks: a condition writes `LIKE` in SQL text, and `sanitize_sql_like` escapes the three characters in a string ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/sanitization.rb#L132-L138)).
- Drizzle ORM and Kysely, lack: they have `like` and `ilike` of a pattern alone ([Drizzle ORM](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/expressions/conditions.ts#L556-L603), [Kysely](https://github.com/kysely-org/kysely/blob/v0.29.8/src/operation-node/operator-node.ts#L17-L21)).

## Properties of JSON values

`get` and `getText` read a property by a key of the shape that `of` declares, such as `field.config.get("settings").getText("limit")`, as `->` and `->>`, whose results are nullable for every key.
`contains` takes a part of the shape as `@>`, `containedIn` a whole value as `<@`, and `hasKey`, `hasAnyKey`, and `hasAllKeys` the keys of its objects as `?`, `?|`, and `?&`.
`get` gives `NULL` for a JSON `null` value.

- Kysely, differs: `eb.ref("config", "->").key("settings").key("limit")` reads a path by the keys of the type of the column, and `at(0)` an element of an array ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/json-path-builder.ts#L95-L181)).
  The value of a required key of a value that is not nullable is not nullable, and with `->>`, whose result PostgreSQL gives as text, a number keeps the type `number`.
  `where("config", "@>", value)` takes a plain object of the whole type of the column rather than a part of it ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/where-interface.ts#L314-L321), [type](https://github.com/kysely-org/kysely/blob/v0.29.8/src/parser/binary-operation-parser.ts#L43-L51)).
  For `?`, `?|`, and `?&`, the operand also has the type of the column rather than that of a key ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/operation-node/operator-node.ts#L22-L28)).
- Orchid ORM, differs: `jsonPathQueryFirst("$.settings.limit", { type })` reads a value by a JSON path, a string that types do not check, and `jsonSupersetOf` and `jsonSubsetOf` are `@>` and `<@` of `unknown` operands, without tests of keys ([types](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L424-L505), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L769-L776)).
- Prisma ORM, differs: a filter takes a path as an array of strings, which types do not check, with a comparison, such as `{ config: { path: ["settings", "limit"], gt: 3 } }`, and `array_contains`, without tests of keys ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L472-L520)).
- Django, differs: a lookup spans keys and indexes by a double underscore, such as `filter(config__settings__limit=3)`, and `KT("config__kind")` gives the value as text ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L1118-L1192)).
  The lookups `contains`, `contained_by`, `has_key`, `has_any_keys`, and `has_keys` are `@>`, `<@`, `?`, `?|`, and `?&` ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L1255-L1366), [source](https://github.com/django/django/blob/6.0.10/django/db/models/fields/json.py#L151-L283)).
- Drizzle ORM, lacks: its `json` and `jsonb` columns have no operators of properties, so a query writes them in `sql` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/jsonb.ts)).

## Changes of a property of a JSON value

`field.config.set(["settings", "limit"], 5)` and `field.config.remove("placeholder")` in an update are `jsonb_set` and `#-`.
Types check the path of both, and the new value of `set`, by the shape of the column.

- Orchid ORM, differs: `jsonSet` and `jsonRemove` take a key or an array of keys, which types do not check.
  The new value of `jsonSet` is `unknown`, and may be a SQL expression.
  `jsonReplace` changes only a value that exists, and `jsonInsert` inserts an element into an array ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/operators.ts#L506-L620)).
- Prisma ORM, lacks: an update takes the whole value of a JSON field ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/data_input_mapper/update.rs#L42-L59)).
- Kysely, lacks: its builder of JSON paths only reads a value, so a query writes `jsonb_set` in `sql` or by `fn` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/json-path-builder.ts#L95-L181)).
- Drizzle ORM, lacks: a query writes `jsonb_set` in `sql`, as for the operators of [properties](#properties-of-json-values).
- Django, lacks: its database functions for JSON, `JSONArray` and `JSONObject`, only build values ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/models/database-functions.txt)).

## Arithmetic of expressions

Number types have `add`, `sub`, `mul`, and `div`, and integers and `numeric` also `mod`, whose result has the type of the expression they are called on, such as `item.price.mul(item.quantity)`.

- Kysely, same: `eb(lhs, op, rhs)` takes an arithmetic operator, such as `eb('age', '+', 1)`, and types the result by the reference on the left ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L172-L190)).
- Drizzle ORM, lacks: its operators compare values, and a `sql` fragment writes arithmetic ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/expressions/conditions.ts)).

## Casts of expressions

`cast(field.config.getText("limit"), t.integer)` is `value::integer`, whose type decodes the result, gives it its operators, and tells whether it can be `NULL`.

- Kysely, differs: `eb.cast<number>("age", "integer")` is `cast("age" as integer)`, whose result type is the type argument, which nothing compares with the SQL type or the nullability of the operand ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L1117-L1145)).
- Django, same: `Cast("age", output_field=FloatField())` converts the value to the type of the field, which also reads it ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/models/database-functions.txt#L32-L51)).

## Vectors of pgvector

`vector` of pgvector is a built-in type of arrays of numbers, whose distances are operators that compile to the operators of pgvector, such as `document.embedding.cosineDistance(embedding)` to `embedding <=> $1`, with the result of `double precision`.

- Drizzle ORM, same: `vector` of `pg-core` with required `dimensions`, of `number[]`, and the functions `l2Distance`, `innerProduct`, `cosineDistance`, `l1Distance`, `hammingDistance`, and `jaccardDistance` of a column and an array compile to the operators, `innerProduct` to `<#>` without changing its sign ([column](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/vector_extension/vector.ts), [functions](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/functions/vector.ts)).
- pgvector-node, differs: a package of its own adds the types and the functions of distances to Kysely, Knex, MikroORM, and Sequelize, which take a column by its name, and names `<#>` `maxInnerProduct` ([source](https://github.com/pgvector/pgvector-node/blob/v0.3.1/src/kysely/index.js)).
- TypeORM, lacks: a column of `vector` with `length` reads `number[]`, and a query sorts by a distance in a SQL string of `orderBy` ([docs](https://github.com/typeorm/typeorm/blob/1.1.3/docs/docs/entity/1-entities.md#vector-columns)).
- Prisma ORM, lacks: a column of `vector` is `Unsupported("vector(3)")`, which the client leaves out, so queries of it are SQL text ([issue](https://github.com/prisma/orm/issues/18442)).
- Orchid ORM pqb 0.73.49, lacks: a column of `vector` is a custom type, `t.type('vector(3)')`, of `unknown` values without operators ([source](https://github.com/romeerez/orchid-orm/blob/69c1e00283a9c08d1422d1dae6e6ef9caa52fd38/packages/pqb/src/columns/column-types/custom-type.ts)).

## Types of SQL fragments

A fragment can supply a SQL operand directly, and selecting its value requires a type that decodes it, such as `` sql(t.integer)`42` ``.

- Kysely, differs: `sql<T>` returns a `RawBuilder<T>` whose type argument describes the result without converting the value from the driver ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts)).
- Drizzle ORM, differs: `sql<T>` declares the result type, and `.mapWith()` sets the decoder of the fragment ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts)).

## Nullability of raw SQL fragments

Calling `assumeNotNull()` on a raw fragment tells TypeScript its SQL value is never `NULL` without choosing a result type.

- Kysely, differs: `$notNull()` on a `RawBuilder<T>` returns a builder for the same SQL with the result type `Exclude<T, null>`.
  This narrows an explicit `string | null` to `string`, while a fragment with the default type `unknown` still has type `unknown` ([SQL template](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L121-L124), [raw builder](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/raw-builder.ts#L98-L107)).

## Nullability of expressions

A filter such as `field.hint.isNotNull()` does not change the type of a nullable column, and `assumeNotNull(field.hint)` leaves `null` out of it.

- Kysely, same: `where("last_name", "is not", null)` keeps `null` in the result type ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L302-L307)), and `$notNull()` of an expression leaves it out ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-wrapper.ts#L254-L263)).
  `$narrowType<{ last_name: NotNull }>()` of a query also leaves it out of fields that the query has already selected ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/select-query-builder.ts#L2043-L2069)).

## Identifiers in SQL fragments

`identifier` is a function of its own, as `sql` and `param` are.

- Drizzle ORM, differs: `sql.identifier` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L872-L886)).
- Slonik, differs: `sql.identifier` ([docs](https://github.com/gajus/slonik/blob/slonik@49.13.0/README.md#sqlidentifier)).
- Kysely, differs: `sql.id` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L271)).

## Lists of SQL fragments

`joinSql` is a function of its own that joins fragments and values into one fragment, by `, ` or by a separator fragment, making each value a parameter, and rejects an empty array when it is called.

- Drizzle ORM, differs: `sql.join` takes fragments and parameters, joins them by nothing without a separator, and returns empty SQL for an empty array ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L856-L871)).
- Slonik, differs: `sql.join` requires its separator, and `sql.list` joins by `, `; both take fragments and values, and reject an empty array when the statement compiles ([source](https://github.com/gajus/slonik/blob/slonik@49.13.0/packages/sql-tag/src/sqlFragmentFactories/createListSqlFragment.ts#L18-L37), [docs](https://github.com/gajus/slonik/blob/slonik@49.13.0/README.md#L1977-L1986)).
- Kysely, differs: `sql.join` takes fragments, queries, and values, joins them by `` sql`, ` `` by default, and returns empty SQL for an empty array ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L443-L462)).
- Prisma ORM, differs: `Prisma.join`, the `join` of sql-template-tag 5.2.1, takes fragments and values, joins them by the text of a string separator, `","` by default, and rejects an empty array when it is called ([source](https://github.com/blakeembrey/sql-template-tag/blob/v5.2.1/src/index.ts#L103-L121), [re-export](https://github.com/prisma/prisma/blob/7.10.1/packages/client-runtime-utils/src/index.ts#L4)).
