# Computed columns

Columns that a table defines as expressions over its other columns, which queries select, filter, and sort by their keys, such as the kind of an event that a key of its JSON details holds, and fields computed at runtime from selected columns, as `computed` and `computeAtRuntime` of Orchid ORM 1.78.47 ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/computed-columns.md)).

Preliminary decisions:

- They are not in `columns` of the table, which holds [only columns of the database](../contributing/architecture/compatibility.md#public-and-internal-types): `reorder` and `findSchemaMismatches` read it, inserts and updates take its keys, and declarations reuse it, such as `...form.columns` of `declareRows`.
- They can come in a minor version of 1.x.
  In a prototype of types, a table has them in an optional member `computed`, typed by a last type parameter of `Table` whose default is no computed columns, and `where`, `orderBy`, `select`, and the references of callbacks read the keys of both.
  The code of the repository type-checked with it unchanged, a table type written without the parameter kept its meaning, and `insert`, `update`, `Selectable`, and `reorder` rejected or left out the computed columns without a change.

Open questions:

- Decide whether a table or a schema defines them, so that they can read relations, as a schema defines relations, such as the profit of a record from its related records.
- Decide whether `select("*")` and a spread of the references select them.
- A computed column may hold a correlated query over several tables, such as the city of the next stop of a delivery, by which a list sorts and filters: it reads the row of each occurrence of the table, and the tables of the PostgreSQL schema of the `Db`.
- An index of an expression serves a computed column only when the SQL of both is equivalent, so the documentation must show how to check the plan.
- Fields computed at runtime could be [`map`](../contributing/architecture/queries/results.md#converting-results) of a query instead.
  Unlike `map`, a field of a table reads columns that the query does not select, so the query must load them and leave them out of the result.
