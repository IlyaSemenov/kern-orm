# Relations through several tables

A relation across more than one table between its sides, such as the options of the answers of a form through its fields and their answers; [`through`](../docs/orm/schemas.md#relations-through-a-table) of `many` takes one table.

- Applications of Orchid ORM use both forms often: relations declared through other relations, also `one` through `one`, such as the customer of a shipment through its order, and `chain` in a query, whose result they sort, aggregate, and nest further.
  Until then, a query nests the relations and flattens the records in `map`, or joins the tables.
- A path of relations `one` alone gives at most one record, so it should be a relation `one`, which `through` of `one` rejects.
- A step keeps its own [condition](../docs/orm/schemas.md#relations-with-a-condition) and soft delete; a query may need the deleted records of a middle step alone.
- A path through a relation `many` must tell whether a record comes once for each path, as with `through` of one table, or once.
  Test sums, `count`, pages, and filters by the relation for both.
- Such relations can come in a minor version of 1.x, since a declaration of a new form can give `$through` another shape: for one table, it keeps the columns of the table, and for several, it holds the columns of each under a name, such as `user.$through.answer.value`, as `$joined` does.
  In a prototype, the declaration listed the tables with their keys and names, such as `{ as: "answer", table: answer, from: "fieldId", to: "authorId" }`, and the query joined them in turn from the target.
  The types of queries also took a relation `one` through a table.
  - An overload of `many` for the list added errors to the calls with a wrong key of one table, so the list needs a function of its own or a place in the one signature of `many`.
- Decide whether a declaration lists tables with their keys or names relations of the schema; `through` takes neither a list nor a string, so both are additions.
- `chain` of Orchid ORM queries the related records of related records at any depth, each record once ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/relation-queries.md#chain)).
- The [decision](../contributing/decisions/schemas/many-to-many-relations.md#relations-through-other-relations) weighs naming relations and chaining them in a query.
