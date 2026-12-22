# Relations through several tables

A relation across more than one table between its sides, such as the options of the answers of a form through its fields and their answers; [`through`](../docs/orm/schemas.md#relations-through-a-table) of `many` takes one table.

- `chain` of Orchid ORM queries the related records of related records at any depth, each record once ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/relation-queries.md#chain)).
- `through` could take a list of tables with their keys; a query already joins its sources from a list.
- The [decision](../contributing/decisions/schemas/many-to-many-relations.md#relations-through-other-relations) weighs naming relations and chaining them in a query.
