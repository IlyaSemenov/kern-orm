# Tables and schemas

## Reading PostgreSQL views

`declareView` describes the result columns of an existing ordinary or materialized view for read-only queries through the same schema entries as tables.
The SQL definition belongs to a migration.

- Orchid ORM 1.78.61, differs: its table factory supplies `defineView`, which applies the factory's naming convention.
  The descriptor can include the SQL body, and the application queries registered views through `db.$views`.
  Views are read-only by default; `readOnly: false` enables mutations on an ordinary view, and materialized views are always read-only ([published declarations](https://unpkg.com/orchid-orm@1.78.61/dist/index.d.ts)).
- Drizzle ORM, same for an existing view: `pgView(name, columns).existing()` describes its columns and tells Drizzle Kit to skip creating it; a view defined with `.as(query)` can instead infer the columns from the query ([docs](https://orm.drizzle.team/docs/views)).
- Prisma ORM, differs: its `views` preview feature exposes a read-only client model for a `view` block, and the developer supplies the SQL in a migration or creates the view separately.
  Prisma ORM has no schema support for materialized views ([docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/views)).

## Unions of column values

`of<T>()` of any type narrows the values that a column returns and accepts to `T`, such as a union of strings that a `CHECK` constraint allows, and types reject a `T` outside the values of the type.

- Orchid ORM, same: `narrowType` narrows the input, output, and query types of a column together ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#narrowtype)).
- Drizzle ORM, lacks: `$type<T>()` takes any type, also one outside the values of the column ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/column-builder.ts)); `text({ enum })` infers a union from a list of the values ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/text.ts)).

## Types read by a SQL expression

A custom type declares `read`, the SQL expression that reads its values, such as `extract(epoch from value)` or `ST_AsGeoJSON(value)`, and decodes its result; queries select a returned value by it, also in packed nested rows and `RETURNING`, and filter, sort, and group by the value itself.

