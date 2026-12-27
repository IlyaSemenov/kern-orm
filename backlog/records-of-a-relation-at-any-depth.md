# Records of a relation at any depth

Records of a relation of a table to itself at any depth through `WITH RECURSIVE`, such as the fields shown after a field directly or through others, or the ancestors of a category; nested queries of a relation reach only the depth that a query spells out.

A recursive form of [`cte`](../contributing/architecture/queries/sources.md#common-table-expressions) would cover it, whose callback receives the rows of the last step:

```ts
const branch = recursive(db.category.where({ id }).select("id"), branch =>
  db.category
    .join({ parent: from(branch) }, category => category.$joined.parent.id.eq(category.parentId))
    .select("id"),
)
```

- The read in the callback names the definition that contains it, so the compiler must not compile the definition again there.
- `WITH` becomes `WITH RECURSIVE` as a whole, where a definition also sees its own name and the later ones, so names must not be reused.
- `UNION` instead of `UNION ALL` drops the rows found before, which ends the recursion over a cycle when a row repeats whole; decide whether it is the default, and whether a query can state `CYCLE`.
- A step may compare more columns than the reference, such as walking the previous versions of a document only while they are of the same group and date.
- The order of the rows is not that of the depth, so a query that needs it must select the depth.

In other projects:

- Kysely: `withRecursive` lets the query select from the name that it defines ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-creator.ts#L560-L700)).
- Orchid ORM: `withRecursive` takes a query and its recursive step ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/advanced-queries.md#with)).
