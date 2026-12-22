# Columns of join tables

Columns of the join table of a [relation through a table](../docs/orm/schemas.md#relations-through-a-table) in a query of the relation, to select, filter, and sort by, such as when a user read a notification.
A query reads them only through a relation to the join table, whose query gives the rows of that table with a related record nested in each, so clauses and helpers of the target table do not apply to it.
Objection.js lists such columns in `extra` of the declaration, which adds them to the related records of a query without a list of selected fields ([source](https://github.com/Vincit/objection.js/blob/3.1.5/lib/relations/manyToMany/find/ManyToManyFindOperation.js#L22-L35)).

Preliminary decisions:

- The references of the callbacks hold the columns of the join table under `$through`, which no column or relation can be named, so the declaration stays as it is:

  ```ts
  notification.users
    .where(user => user.$through.readAt.isNotNull())
    .orderBy(user => user.$through.readAt)
    .select("id", user => ({
      readAt: user.$through.readAt,
    }))
  ```

- `extra` in the declaration would let object conditions and column keys name the columns, but makes the target another table in types, so that helpers of the target table would not take the query.

To solve:

- The state of a query in types needs the join table, such as in its schema context, only for a relation through a table; measure the cost with `bench:types`.
- The references are spread and returned to select every column, so `$through` must not become a field, in types as well as at runtime.
- The checks of which query an aggregate belongs to, `refersToSource` of `lowering/aggregate.ts` and `aggregatesOuterSource` and `readsOnlySource` of `ast/references.ts`, know only the source of `FROM` of their query.
- A derived page (`lowering/page.ts`) replaces only the target, so a nested query that reads a column of the join table must keep the page on its table or read the column from the page.
