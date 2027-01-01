# Tables, schemas, and Db

`declareTable`, `declareView`, and `declareSequence` declare what queries rely on of a named PostgreSQL object, such as its columns and keys, rather than how the object is created, so the object need not exist when they are called ([decision](../decisions/schemas/declarations-of-database-objects.md)).

- **Column** (`table/column.ts`): a type with column attributes: its physical name, whether the name comes from a declaration, `nameDeclared`, which calling `columnName()` sets to `false` on the returned column, the key that it forms alone, the primary key or a unique key, whether the database gives it a value when an insert omits it, as `hasDefault` marks it, its default of kern-orm, as `default` gives it, and its default of updates, as `defaultOnUpdate` gives it.
  A column is not a type: SQL fragments and parameters accept only types, and type changes such as `nullable` and `transform` precede column attributes.
  Its type tells the kind of that key: `"primaryKey"` after `primaryKey`, `"unique"` after `unique`, `undefined` for a type without attributes or after `columnName` of a type, and a union where the type does not tell, such as `Column<T>`.
  A column forms one key at most: `primaryKey` and `unique` reject a column that forms a key, in types and at runtime, and in types also a column whose type does not tell its key.
  Its type tells whether it has a default of an insert, of the database or of kern-orm: `true` after `hasDefault` or `default`, `false` for a type without attributes, and `boolean` where the type does not tell, such as `Column<T>`, which an insert requires unless the column is nullable.
  The type tells it by a member of its own, absent at runtime, since the attribute `hasDefault` tells only a default of the database, which [the schema check](#schema-check) verifies.
  - A default of kern-orm is a value of the type of the column or an expression of its values, raw SQL, or a function that returns one, which [an insert](mutations.md#values) calls for each record that omits the column; a function is always called, also for a type whose values may be functions.
  - `default` rejects `undefined`, in types and at runtime, since it would give no default; a later `default` replaces an earlier one.
  - A column may have both defaults of an insert; an insert then gives the default of kern-orm.
  - A default of updates takes what a default of kern-orm takes, which [an update](mutations.md#values) sets in a column that it omits, and `defaultOnUpdate` rejects `undefined` as `default` does.
    It keeps whether an insert may omit the column, in its attributes and in its type, since an insert does not give it: a column requires `hasDefault`, `default`, or a nullable type for that.
    The type of a column does not tell it, so that no column costs types more for it.
- **Table** (`table/`): immutable descriptor of a physical table name, its columns, its keys, and a PostgreSQL schema that it may name, with no relations or database connection.
  `declareTable` accepts types and columns and turns each type into a column without a key or a default.
  A column is found only under an own key of the columns: a lookup ignores properties inherited from the object prototype, such as `toString`.
  - `isDeclaredSource` tells a declared table or view at runtime by its kind, and nothing checks the rest of its shape.
  - A column of a declared table or view has its physical name: `declareTable` and `declareView` name a column by its key, or by the convention of `createTableFactory`, unless `columnName` names it, and record the name as a name of the declaration, without changing a column definition that they take, so that each declaration that shares a definition names it.
    A declaration of a table or view replaces a name so recorded, so a column of another table or view, such as `form.columns.userId`, takes the name of its key and of the convention where it is reused, whatever its physical name in its source, also one of `columnName`; `columnName` of the reused column names it for the declaration that reuses it ([decision](../decisions/schemas/physical-names-of-declared-columns.md)).
    The type of a column does not tell that it has a name, and a `RowSource` built without these functions may have a column without one, so the code that reads the physical name of a column of a `RowSource` falls back to its key.
  - A key of one column is marked on its column, and a key of several columns is a list of them in the options of `declareTable`, so that each key has one place; a key with a predicate is always in the options.
    `declareTable` rejects several columns marked with `primaryKey`, a primary key both on a column and in the options, a list of fewer than two columns as a key, a key of the options with an unknown or repeated column, a nullable column of the primary key, and two keys of the same columns in any order.
  - `keys` of a table holds the primary key, or `undefined`, and the unique keys, those of the columns in their order followed by those of the options, as frozen lists of column keys; a primary key of the options keeps its order.
  - A key whose unique index is partial is declared in the option `unique` by an object of `columns`, even of one, and `where`, the predicate of the index (`table/unique-key.ts`), so that the declaration states what the database has ([decision](../decisions/schemas/predicates-of-unique-keys.md)).
    - `where` takes `notNull` of a column of the key, with which the key holds for every record, since a unique index allows several records with `NULL` anyway.
      It is not of a column of a type marked as composite, since `IS NOT NULL` is false for a composite value with a `NULL` field.
    - `where` takes `null` of the column of `softDelete`, with which the key holds only among the records that are not deleted, as `isScopedKey` tells; queries rely on it only with the [default scope of the table](queries/filters.md#scoped-keys).
      The key cannot have the physical column of `softDelete`, whose `NULL` would make every indexed row distinct.
    - `createKeyPredicate` rejects any other test; types do not check the column of a test.
    - Keys of both kinds are in `unique` of `keys`, and `predicates` of `keys` holds the predicates apart from them, which `findKeyTests` reads for the target of `ON CONFLICT` and for [the schema check](#schema-check).
      It is optional and absent from the parameters of `TableKeys`, so types give such a key as its columns alone.
  - `declareTable`, `declareView`, and `declareSequence` reject an unknown option at runtime too, by `rejectUnknownOptions` of `utils/options.ts`, so that a minor version can add an option without changing what an existing declaration does.
  - `schemaName` in the options of `declareTable`, `declareView`, and `declareSequence` names the PostgreSQL schema of the object in every statement, before that of the `Db` or of `toSQL`, so that one statement uses objects of several schemas ([decision](../decisions/schemas/postgresql-schema-of-a-table.md)).
    - The compiler qualifies the name in one place, `compileObjectName`, for queries, mutations, and names interpolated into SQL text alike.
    - The type of a table or a view tells the schema by its parameter `SchemaName`, since types find the key of the target of a relation in the schema by the type of the target, and two tables of one name and the same columns differ only by their PostgreSQL schemas.
    - A view takes only this option: `declareView` rejects the options of tables, at runtime also in a variable of a wider type, which types accept.
    - `getDeclaredSchemaName` of `utils/schema-name.ts` rejects a value other than a non-empty string, such as a function, which only `bindSchema` takes.
  - Physical names must fit the 63 bytes that PostgreSQL keeps of an identifier: it truncates a longer name with only a notice, so two names that share their first 63 bytes would name one table, column, or PostgreSQL schema, such as of two tenants.
    - The functions that declare tables, views, rows, and sequences reject a longer name by `checkIdentifierLength` of the [builder API](sql.md), also of a column, whether it comes from `columnName`, a naming convention, or the key.
      `checkSchemaName` of `utils/schema-name.ts` rejects a longer `schemaName`: `bindSchema` checks a string once and the result of a function at each call, `toSQL` of an unbound query checks its option, and a declaration checks its own.
    - They count bytes in UTF-8, since a declaration has no connection that tells the encoding or `max_identifier_length` of the server; counting 4 bytes for each character other than ASCII, as for the names that the compiler generates, would reject names that PostgreSQL keeps.
      In another server encoding a name may take more or fewer bytes; the [schema check](#schema-check) finds a table or a column whose accepted name PostgreSQL has truncated.
  - Keys state what the database guarantees, by a constraint, a unique index, or the query of a view; kern-orm creates no constraints from them.
  - A table declared with `singleton: true` in the options of `declareTable` holds at most one row, which a unique index of `(true)` must guarantee, which [the schema check](#schema-check) verifies, and queries of the table start as queries of that row ([queries](queries/filters.md#queries-of-a-singleton-table)).
    - It is an option rather than a key without columns, such as `unique: [[]]`, which would read as a key that matches every row ([decision](../decisions/schemas/singleton-tables.md)).
    - `singleton` of a table tells it, and `declareTable` rejects an option that is not a boolean.
    - The type of a table tells it by its parameter `Singleton`: `true` or `false` of a literal option, `false` without it, and `boolean` where the types do not tell it: for an option that is not a literal, such as of a variable of type `TableOptions`, for a union of options of different values, which may include `undefined`, and for a table typed as `Table<Name, Columns>`.
  - `softDelete` in the options of `declareTable` names the column that holds when a record was deleted.
    `delete` sets it ([mutations](mutations.md#soft-delete)), and the queries of the table leave the deleted records out ([filters](queries/filters.md#default-scope-of-a-table)).
    - `checkSoftDelete` of `table/soft-delete.ts` requires a nullable column of `timestamptz`, also with a precision: `now()` in a `timestamp` column would depend on the time zone of the session.
      It rejects a default of the database or of kern-orm, for inserts or updates, under any key of the physical column, since an ordinary insert or update could mark the record as deleted by it.
    - A singleton table rejects the option.
    - The parameter `SoftDelete` of the type of a table is the key of the column, `undefined` without the option, and a union with `undefined` where the types do not tell it.
    - Types check that the column is nullable and has no default of inserts by `SoftDeleteOption`, which reads only the columns that the options may name, so that the option costs other tables little ([decision](../decisions/mutations/soft-delete.md#check-of-the-column-in-types)).
      A function that is generic over the options can declare a table with inferred type parameters, unless its options may name an unsuitable column.
      Only the runtime checks the SQL type, `defaultOnUpdate`, the other keys of the physical column, and the column of an option whose type does not tell that it is given, such as of a variable of type `TableOptions`.
  - `computed` in the options of `declareTable` holds the functions of the computed columns by their keys, which queries [read as columns](queries/selection.md#computed-columns) ([decision](../decisions/schemas/computed-columns.md)).
    - `defineComputed` rejects a key that a column has, that starts with `$`, or that is `*` or `__proto__`, and calls no function, since a function may read a table of a module that is still loading.
    - They are in `computed` of the table rather than in `columns`, so inserts, updates, keys, relations, `columnsOf`, `reorder`, and [the schema check](#schema-check) know only the columns of the database.
      A view, declared rows, and the rows of a query have none.
    - The last parameter `Computed` of the type of a table holds a column without a key and a default for each of them, of the type of the operand that its function returns.
      `ReadableColumns` gives both kinds of columns from one member for types only, named by a symbol, so that a union of tables keeps the computed columns of each with its columns.
      It intersects them with `columns` of each table, so that code generic over a table reads those that its constraint of `columns` tells.
    - `ReadableKey` takes the keys of `ReadableColumns`, including those of `columns` in code generic over the table.
    - Types tell only the computed columns that the options are sure to have: those of every branch of a union of options, without optional ones.
      Where the options have others at runtime, a spread of the references selects them too, and their keys name them in `orderBy`, which types do not tell.
    - Two tables whose functions read each other are circular for TypeScript until one function declares the type that it returns.
  - The type of a table tells its keys by `TableKeys`, from the types of its columns and its options, and gives `AnyTableKeys`, which tells none, where the types do not tell them: for a column whose type does not tell its key, for several columns marked with `primaryKey`, for options whose keys are not tuples of single column keys, such as with a union in a key or in the list of unique keys, and for a table typed as `Table<Name, Columns>`.
    A union of options gives the union of their keys; the options of `declareTable` are a required parameter of its second overload, so that options that may be `undefined` give the keys of the columns as one of them.
  - `TableKeys` holds the keys only in a member that takes and returns them, so that it is invariant in them, and that is required and named by an unexported symbol, so that no assignment gives a table more or fewer keys, and a type that drops the member, such as `Pick` of `primaryKey` and `unique`, tells no keys.
    Its members `primaryKey` and `unique` have the types of `AnyTableKeys`, so that intersecting it with `AnyTableKeys`, as the `this` types of query methods do, compares no tuples.
  - `declareTable` computes the keys of a table before writing them as the arguments of `TableKeys`, since a deferred type reference, or a type parameter that `infer` leaves for `never`, makes the type of a table generic, which TypeScript instantiates with the query states over it again on each call, such as of `$execute` ([benchmark](../../benchmarks/types/queries.bench.ts)).
  - `createTableFactory` returns `{ declareTable, declareView, declareRows }` with the signatures of the standalone functions and one naming convention for them.
    Its `columnName` callback maps a column key to its physical name.
    It applies only to columns that `columnName()` does not name in the declaration, and in declared rows only to columns without a name, and shared columns remain unchanged.
    Applications can use `toSnakeCase` or supply another conversion, such as for a legacy database.
    - The callback is called once for each such column and must return a non-empty string, which the table checks, since PostgreSQL rejects an empty name only when a query runs.
    - The option belongs to the declarations of tables rather than to a database, since a table knows no database and has one set of physical names in every schema ([decision](../decisions/schemas/column-naming-conventions.md)).
    - `toSnakeCase` (`table/snake-case.ts`) starts a word at a capital letter after a lowercase letter or a digit, so that digits stay in their word.
      A run of capital letters is one word, such as `user_id` for `userID`, and its last letter starts the next word before a lowercase letter, such as `json_data` for `JSONData`, unless that letter is an `s` that ends the key, a plural, such as `user_ids` for `userIDs`.
      Case does not tell a plural before another word from a word such as `Is`, as in `url_is_valid` for `URLIsValid`, so a key such as `IDsList`, which gives `i_ds_list`, requires `columnName`, and so does one that mixes cases in a word, such as `serverIPv4`, which gives `server_i_pv4`.
    - Only column names are derived, since `declareTable` and `declareView` take the physical name of the table or view, and declared rows have none.
    - A derived physical name must differ from the physical name of every other column of the table, such as with keys `formId` and `form_id`, since two keys would silently read one column.
      Duplicate names set with `columnName` are allowed, as in `declareTable`, which without a factory also allows a name of `columnName` that is the key of another column.
- **Declared rows** (`table/table.ts`): immutable descriptor of the columns of rows that a statement of SQL text names, such as those of a common table expression or of a derived table, which `declareRows` creates of types and columns, with `kind` `"rows"` and no name, keys, or singleton flag.
  It is not a `RowSource`: only [`rowsOf`](types/sql-fragments.md) takes it, for the name that the text gives the rows, and the functions that take a table or view, and `defineSchema` as a part, reject it at runtime with a message that names `rowsOf`, by `isDeclaredRows`, which tells it by its kind.
  - A column keeps the physical name that it has, of a declaration or of `columnName`, since rows of SQL text most often carry the columns of a table under their names, such as those of `RETURNING *`; a column without a name is named by its key, or by the convention of `createTableFactory`, whose function is called only for such a column, and a name that the function returns and another column has is rejected, as in a table.
    Every column records its name as a name of a declaration, so other declared rows keep it and a table or view that reuses the column replaces it.
  - A column loses its key and defaults, in its attributes and in its type, `Column<T, undefined, false>`, since such rows have none.
  - Column keys are checked as those of a table.
  - Nothing checks the columns against the SQL text that gives the rows.
- **View** (`table/table.ts`): `declareView` describes an ordinary or materialized PostgreSQL view with named, typed columns and no keys, defaults, or singleton guarantee.
  It rejects a column with a key or a default, in types, apart from a default of updates, which the type of a column does not tell, and at runtime.
  A view participates in schemas and reads like a table, including correlated queries.
  Mutation entry points require a table in types and reject a view at runtime ([decision](../decisions/schemas/read-only-views.md)).
- **Schema** (`schema/`): immutable collection of tables, their relations, and sequences with query entry points.
  `defineSchema` composes it of tables and sequences by their keys and of other schemas, whose table objects, relation definitions, and sequences it includes as they are, so the same table belongs to several schemas and a query of an included schema runs on a `Db` of the composed one.
  A part must be a schema or an object of tables and sequences by their keys: `defineSchema` rejects a declaration as a part, such as `defineSchema(form)`, and a key of any value other than a table, a view, or a sequence, also of code without types.
  A key has one table or one sequence, and a table has one key in a schema, whereas a sequence may have several, since it has no relations: composition rejects a key of two different objects and a table under two keys, and includes an object that several parts include under the same key once.
  Relations are declared per schema, not per table, so schemas sharing a table have different relations; the relations of a table in a schema are those declared under its key.
  - A query is tied to a table by object identity, so it cannot run against a table variant such as one with a different physical name ([backlog](../../backlog/table-variants.md)).
    This covers tables shared between schemas that differ only in PostgreSQL schema and relations.
  - The type of an object part without sequences gives its tables as the part itself, rather than splitting its keys by the kind of their objects ([decision](../decisions/schemas/sequences-in-object-parts.md)).
- **Sequence** (`schema/sequence.ts`): immutable descriptor of the name of a PostgreSQL sequence, and of a PostgreSQL schema that it may name as a table does, which `declareSequence` creates and a schema includes beside its tables, in `$sequences`.
  A schema and a `Db` give a reference of each sequence under its key, created once, unbound for a schema and bound to the `Db` for a `Db`, as the queries of their tables are.
  - Interpolated into SQL text, a reference is the name of the sequence, which the compiler qualifies with the PostgreSQL schema of the sequence or of the statement and checks against the sequences of a `Db`, as the name of an interpolated table.
  - `nextval`, `currval`, and `setval` of a reference are expressions of the type `bigint`, which decodes a `bigint`, as of a column of that type.
    They take the sequence as a constant of its qualified name cast to `regclass`, such as `nextval('"app"."form_number_seq"'::regclass)`, rather than as a parameter, as PostgreSQL writes the default of a `serial` column, so that the name adds no parameter and the template of a script takes `nextval` and `currval`.
  - A reference bound to a `Db` compiles only in a statement of that `Db`, in its name and in its functions alike, and an unbound one in a statement of any `Db` whose schema includes the sequence.
  - `setval` takes `isCalled` as a Boolean alone, which becomes `TRUE` or `FALSE` in the text.
  - The value of `setval` is nullable when its operand is, since PostgreSQL gives `NULL` for a `NULL` value and leaves the sequence unchanged.
- **Relation** (`schema/relation.ts`): relation of a table of a schema to the records of a target table, `many` or `one`, by columns of the two tables compared with SQL `=` in order.
  `many` and `one` declare it, and `$relations` of a schema defines it under the key of its table and its name, returning a new schema.
  A definition is an object that composition carries by identity: a relation that several parts include is one definition, and another definition of a relation of a table is rejected, whether it comes from another part or from `$relations` of a schema that has the relation, even with the same columns.
  `$relations` rejects a target outside the schema and checks the keys: own columns of their tables, the same number of them, at least one, and pairs of columns that `isEqualityCompatible` accepts.
  In types, an error of a wrong key lists the columns that it can name, so `EqualityKey` and `RelationKey` infer their unions, which errors would otherwise name by an alias with the type of the whole table.
  It also rejects a relation name that is a key of a column or a computed column of its table or starts with `$`, in types and at runtime, since the references of `select` have both the columns and the relations of the table.
  `one` and `many` reject a key that they do not take, also in `through`, since an ignored condition would give records that the relation should leave out, and an ignored misspelling of `required` would give `null` where a query should reject.
  `one` infers the type of its keys, which accepts any member, so `MemberCheck` rejects the others in the type that it infers.
  For keys typed as a union, it infers one of them, so types can accept a key that only another one has and that a relation does not take, which `one` rejects at runtime.
  The schema keys of the source and the target table of a definition are the same in every schema that has it, since composition includes every table of a part under its key.
  - The columns `to` of a relation `one`, together with the columns that its `where` compares with a value other than `NULL`, include a key of the target, primary or unique, so that they match at most one record; columns beyond a key are allowed.
    `one` rejects other columns `to` in types where the type of the target tells its keys, and `$relations` at runtime.
    In types, a `where` or a value of it that may be missing completes no key, nor does `null`, unless `encodeNull` of `transformWithNull` writes another value for it.
    The signature of `encode` does not tell which values it writes as `NULL`, so types count their columns into the key.
    `$relations` checks the key by the written values.
    `one` rejects a key `to` typed as a union only when all of its columns together include no key of the target, and a target typed as a union of tables only when no table of the union has a key among them.
  - A relation `many` can go through a table of the schema, a join table or one of records of its own, by `through`: the columns `from` of the source equal the columns `from` of the table, and its columns `to` equal the columns `to` of the target, each pair of keys checked as those of a direct relation ([decision](../decisions/schemas/many-to-many-relations.md)).
    - `many` has one signature for both, since an overload would report a wrong key of any relation by the errors of the last overload.
    - The return type of `many` gives the table of the declaration, or `undefined` without `through`, by which `$relations` rejects a table outside the schema in types and gives the queries of the relation the [columns of the table](queries/selection.md#nested-queries-and-relations).
  - `where` of `one` and `many`, and of `through` for its table, gives constants that columns of the table equal, by SQL `=`, or `IS NOT DISTINCT FROM NULL` for `NULL`, which `$relations` turns into `constants` and `throughConstants` of the definition ([decision](../decisions/schemas/conditions-of-relations.md)).
    - `$relations` rejects a key that is not a column, `undefined`, an expression, a query, and a value other than `NULL` of a column whose type has no SQL `=`.
      The value is the one that `transformWithNull` of the type writes; it is a parameter of the statement, as a value of a condition is.
    - Types check a constant by the input of the type of its column, so they accept `undefined`, and an expression or a query for a column that takes any value, such as of `jsonb`; `many` reports an unknown column only in an object literal.
    - A relation with `where` cannot be required, in types and at runtime.
  - A relation `one` whose columns `to`, with those that `where` fixes, include only keys that hold among the records that are not deleted has one of them as `scopedKey` of its definition, which its [queries](queries/filters.md#scoped-keys) keep.
    It cannot be required, since a foreign key cannot reference a partial index, which only the runtime checks.
  - A relation `one` is required only when `one` sets `required: true`, since only a foreign key or another guarantee of the database, which kern-orm does not know, ensures the record; a relation `many` is not required.
    Without its record, a query of a relation `one` that is not required, has a filter, or is to a table with [soft delete](queries/results.md) gives `null`, or `undefined` for a value of `get`; a query of any other relation `one` rejects.
  - `$relations` rejects a required relation with a column `from` that is nullable by `isNullable` of its type, since a record with a `NULL` key has no related record; types do not check it, since `one` does not always know its source table, such as outside `$relations`.
  - In types, `required` of type `boolean` gives query results with `null`, as when the relation is not required, and `required` typed as an optional property, which may be missing at runtime, gives the union of its value and `false`.
    Keys typed as a union, such as by a conditional choice, give the union of what `required` of each gives.
    Types reject some unions whose members differ in having `where` or in the optionality of `required`, depending on the member that `one` infers ([backlog](../../backlog/conditional-keys-of-a-relation-one.md)).
- **Db** (`execution/db.ts`): a schema bound to a database and a PostgreSQL schema; it compiles and executes queries over the tables and sequences of its schema.
  `bindSchema` creates it from a `Database` of the database layer, which knows no schemas, so that code without schemas, such as the migrator, takes the same database.
  The PostgreSQL schema is resolved when a `Db` compiles a query, and a compiled statement never changes afterwards.
  `$schemaName` resolves it when read, calling the function of `schemaName` as compiling a query does, and is `undefined` for a `Db` bound without one.
  An enum whose name has no schema is in the PostgreSQL schema of the statement, that of the `Db` or of `toSQL` of an unbound query, whatever that of the declaration of a table: a cast, such as of `param`, knows no table ([decision](../decisions/schemas/postgresql-schema-of-an-enum.md)).
  `qualifyTypeName` of `type/type-name.ts` names it in a cast and in the check of the schema; without a schema of the statement, PostgreSQL resolves the name through `search_path`.
  Another name, such as one given to `defineType` in its options, is written as it is, so PostgreSQL resolves it through `search_path` unless it has a schema ([backlog](../../backlog/types-in-the-postgresql-schema-of-a-db.md)).
  `$database` is the database that a `Db` is bound to, typed as the `Database` of the layer, so that code given the `Db` of an application, such as a migrator, needs nothing else and nothing of the ORM.
  - `bindSchema` also takes a function that returns the database, such as of dependency injection, so that a module-level `Db` runs on the database of the current context, as `schemaName` resolves its schema.
    The `Db` calls it in the async context of the caller for each statement that it runs on the database, including a query of `$query` when it executes, but not one of `$queryOn`, at the start of `$transaction`, `$ensureTransaction`, `$session`, `$lock`, `$tryLock`, and `$pollLock`, when `$afterCommit` adds a callback, and when `$isInTransaction()`, `$isInTransactionBlock()`, or `$database` is read; never when a database is created, a schema is bound, or a query is built or compiled.
    The methods that return a promise reject, rather than throw, when the function throws.
    It rejects a result that is not a database by `isDatabase`, such as `undefined` of a missing provider.
  - The function must return the same database within a transaction or session.
    Inside the callback of `$transaction`, `$ensureTransaction`, or `$session` of the `Db`, also of `$ensureTransaction` that joins a transaction of the database, a call for which the function returns another database rejects; outside such a callback, such as in a transaction of the database or of another `Db`, it is not checked ([decision](../decisions/schemas/database-of-the-current-context.md)).
    The same check applies when the callback returns a query directly.
    `DbOf` types the `Db` of a schema, and a `Db` of every schema that includes it fits that type, since the types of entries and relations accept more tables and relations, so code shared by several schemas takes such a `Db` as a parameter.
    Comparing two `Db` types compares the states of the queries of their entries, since a query is covariant in its state; the methods of a `Db` and a schema are generic or typed by `this`, so that comparing them compares no queries.
  - `AnyDb` exposes the shared `$` members of a bound schema and types `$schema` as `AnySchema`.
    A lookup by an arbitrary string must use the table or sequence descriptor map, since a schema entry can be either kind ([decision](../decisions/schemas/entries-of-any-db.md)).

Members of schemas and `Db` other than tables and sequences start with `$`, and table and sequence keys must not.
Column keys must not start with `$` either, which keeps such names free for members of the column references passed to query callbacks.
In tables and views, `*` is not a column key either, since [`select`](queries/selection.md) takes it for all columns.

## Schema check

`findSchemaMismatches` (`inspection/schema.ts`, exported from `kern-orm/testing`) compares the tables and views of a `Db` with the catalog of the PostgreSQL schema of each: that of its declaration, or else that of the `Db`, or `current_schema()` without one.
A required relation between tables of two schemas needs a foreign key to the target in its own schema.
Each mismatch identifies the object by its key in the `Db` schema, describes the problem, and indicates whether it affects reads.
For a relation, `key` identifies the source table.
Returning a list lets tests in any test runner filter out accepted mismatches and assert that the list is empty.

- It reads `pg_catalog` through `$database` of the `Db`, so that it runs in the ambient transaction, such as a test transaction in which migrations have created the tables, and reads `$schemaName` once.
  `information_schema` omits unique indexes that no constraint creates, such as partial ones and those of expressions, and hides objects by privileges.
- It requires PostgreSQL 17, for `to_regtypemod`, and rejects on an older server before reading the catalog.
  It reads the columns of PostgreSQL 18, `conenforced` and `conperiod`, from the row of `pg_constraint` as JSON, so that the statement runs on PostgreSQL 17, which lacks them.
- Each table exists as a table, ordinary, partitioned, or foreign, or as a view, ordinary or materialized, with each column under its physical name; columns of one physical name are each checked.
- Each column is of its `sqlType`: `to_regtype` and `to_regtypemod` resolve it as the casts of queries do, by the name that `qualifyTypeName` gives, and `format_type` of the result is compared with that of the column, so that aliases, such as `int4` and `integer`, match, and type modifiers, such as of `varchar(255)`, must match.
- A declaration made with `declareView` requires an ordinary or materialized view.
- Only the columns and their types of a view are checked, since the catalog tells neither the nullability of its columns nor what its query guarantees; a required relation of a view is not checked.
- A column of a table whose type is nullable has no not-null constraint, and one whose type is not nullable has a valid one: on PostgreSQL 18, `attnotnull` is also true for a `NOT VALID` not-null constraint, which rejects `NULL` of new rows but not of existing ones.
- A column marked with `hasDefault` has a default, an identity, or a generated value; a default of a column without it is not a mismatch, since it breaks no insert or query of the table, unless it is the column of `softDelete`, whose default could mark inserted records as deleted.
  A default of kern-orm requires no default of the database, since an insert gives its value.
- A column of a table that the table does not declare is a mismatch only when it has a not-null constraint, valid or not, and no such value, since every insert of the table fails on it.
- Each key of a table is backed by the unique indexes that PostgreSQL infers as the arbiters of the target of `ON CONFLICT` that `onConflict` and `upsert` build for it: of the set of its columns in any order, ignoring `INCLUDE` columns and repeated columns, without expressions, valid, and without a predicate or with one that the declared predicate of the key covers ([decision](../decisions/schemas/backing-of-keys.md)).
  One of them must exist, and none may be deferrable, since PostgreSQL rejects an insert with a deferrable arbiter even beside one that is not.
  - The check recognizes only a predicate that joins tests of `IS NULL` and `IS NOT NULL` with `AND`, and the declared predicate covers it when it has all its tests, by column and operator.
    PostgreSQL infers an index by any predicate that the condition implies, such as `code IS NOT NULL OR archived` by `code IS NOT NULL`, which the check does not take for an arbiter.
  - One of them must have exactly the declared predicate, or none for a key without it, since the declaration states what the database has.
  - The check does not read the collations and the operator classes of an index, so it takes for granted that the index compares values as `=` of its columns does, also in `affectsReads`.
  - A predicate that tests a column of a composite type, or of a domain over one, cannot back a key.
  - A singleton table is backed by such an index of the single expression `(true)`, without a predicate.
- Each required relation `one` between tables is backed by a foreign key that includes its pairs of columns, in any order, and is valid, enforced, and not deferrable, since a deferrable one allows a missing record within a transaction.
  - The other columns of the key, such as a tenant ID, have a valid not-null constraint unless the key is `MATCH FULL`, since PostgreSQL does not check a row of a `MATCH SIMPLE` key with `NULL` in any of its columns.
  - The `PERIOD` of a temporal key is not a pair of the relation, since the key does not compare the ranges by equality.
  - The constraints that PostgreSQL adds to each partition of a partitioned target are ignored, since the record may be in another partition; a key that a partition of the source inherits counts.
- A mismatch has `affectsReads: false` when it changes neither the rows nor the success of a query in a transaction that does not write its table and, for a relation, the target ([decision](../decisions/schemas/effect-of-mismatches-on-reads.md)):
  - a column of the declared type with type parameters, when the declared type resolves to one without them, such as `varchar(255)` declared as `varchar`, unlike `char(3)` declared as `char`, which is `char(1)`;
  - a column declared as nullable that has a not-null constraint;
  - a column marked with `hasDefault` without a default, or the column of `softDelete` with one;
  - a column that the table does not declare and every insert must give;
  - a unique key, a singleton table, or a required relation whose only flaw is a deferrable index or foreign key, whose violations only the transaction that makes them sees;
  - a unique key whose index lacks the declared predicate or a part of it, which guarantees the key all the same.

  Every other mismatch has `affectsReads: true`, also a doubtful one.

- A message names a column by its key, followed by its physical name when it differs, and a key by its column keys.
