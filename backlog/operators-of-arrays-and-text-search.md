# Operators of arrays and of full-text search

Operators of arrays beyond `eq`, `ne`, and `in`, and the types and operators of full-text search, which kern-orm lacks.

## Arrays

The operators `@>`, `<@`, and `&&` of arrays, which Drizzle ORM gives as `arrayContains`, `arrayContained`, and `arrayOverlaps` ([docs](https://orm.drizzle.team/docs/operators)), and the filters of Prisma ORM of a list that has an element, `has`, all given elements, `hasEvery`, or any of them, `hasSome` ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/special-fields-and-types/working-with-scalar-lists-arrays)); Orchid ORM has array operators too ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/where.md#array-operators)).
Give `@>` and `<@` the names that they have for `jsonb`, `contains` and `containedIn`.

A condition that a column equals any element of an array column, `role = ANY (roles)`, is missing too, such as to join the roles that a visibility allows.

## Full-text search

The types `tsvector` and `tsquery`, the operator `@@`, and ranking by `ts_rank`, as `search` of Orchid ORM does ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/text-search.md#full-text-search)).
Prisma ORM matches a text field by `search` and sorts by `_relevance` behind the preview feature `fullTextSearchPostgres` ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/queries/full-text-search)).

An application searches a generated `tsvector` column with the configuration of its language, such as `russian`, and sorts by rank, so the design must cover:

- the configuration of `to_tsquery` and `websearch_to_tsquery`, which must be that of the column;
- a [generated column](generated-columns.md) of `tsvector`, which queries filter by but do not select by default.
