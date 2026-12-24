# Declarations of PostgreSQL objects

The ORM declares tables, views, and sequences with `declareTable`, `declareView`, and `declareSequence`.
A declaration states what the application relies on when it uses a named PostgreSQL object, rather than how that object is created:

- a table declaration states its columns, keys, and guarantees, such as `singleton`;
- a view declaration states its columns rather than its query;
- a sequence declaration states its name rather than its parameters, such as its start and increment.

The object need not exist when the declaration is evaluated, and `findSchemaMismatches` of `kern-orm/testing` compares the declarations of tables and views with the database once the migrations have run.

The view and function helpers of the migrator take definitions of the objects that they create, drop, replace, or recreate: `defineView` gives the query and the options of a view, and `defineFunction` the parameters and the SQL of a function ([decision](../migrations/definitions-as-values.md)).
The declarations of an application and the definitions of its migrations serve different purposes and change independently.
A migration that changes the query of a view and keeps the names and types of its columns gives the view a new definition, and its declaration in the ORM stays the same:

```ts
// migrations/0008_publish_fields.ts
import { publishedField as previousPublishedField } from "./0005_create_published_field.ts"

export const publishedField = defineView(
  previousPublishedField.name,
  "SELECT form_id, label FROM form_field WHERE published AND label <> ''",
)

export default defineMigration(replaceView(previousPublishedField, publishedField))
```

```ts
// src/views.ts: unchanged
export const publishedField = declareView("published_field", {
  formId: t.uuid.columnName("form_id"),
  label: t.text,
})
```

The distinction also leaves the verb `define` to a helper of the migrator that gives the definition of a table or a sequence, from which its helpers build steps, while `declareTable` and `declareSequence` describe the object for queries.

## Other functions that define

- `defineSchema` defines a schema of the ORM, a composition of tables, views, sequences, and relations with the entry points of queries, rather than a declaration of a PostgreSQL schema.
- `defineType` defines a type of Kern rather than a PostgreSQL type; a type of the ORM is a type of `kern-db` with operators and the factories of columns, so both packages name it alike ([decision](../types/type-names-of-both-packages.md)).
- `defineExpression`, `defineHelper`, and `defineGenericOperator` of the ORM, and `defineMigration`, `defineMigrations`, and `defineMigrationTest` of the migrator, define values of Kern rather than describe PostgreSQL objects.

## `define` for both

The ORM could keep `defineTable`, `defineView`, and `defineSequence`, giving every factory one familiar verb.
The imports would tell the two families apart, but the names alone would not tell the contract that queries rely on from the definition from which a migration creates an object.
An editor would also offer both `defineView` functions to import, and a helper of the migrator for sequences under the name `defineSequence` could take the same name of a sequence as the ORM while expressing another intention.

## `declare` in the migrations

The migrator could declare its objects and the ORM define them, which avoids the same collisions but reverses the distinction: a migration gives the definition of the object, whereas the ORM states what the application expects of it.

## Qualified names

A prefix or a suffix, such as `defineSqlView` or `defineDdlView`, would tell the factories apart at the cost of longer names.

The chosen design gives up one verb for every factory in favor of telling declarations from definitions.
Distinct names in auto-import follow from the distinction rather than from a rule that requires names unique across the packages: related concepts share a name on purpose, as `defineType` of `kern-db` and of the ORM do.
