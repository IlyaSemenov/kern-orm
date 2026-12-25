# Queries as sources

- `from(query)` starts a query over the rows of another query, whose columns are the fields that the query selects ([decision](../../decisions/queries/queries-as-sources.md)).
  Its binding, and the relations in `uses` of its state, are those of the query.
- `unionAll` starts a query over the rows of [several queries](#unions).
  Both functions create a source that holds a list of queries, of which that of `from` has one, and share the runtime checks and the lowering, while the types of `unionAll` have a check of their own.
- The query over the rows is a `SelectQuery` whose table is a `RowSource` of the kind `"query"` (`query/query-source.ts`), without keys, relations, and a default scope, so every method that reads only the columns of its table works on it.
  Its name is that of the table of the query, or `union`, from which the compiler makes the alias, and which error messages give.
- Code that takes a declared table or view, `from(table)`, `defineSchema`, `aliasOf`, `columnsOf`, the name of a table in SQL text, and mutations, must reject such a source: types take an `AnyDeclaredSource`, and mutations an `AnyTable`, rather than any `RowSource`, and the runtime checks `isTableQuery`, or the kind.
  A join takes a query without clauses, as `hasNoClauses` tells, also over such a source.
  A query over such a source in SQL text is its statement in parentheses.

## Columns

- `createQueryColumns` creates a column of each projection of the query, by its key and of its type, and rejects what is no value of a column: a query without fields, of values, of an aggregate, of `exists`, or of `map`, nested rows, a fixed field, and a key that starts with `$`.
  The types of `from` reject the same by `SourceQueryCheck`, whose error names the fields, and those of `unionAll` by `UnionCheck`.
  - `from` infers the type of the query as a whole, so that the check sees every query of a union.
  - The node does not tell a query that selected nothing from one with an empty list of fields, so a query must have selected fields.
  - Only the runtime rejects a field of a query of `get`, whose type does not tell that it is `NULL` without a row; its `expr()` has a type that does.
- In types, a column has the type of its field, whose values, input, and operators must be one type rather than a union, so that a value that a filter, `matches`, or `after` takes fits every branch.
  - The check compares the types of the resulting columns, with their inputs, operators, and conversions, so a value type that is a union itself, such as of a nullable, Boolean, or enum column, passes.
  - It sees only the branches that TypeScript keeps: TypeScript reduces `flag ? form.status : form.name` to the type of one branch when the other is assignable to it, also when they encode values differently.
    Code that chooses a column by a flag must choose the condition instead, or select each column under a key of its own.
  - An optional field, an index key, and the fields of a query inside a helper that its marker does not tell are rejected, since not every record has them.
  - A column takes `null` where the value of its field may be `NULL` in the result of the query, such as of a left join or of an aggregate.
    In a query of groups, an aggregate without a filter that the query selects directly has the nullability of its argument, whose conversions `GroupValue` keeps.
- In emitted declarations, `SourceColumns` must resolve to the columns alone, and the state of `from` to the state of the outer query.
  An alias that keeps the inner state in the columns repeats it in both `table` and `fieldTypes` after a selection by key, doubling the size at each step until TypeScript fails with TS7056.
  `ColumnsFromEntries` builds the columns from pairs of keys and types so that checking a chain of sources also avoids instantiating the earlier queries at each step (TS2589).
- `mayBeNull` tells whether a column may be `NULL` at runtime, conservatively: it is never `NULL` when it leads, through any sources that no left join fills, to a column that is not nullable of a table, to a count, or to `exists`.
  The conditions of [`after` and `before`](sorting.md#rows-after-the-values-of-sort-keys) compare it by that, and take a value passed as `NULL` for any column of such a source, since the types of a column do not tell the runtime that the column is never `NULL`.
- `hasKnownSqlType` tells whether the type of a column tells its PostgreSQL type: it leads to a column of a table, or is a count.
  [`withSortKeyValues` and `createKeysetAnchor`](sorting.md#text-of-sort-columns) reject a sort key of another column, since the type of an expression tells how to decode it, not its PostgreSQL type, which the cast of the text needs.

## Rows

- The source gives the SQL rows of the query, and the query over it starts in rows `many`: the [rows mode](results.md) of the query, such as `required`, checks an executed result, so it does not apply, while the limit of `take` does.
- The source has no order unless the order chooses its rows, such as with a limit or `distinctOn`, or may change them.
  An order may change the rows when a sort key holds an aggregate, a query, or SQL text that is not known to be scalar, since PostgreSQL may assign an aggregate in it to the source or to an enclosing query.
- A [row lock](locks.md) is rejected in the query and over it, since PostgreSQL would lock the rows of its tables from the outer clause.

## Schema of a `Db`

- The state of the query over the rows keeps the table that the query reads, through any number of sources, as `ReadTable` tells, and `$execute`, `$compile`, and the queries of `transform` take it when their schema has the table.
  A join adds the relations of its source to `uses` of the query (`JoinedUses`).
- At runtime, the query is checked as a [nested query](execution.md#queries-of-a-db) is.

## Lowering

- The occurrence of the source is a `TableSourceNode`, and `lowerSource` of `lowering/source.ts` turns it into a derived source that replaces the occurrence, as that of a [page](../sql/nested-rows.md) does, in `FROM` and in joins, so that the references to its columns stay as they are.
  It is `LATERAL` for a [join of a callback](joins.md#sources).
- Code of lowering that compares sources must use `bindsReference` or `findSource` of `ast/references.ts`, which take the replaced occurrence into account, rather than identity.
- PostgreSQL can merge the source into the query over it, and then evaluates an expression of the source at each reference.
  So `isTableColumn` does not take a column of such a source for one of a table, and packing reads it from a source of its own unless `isRepeatable` tells that it leads to a column of a table or a view, or that PostgreSQL does not merge its source.
- `mayAggregate` visits the queries of the sources in `FROM` and in joins, whose aggregates can read the rows of an enclosing query.

## Unions

- `unionAll` (`query/union.ts`) takes one or more queries, either all unbound or all bound to one `Db`.
  It returns a query over their rows that has selected all the fields, so that a later `select` adds fields and replaces them by key ([decision](../../decisions/queries/unions-of-queries.md)).
- Every query must select the same fields, each as a value of one type in all of them.
  It is nullable when it is nullable in one of the queries, and `mayBeNull` is true when it is for one of them, while `hasKnownSqlType` must be for each.
  - `UnionCheck` compares the values, the inputs, the operators, and the conversions apart from `NULL`, and cannot tell apart two types that are equal in them, such as an integer and one that encodes tenths.
  - Only the runtime rejects those: it compares two types by the identity of their conversions and operators, and by `castType`, among which `text` and `varchar` are the same.
    A type whose call creates conversions, such as `t.array(t.text)` or one of `transform`, passes only when the tables share it.
    The sums that check their range share the decoder of `toSumDecoder` when their arguments share one, so the sums of an integer column and of a nullable one are alike.
    An average of integers and a `numeric` value of the same conversions differ where only the sum of the averages checks its range, as `hasCheckedSumOfAverages` tells.
- PostgreSQL gives a column of the union the type that the values of all the queries convert to.
  Lowering adds no cast to the type of the field, which would change the values of an expression, such as `avg` of a `real` column, which is `double precision`.
- Each query stays as it is in a derived source, over which its member of `UNION ALL` selects the columns by key in one order, so the order of the fields of a query does not matter.
  This order, also of the fields that `unionAll` selects, is that of the projections of the first query rather than of the keys of the columns, where those of integers come first: SQL text names the columns of an interpolated query by their positions.
  Every column of the union refers to one occurrence, a `TableSourceNode`, which the derived source in each member and that of the union replace, each in its scope, so the clauses can move into the members as they are.
- A union of one query lowers as the rows of that query.

### Clauses inside the queries

PostgreSQL does not move a limit into the queries of `UNION ALL`, so it often reads all their rows and evaluates their expressions to sort them ([decision](../../decisions/queries/unions-of-queries.md#a-limit-inside-each-query)).
With a limit, `moveClauses` of `lowering/union.ts` gives every member the filters, the order, and the limit with the offset added, and the query over the union keeps its order, limit, and offset, but not the filters.
All of them move or none does, since a filter after the limit of a member would leave the page short.

They move only when the result cannot change:

- The query over the union has no joins, groups, `distinct`, or `distinctOn`, and `mayAggregate` with `anyFragment` tells that no field reads other rows, such as `count()` or a window function.
- The filters give one value for a row at both places, as `canMoveFilter` tells: they hold neither a query nor SQL text that is not marked `scalar`, each copy of which could give another value.
- A sort key is a column of the union, and each column of the union in the order and the filters leads in every query to a column of a table or a cast, such as of `param`, of one built-in type without a collation, as `findKnownCastType` tells.
  - A parameter takes the type of the column that it is compared with, so a boundary of a `double precision` average would be rounded in a query of a `real` column.
  - A text column may have a collation of its own, by which the limit of a member would choose other rows.
- The copies add at most `maxCopiedParameters` parameters to the statement, by the upper estimate `copiedParameters` of the context, such as of long lists of `in`.
  A statement whose other parameters are close to the 65535 that PostgreSQL takes can still exceed them.