- MikroORM, differs: `convertToJSValueSQL` of a custom type returns the SQL that reads a column ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/types/Type.ts#L48-L53)), and the query builder writes it where it maps the column of a select list, of a condition, and of an order, so a condition compares and an order sorts by the result of the expression ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/sql/src/query/QueryBuilderHelper.ts#L238-L249)).
- Doctrine ORM 3.8.0 with Doctrine DBAL 4.6.0, same: `convertToPHPValueSQL` of a type ([source](https://github.com/doctrine/dbal/blob/4.6.0/src/Types/Type.php#L227-L241)) applies in the select list, and the columns of conditions and of an order stay as they are ([source](https://github.com/doctrine/orm/blob/3.8.0/src/Query/SqlWalker.php#L1317)).
- Drizzle ORM, lacks: `customType` has `fromDriver` and `toDriver`, and a select list selects the column as it is ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/custom.ts#L200-L235), [drizzle-orm#554](https://github.com/drizzle-team/drizzle-orm/issues/554)).
  Its `forJsonSelect` changes the SQL of a column inside JSON functions, such as of relational queries, and not in a select list ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/custom.ts#L269-L325)).

## Column types defined apart from tables

A column type is a value of its own, such as of `defineType`, or of a built-in type with `transform`, which tables of any table factory import, also from a package.

- Orchid ORM, lacks: column types come from the table factory of a project, and a request for column types defined apart from it, to reuse them across projects, was closed as not planned, since they would not account for validation libraries, with a helper over `makeColumnTypes` suggested instead ([orchid-orm#405](https://github.com/romeerez/orchid-orm/issues/405)).

## `NULL` read as another value

A type of `transformWithNull` returns the value of its `decodeNull` for `NULL` instead of `null`, such as `undefined`, in every result that the type decodes.
The type takes `null` as `NULL`, unless its `encodeNull` gives another value, and its `encode` may pass other values as `NULL`.

- Orchid ORM, differs: `parseNull` of a column replaces a selected `null` with the value of its function ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#parsenull), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/column.utils.ts#L28-L30)).
  - On node-postgres, the driver parses a `jsonb` value to JavaScript before `parseNull`, so a JSON `null` value reads as the value of the function too, as `NULL` does ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/adapters/node-postgres.ts#L58-L64)).
  - An insert of one record does not call `encode` of a column for `null`, which it writes as `NULL`, while `insertMany` calls it for `null` ([one record](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/create.ts#L525-L532), [many](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/create.ts#L571-L577)).

## JSON `null` values told from `NULL`

`jsonWithJsonNull` and `jsonbWithJsonNull` return and take a top-level JSON `null` value as the marker `jsonNull`, and `NULL` as `null`, in results, values of mutations, and parameters, and `jsonbWithJsonNull` also in conditions that compare with a value, since PostgreSQL has no `=` for `json`; `json` and `jsonb` read both as `null` and pass `null` as `NULL`.

- Prisma ORM, differs: `Prisma.JsonNull` writes a JSON `null` value, and `Prisma.DbNull` writes `NULL` to a nullable field ([docs](https://github.com/prisma/web/blob/08b603bce80696c491917427507d201a4a98f6b4/apps/docs/content/docs/orm/v7/prisma-client/special-fields-and-types/working-with-json-fields.mdx#L747-L838), [values of a field](https://github.com/prisma/prisma-engines/blob/d1b3f377ca835d73fd50954a5e22128b9ebdd6b8/query-compiler/schema/src/build/enum_types.rs#L52-L67)); `equals` and `not` of a filter take both and `Prisma.AnyNull`, which matches either ([values of a filter](https://github.com/prisma/prisma-engines/blob/d1b3f377ca835d73fd50954a5e22128b9ebdd6b8/query-compiler/schema/src/build/enum_types.rs#L39-L49), [`equals`](https://github.com/prisma/prisma-engines/blob/d1b3f377ca835d73fd50954a5e22128b9ebdd6b8/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L367-L379), [`not`](https://github.com/prisma/prisma-engines/blob/d1b3f377ca835d73fd50954a5e22128b9ebdd6b8/query-compiler/schema/src/build/input_types/fields/field_filter_types.rs#L574-L585)).
  - The types of a `Json` field take no plain `null` ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/client/src/runtime/core/types/exported/Json.ts#L32-L45)), and a `null` inside a value stays a JSON `null` value.
  - A result has `null` for both ([test](https://github.com/prisma/prisma/blob/7.10.1/packages/client/tests/functional/json-null-types/tests.ts#L11-L27)).
  - The markers are instances of classes, which the client recognizes by a brand of `Symbol.for` ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/client-runtime-utils/src/nullTypes.ts#L14-L20)).
- SQLAlchemy, differs: the type binds `None` as a JSON `null` value, or as `NULL` with its `none_as_null=True`, while it always binds `JSON.NULL` as a JSON `null` value and `null()` as `NULL` ([source](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/sqltypes.py#L2950-L2974), [docs](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/sqltypes.py#L2556-L2584)).
  - A comparison takes `None` as `NULL` whatever the flag, and `JSON.NULL` as a JSON `null` value ([docs](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/sqltypes.py#L2682-L2693)).
  - A result has `None` for both ([source](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/sqltypes.py#L3007-L3012)).
- Django, differs: saving `None` writes `NULL` and `Value(None, JSONField())` a JSON `null` value ([source](https://github.com/django/django/blob/6.0.10/django/db/models/fields/json.py#L104-L118)), while `filter(data=None)` matches a JSON `null` value and `data__isnull=True` matches `NULL` ([source](https://github.com/django/django/blob/6.0.10/django/db/models/fields/json.py#L313-L320)); a result has `None` for both ([docs](https://github.com/django/django/blob/6.0.10/docs/topics/db/queries.txt#L1052-L1083)).
  Django 6.1 has `JSONNull()`, an expression that saves and matches a JSON `null` value ([release notes](https://github.com/django/django/blob/6.1/docs/releases/6.1.txt#L299-L303)), and deprecates `None` as a top-level JSON `null` value of a query, which is to compile to `IS NULL` ([release notes](https://github.com/django/django/blob/6.1/docs/releases/6.1.txt#L661-L666)).
- Drizzle ORM, lacks: a `null` value of a column, also one given for a placeholder, skips `mapToDriverValue` and the codec of the column, so it is `NULL` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L433-L436), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L1081-L1084)), and a `null` of the driver skips the codec and `mapFromDriverValue` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/utils.ts#L124-L128)), after node-postgres parsed a JSON `null` value to `null`.
- Kysely, lacks: it passes parameters to the driver as they are ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-driver.ts#L231-L234)), so `null` is `NULL`, and a JSON value is passed as the text of `JSON.stringify` ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/recipes/0010-extending-kysely.md#L100-L101)); a result has what the driver parsed.
- Orchid ORM, lacks: `create` and `update` write `null` as `NULL`, and its docs give `` () => sql`'null'` `` for a JSON `null` value ([docs](https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/docs/src/guide/columns-types.md#L486-L501)); a result has `null` for both.
  `where({ data: null })` is `IS NULL`, and `where({ data: { equals: null } })` is `nullif("data", 'null'::jsonb) IS NULL`, which matches both ([source](https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/packages/pqb/src/columns/operators.ts#L704-L715)).
- TypeORM, lacks: the driver returns `null` before it serializes a JSON value, so it is `NULL` ([source](https://github.com/typeorm/typeorm/blob/1.1.3/packages/typeorm/src/driver/postgres/PostgresDriver.ts#L763)).
- MikroORM, lacks: `JsonType` returns `null` as it is, so it is `NULL`, and returns the value that the driver parsed ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/types/JsonType.ts#L7-L32)).
- Rails, lacks: the JSON type serializes `nil` as `NULL` and deserializes the JSON text `null` to `nil` ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/type/json.rb#L14-L30)).
- Doctrine ORM with Doctrine DBAL 4.3.0, lacks: the JSON type writes `null` as `NULL` and reads both `NULL` and the JSON text `null` as `null` ([source](https://github.com/doctrine/dbal/blob/4.3.0/src/Types/JsonType.php#L40-L68)).
- knex, lacks: it passes bindings to the driver as they are ([source](https://github.com/knex/knex/blob/3.3.0/lib/client.js#L184-L186)).
- node-postgres, lacks: a `null` parameter is `NULL` ([source](https://github.com/brianc/node-postgres/blob/pg@8.23.1/packages/pg/lib/utils.js#L51-L55)), a `NULL` field skips the parser of its type ([source](https://github.com/brianc/node-postgres/blob/pg@8.23.1/packages/pg/lib/result.js#L68-L72)), and the parser of `json` and `jsonb` is `JSON.parse` ([source](https://github.com/brianc/node-pg-types/blob/v2.2.0/lib/textParsers.js#L202-L203)), so a result has `null` for both.
- Postgres.js, lacks: `sql.json(null)` sends `NULL`, since a `null` parameter skips its serializer ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/connection.js#L571)).
- Slonik, differs: `sql.json(null)` and `sql.jsonb(null)` bind the text `null` with a cast, a JSON `null` value ([source](https://github.com/gajus/slonik/blob/slonik@49.13.0/packages/sql-tag/src/sqlFragmentFactories/createJsonSqlFragment.ts#L22-L25)).
- Bun SQL, differs: `sql.json(null)` is a JSON `null` value, and a plain `null` is `NULL` ([docs](https://github.com/oven-sh/bun/blob/bun-v1.4.4/docs/runtime/sql.mdx#L372-L377)).

## Many-to-many relations

A relation `many` with `through` names a join table and the keys of both of its sides, and its query has a related record once for each row of the join table that relates it, so that rows and `count` agree.

- Orchid ORM, differs: `hasAndBelongsToMany` names a join table, which needs no declaration ([docs](https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/docs/src/guide/relations.md#hasandbelongstomany)), and filters the related table by `EXISTS` of the join table, so a record comes once whatever the number of the rows that relate it ([source](https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/packages/orm/src/relations/has-and-belongs-to-many/has-and-belongs-to-many.ts#L478-L503)).
  `through` of `hasMany` names two relations instead of a table, also by `EXISTS` ([source](https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/packages/orm/src/relations/has-many/has-many.through.ts#L31-L63)).
- Drizzle ORM, same: `through` of the columns `from` and `to` of a relation names those of the join table, which the subquery of the relation joins with `INNER JOIN` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/dialect.ts#L876-L880)).
- Prisma ORM, differs: it manages the join table of an implicit relation, while a join table with columns of its own is a model that relates to both sides, whose records a query nests ([docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/relations/many-to-many-relations)).
- Objection.js, same: `through` of a `ManyToManyRelation` names the columns of the join table, which the query of the related records joins with `JOIN` ([source](https://github.com/Vincit/objection.js/blob/3.1.5/lib/relations/manyToMany/ManyToManyRelation.js#L71-L96)).

## Columns of join tables

Relation query callbacks expose join table columns as `$through` for selection, filtering, sorting, and aggregation.

- Objection.js, differs: `extra` of the declaration lists such columns, which it adds to the related records of a query without a list of selected fields ([source](https://github.com/Vincit/objection.js/blob/3.1.5/lib/relations/manyToMany/find/ManyToManyFindOperation.js#L22-L35)).
- Prisma ORM, differs: a join table with columns of its own is a model that a query nests between the two sides ([docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/relations/many-to-many-relations)).

## Relations with a condition

`where` of `one`, `many`, and `through` gives constants of columns, which every query of the relation compares and which can complete the key of a relation `one`.

- Orchid ORM, differs: a relation takes query methods such as `where` of its table, so any condition, and creating a record through the relation sets the values of the condition ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/relations.md#on---relation-with-a-condition)).
- Drizzle ORM, differs: `where` of a relation takes conditions on columns, `AND`, `OR`, `NOT`, and SQL in `RAW`, but not on other relations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/relations.ts#L1656-L1716)); they apply to the target table, or to the source table for a relation declared by its reverse one ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/relations.ts#L2656-L2696)).

## Column naming conventions

`createTableFactory` takes any conversion of column keys to physical names, such as `toSnakeCase` or one of a legacy database.

- Orchid ORM, lacks: it has only its own `snakeCase`, and declined a function of names ([orchid-orm#197](https://github.com/romeerez/orchid-orm/issues/197)).

## Where the naming convention is set

A naming convention is an option of the declarations of tables and views, `createTableFactory`, rather than of a database.

- Drizzle ORM, same: `snakeCase` and `camelCase` of `drizzle-orm/pg-core` give `table`, `view`, `materializedView`, and `schema`, which convert the keys of the columns that they declare to `snake_case` or `camelCase` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/casing.ts)).

## Snake case of runs of capital letters

`toSnakeCase` takes a run of capital letters for one word, such as `user_id` of `userID`, `json_data` of `JSONData`, and `user_ids` of `userIDs`.

- Orchid ORM, differs: it puts `_` before each capital letter, `i_d` of `ID` and `user_i_d` of `userID`, so a table moved from it with such a key requires `columnName` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/utils.ts)).
- Drizzle ORM, differs: `user_i_ds` of `userIDs` and `ap_is` of `APIs` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/casing.ts#L3-L9)).
- Kysely with its defaults, differs: `jsondata` of `JSONData` and `parse_htmldoc` of `parseHTMLDoc` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/plugin/camel-case/camel-case.ts)).

## PostgreSQL schemas chosen at runtime

`bindSchema` takes a function of the PostgreSQL schema, which a `Db` calls for each statement, so one `db` serves the schema of each request, such as of its tenant.

- Drizzle ORM, lacks: a table belongs to the schema of its definition, with no override at runtime ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/schema.ts#L11-L42)), and dynamic schemas were requested in [drizzle-orm#423](https://github.com/drizzle-team/drizzle-orm/issues/423) and [drizzle-orm#1807](https://github.com/drizzle-team/drizzle-orm/issues/1807).
- Kysely, differs: `withSchema` gives an instance whose unqualified tables are in the schema, and the shared tables are qualified in the types of the database ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/recipes/0007-schemas.md), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/kysely.ts#L478)).
- Prisma ORM, lacks: a model with `@@schema` belongs to that schema ([docs](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/multi-schema)), and a model without it to the default schema of the client, which the `schema` option of `PrismaPg` sets, so a schema per tenant requires a client per schema ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/adapter-pg/src/pg.ts#L171-L173)), and schemas per tenant were requested in [prisma#12420](https://github.com/prisma/prisma/issues/12420).
- Orchid ORM, same: the `schema` option of `orchidORM` takes a function, which it calls for every query and subquery ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/orm-setup.md#global-db-schema)).

## Tables of several PostgreSQL schemas in one query

`schemaName` in the options of `declareTable`, `declareView`, and `declareSequence` names the PostgreSQL schema of the object, whatever that of the `Db`, so one query uses tables of several schemas.

- Orchid ORM, same: `schema` in the options of a table overrides that of `orchidORM`, and also takes a function or comes from the table factory ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/define-tables.md#table-db-schema)).
- Drizzle ORM, differs: `pgSchema(name)` gives `table`, `view`, `materializedView`, `enum`, and `sequence` that declare objects of the schema ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/schema.ts#L11-L66)).
- Kysely, differs: a key of the types of the database may be qualified, such as `"user.permission"`, and queries name the table by it ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/recipes/0007-schemas.md)).
- Prisma ORM, same: `@@schema` of a model names its schema, one of those that `schemas` of the data source lists ([docs](https://github.com/prisma/web/blob/08b603bce80696c491917427507d201a4a98f6b4/apps/docs/content/docs/orm/v7/prisma-schema/data-model/multi-schema.mdx)).

## Enums in the PostgreSQL schema of the tables

An enum named without a schema is in the PostgreSQL schema of the `Db` wherever a statement names its type, such as in the cast of a pagination cursor.

- Orchid ORM 1.78.63, lacks: `insert`, `update`, and filters by values name no type, so they work in any schema, but `updateMany` casts the values of the first row to `enum` instead of the name of the type, which fails with `type "enum" does not exist` ([published source](https://unpkg.com/pqb@0.73.52/dist/index.mjs)).
- Drizzle ORM, differs: `enum` of `pgSchema(name)` declares an enum of a fixed schema ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/schema.ts#L11-L66)).

## Tables of one row

A table declared with `singleton: true` holds at most one row, which a query of the table reads, upserts, updates, and deletes without a key or `all`.

- Orchid ORM, lacks: a table of one row has no declaration of its own, so an application either passes a constant of a sentinel key column to every query, or reads the row of a unique index of `(true)` with `take` and changes it with `all`, whose reason needs a comment at every call, such as `all().take().upsert({ data, create })` ([orchid-orm#752](https://github.com/romeerez/orchid-orm/issues/752)).

## Computed columns

The option `computed` of `declareTable` defines a column by a function that returns an expression over the columns of the table or a query of one value.
Queries select, filter, sort, and group by its key.
`"*"` leaves it out.

- Orchid ORM, same: `computed` of a table takes a callback that returns the expressions.
  Queries select them, also in nested selections, joined tables, and `returning`, and filter and order by them.
  `*` leaves them out.
  An expression given as a function is built for each query, and one computed column can read another by a method that reads `this` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/computed-columns.md)).

## Checking tables against the database

`findSchemaMismatches` of `kern-orm/testing` finds the mismatches of the tables of a `Db` and its PostgreSQL schema, such as a missing column, a column of another type or nullability, a key without a unique index, and a required relation without a foreign key.

- Hibernate ORM, same: `validate` of `hibernate.hbm2ddl.auto` checks the mapped tables and columns with their types, and settings of 7.3 add the validation of indexes and unique keys ([docs](https://docs.hibernate.org/orm/7.4/javadocs/org/hibernate/cfg/SchemaToolingSettings.html)).
- Doctrine ORM, differs: `orm:validate-schema` fails when the schema that the mapping generates differs from the database in anything, as a schema diff, unless `--skip-sync` skips the check ([source](https://github.com/doctrine/orm/blob/3.5.0/src/Tools/Console/Command/ValidateSchemaCommand.php)).
- Prisma ORM, differs: `prisma migrate diff` with `--exit-code` fails when the structure of the database differs from the schema of its models in anything that it supports, as a schema diff ([docs](https://www.prisma.io/docs/cli/v7/migrate/diff)).
- Kysely, differs: kysely-codegen generates TypeScript types from the database, and its `--verify` fails when the generated file is out of date ([docs](https://github.com/RobinBlomberg/kysely-codegen/blob/0.20.0/README.md)).
- Drizzle ORM, differs: `drizzle-kit push --explain` prints the SQL that would change the database to the tables, as a schema diff, with the status `no_changes` without a difference and `ok` with one, both with the exit code 0, or `missing_hints` with the exit code 2 when a change needs a hint, such as whether a table was renamed ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/push-postgres.ts#L146-L168), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L69-L80)); `drizzle-kit check` compares the tables with the snapshots of the migrations, not with the database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L608-L632)).
- Alembic, differs: `alembic check` fails when autogenerate would generate operations from the differences of the models and the database; it compares server defaults only with `compare_server_default` ([docs](https://alembic.sqlalchemy.org/en/latest/autogenerate.html)).
