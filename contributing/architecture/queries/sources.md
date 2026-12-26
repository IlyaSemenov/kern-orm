# Queries as sources

- `from(query)` starts a query over the rows of another query, whose columns are the fields that the query selects ([decision](../../decisions/queries/queries-as-sources.md)).
  Its binding, and the relations in `uses` of its state, are those of the query.
- `unionAll` starts a query over the rows of [several queries](#unions), and `cte` gives the rows of a query to [several reads](#common-table-expressions) of `from` and joins.
  Each function creates a source that holds a list of queries, which has one query for `from` and `cte`.
  They share the runtime checks and the lowering, while the types of `unionAll` have a check of their own.
- The query over the rows is a `SelectQuery` whose table is a `RowSource` of the kind `"query"` (`query/query-source.ts`), without keys, relations, and a default scope, so every method that reads only the columns of its table works on it.
  Its name is that of the table of the query, or `union`, from which the compiler makes the alias, and which error messages give.
- Code that takes a declared table or view, `from(table)`, `defineSchema`, `aliasOf`, `columnsOf`, the name of a table in SQL text, and mutations, must reject such a source: types take an `AnyDeclaredSource`, and mutations an `AnyTable`, rather than any `RowSource`, and the runtime checks `isTableQuery`, or the kind.
  A join takes a query without clauses, as `hasNoClauses` tells, also over such a source.
  A query over such a source in SQL text is its statement in parentheses.

## Columns

- `createQueryColumns` creates a column of each projection of the query, by its key and of its type, and rejects what is no value of a column: a query without fields, of values, of an aggregate, of `exists`, or of `map`, nested rows, a fixed field, and a key that starts with `$`.
  The types of `from` and `cte` reject the same by `SourceQueryCheck`, whose error names the fields.
  `unionAll` takes nested rows and fixed fields as [varying fields](#varying-fields), and rejects the rest by `UnionCheck` and `checkRecordQuery`.
  - `from` infers the type of the query as a whole, so that the check sees every query of a union.
  - The node does not tell a query that selected nothing from one with an empty list of fields, so a query must have selected fields.
  - Only the runtime rejects a field of a query of `get`, whose type does not tell that it is `NULL` without a row; its `expr()` has a type that does.
- In types, a column has the type of its field, whose values and input must be one type rather than a union, so that a value that a filter, `matches`, or `after` takes fits every branch.
  - The check compares the types of the resulting columns, with their inputs and conversions, so a value type that is a union itself, such as of a nullable, Boolean, or enum column, passes.
  - A column of types with different operators keeps those that they share, by `CommonOperators`, so that a new operator of a built-in type does not reject a query that has this type in one branch and a custom type in another.
    Any other operator becomes an `UnsharedOperator`, whose method in types is not a function, since the query that runs may lack it.
    Leaving it out would allow what only one branch takes: the base `isNull` where a type replaces it, or `null` in an object condition where a type of `transformWithNull` replaces `eq`.
  - A choice between results of `cte` requires equal sets of operators, since the types of their columns must be equal.
  - It sees only the branches that TypeScript keeps: TypeScript reduces `flag ? form.status : form.name` to the type of one branch when the other is assignable to it, also when they encode values differently.
    Code that chooses a column by a flag must choose the condition instead, or select each column under a key of its own.
  - An optional field, an index key, and the fields of a query inside a helper that its marker does not tell are rejected, since not every record has them.
  - A column takes `null` where the value of its field may be `NULL` in the result of the query, such as of a left join or of an aggregate.
    In a query of groups, an aggregate without a filter that the query selects directly has the nullability of its argument, whose conversions `GroupValue` keeps.
- In emitted declarations, `SourceColumns`, `CteColumns`, and `UnionColumns` must resolve to the columns alone, and the states of `from` and `unionAll` to the state of the outer query.
  An alias that keeps the inner state in the columns repeats it in both `table` and `fieldTypes` after a selection by key, doubling the size at each step until TypeScript fails with TS7056.
  `ColumnsFromEntries` builds the columns from pairs of keys and types so that checking a chain of sources also avoids instantiating the earlier queries at each step (TS2589).
- Types do not see every column, such as one of a query chosen by a condition, and can take its key for a field that the query over the rows selects under it ([decision](../../decisions/queries/queries-as-sources.md#columns-that-types-do-not-see)).
  So where `select` has put another field in place of a column, as `isReplacedColumn` tells:
  - `orderBy` rejects the key, and takes the column or the field from a callback, if it can be sorted by.
  - `after` and `before` cannot compare a value under the key, except an expression for the column, which has a type of its own.
- `mayBeNull` tells whether a column may be `NULL` at runtime, conservatively: it is never `NULL` when it leads, through any sources that no left join fills, to a column that is not nullable of a table, to a count, or to `exists`.
  The conditions of [`after` and `before`](sorting.md#rows-after-the-values-of-sort-keys) compare it by that, and take a value passed as `NULL` for any column of such a source, since the types of a column do not tell the runtime that the column is never `NULL`.
- `hasKnownSqlType` tells whether the type of a column tells its PostgreSQL type: it leads to a column of a table, or is a count.
  [`withSortKeyText` and `toSortKeyValues`](sorting.md#text-of-sort-columns) reject a sort key of another column, since the type of an expression tells how to decode it, not its PostgreSQL type, which the cast of the text needs.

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
  It is `lateral` for a [join of a callback](joins.md#sources): it sees the sources before it, for which the compiler writes `LATERAL` before a subquery.
- Code of lowering that compares sources must use `bindsReference` or `findSource` of `ast/references.ts`, which take the replaced occurrence into account, rather than identity.
- PostgreSQL can merge the source into the query over it, and then evaluates an expression of the source at each reference.
  So `isTableColumn` does not take a column of such a source for one of a table, and packing reads it from a source of its own unless `isRepeatable` tells that it leads to a column of a table or a view, or that PostgreSQL does not merge its source.
- `mayAggregate` visits the queries of the sources in `FROM` and in joins, whose aggregates can read the rows of an enclosing query.

## Common table expressions

`cte` (`query/cte.ts`) returns a `CommonTableExpression`, which holds the source of the rows of its query, and each `from` or join of it reads a new occurrence of that source ([decision](../../decisions/queries/common-table-expressions.md)).
The outermost query that reads the rows at any depth defines them once, in its [`WITH`](../sql.md#with).

- The source is the identity of the definition, so two calls of `cte` with one query give two definitions.
- The type holds only what `from` and the joins read: the columns, the tables, the relations in `uses`, and the binding.
  It is nominal, since they take only an instance of the class.
  Its `[queryState]` is the state of a query over the rows, so that the types of a join read its source by `StateOf` as they read a query, without a condition, which TypeScript would not resolve for a type parameter.
- The type is invariant in the columns, by `ExactColumns`, also without `strictFunctionTypes`, so that TypeScript does not reduce a choice between two results to the one with fewer columns.
  `from` and the joins take such a choice only when both have the same columns, also of different tables: `matches` and `after` would take a value for either type of a column whose types differ.
  The check is a property, not a conditional type, which TypeScript would not resolve for a type parameter, and `SameColumnsRows` of the joins is an interface, whose members a join of a query does not resolve.
- `lowerSource` turns an occurrence into a derived source whose query is a `CteNode`, which the context of lowering keeps for the outermost query, so that all the reads share the node.
  SQL text defines the rows in each query that it interpolates, so each lowers them anew, and `copiedParameters` counts the copied clauses of a union in every definition.
- Walks over the nodes of a query, such as `visitNodes`, and `mayAggregate` must not enter the query of a definition: it reads no source outside it, so its references and aggregates are its own.
- `isRepeatable` takes a column of a definition as one of `from(query)`, since PostgreSQL can merge a definition that a statement reads once.

## Unions

- `unionAll` (`query/union.ts`) takes one or more queries, either all unbound or all bound to one `Db`.
  It returns a query over their rows that has selected all the fields, so that a later `select` adds fields and replaces them by key ([decision](../../decisions/queries/unions-of-queries.md)).
- A field that every query selects as a value of one type is a column of the union, and any other is a [varying field](#varying-fields).
  A column is nullable when it is nullable in one of the queries, and `mayBeNull` is true when it is for one of them, while `hasKnownSqlType` must be for each.
  - `UnionColumns` compares the values, the inputs, and the conversions apart from `NULL`, and cannot tell apart two types that are equal in them, such as an integer and one that encodes tenths.
  - The runtime compares two types by the identity of their conversions and by `haveOneSqlType` of `type/type-name.ts`, and takes `text` and `varchar` for the same.
    A type whose call creates conversions, such as `t.array(t.text)` or one of `transform`, passes only when the tables share it.
    The sums that check their range share the decoder of `toSumDecoder` when their arguments share one, so the sums of an integer column and of a nullable one are alike.
    An average of integers and a `numeric` value of the same conversions differ where only the sum of the averages checks its range, as `hasCheckedSumOfAverages` tells.
  - Operators do not decide whether a field is a common column: the column keeps those that its types share, as in a [choice between queries](#columns).
    Types compare the operators of one name by their types, and the runtime by identity, so two calls of `withOperators` with one function give different operators, unless `defineGenericOperator` created it.
    At runtime, an operator that the types do not share throws an error with the reason when it is called.
- PostgreSQL gives a column of the union the type that the values of all the queries convert to.
  Lowering adds no cast to the type of the field, which would change the values of an expression, such as `avg` of a `real` column, which is `double precision`.
- Each query stays as it is in a derived source, over which its member of `UNION ALL` selects the columns by key in one order, so the order of the fields of a query does not matter.
  This order, also of the fields that `unionAll` selects, is that of the projections of the first query rather than of the keys of the columns, where those of integers come first: SQL text names the columns of an interpolated query by their positions.
  Every column of the union refers to one occurrence, a `TableSourceNode`, which the derived source in each member and that of the union replace, each in its scope, so the clauses can move into the members as they are.
- A union of one query lowers as the rows of that query, unless the query over it selects varying fields.

### Varying fields

A varying field is one that a query lacks, that has different types, of nested rows, or fixed.
Only the records have it, each as its query gives it.

- A `VaryingSelectionNode` selects it from the occurrence of the union, so a later `select` replaces it by key, and `clearSelect` drops it.
- No clause reads it: the columns of the union lack it, and the references to selected fields throw for it.
  Whatever reads the selected fields as SQL rejects a query that selects one, through `createVaryingFieldError`: `distinct`, `groupBy`, whose groups can hold rows of several queries, `from`, `unionAll`, and SQL text.
  Types of the selected fields (`fieldTypes`) mark it as `VaryingFieldMarker`, also beside the type of a field that replaces it only by a condition, by which `NotColumnsOfUnion` finds it.
  The keys that `orderBy` takes in types still include a varying field that every record has, as they include fixed fields and nested rows of any query: leaving it out would make every `orderBy` of records cost more instantiations.
- `unreadable` of the source holds a getter for each varying field that every query selects as a value, also by a query of `get`, which throws with the reason, among the columns and among the references of callbacks.
  Types take such a field for a column when its types differ only in what types cannot tell, or when `get` selects it, so reading it must fail at runtime.
- Types can also take a common column for a varying field, such as one that a query selects by a condition, so nothing reads a column that types do not see:
  - A selection of all the columns, by `"*"` or by a spread of the references, is rejected ([decision](../../decisions/queries/unions-of-queries.md#columns-selected-by-name)).
  - `orderBy`, `after`, and `before` reject the key of a [replaced column](#columns), and of a replaced field with such a getter.

Lowering (`lowering/varying.ts`) selects the fields so that PostgreSQL converts no value of them to a common type:

- Each query stays as it is, since its rows can depend on its fields, such as with `distinct`.
  The member of `UNION ALL` over it selects, after the columns, only the varying fields that the query over the union still selects:
  - a scalar as the text that a [packed row](../sql/nested-rows.md) has for it;
  - nested rows as JSON, or as the text of the JSON when another query has a scalar under the key;
  - `NULL` of the same type for a field that the query lacks or has as a fixed one, and nothing for a field that no query selects in SQL.
- A scalar that packing reads twice, to test it for `NULL`, is read from a subquery with `OFFSET 0` when PostgreSQL would merge the query into the member and evaluate an expression twice, as `isRepeatableField` tells: neither for a column of a table nor for a query that it does not merge, such as one with a limit.
  `OFFSET 0` in the query itself would keep PostgreSQL from applying filters and sort keys inside it.
- The last field of the member and of the query over the union is the position of the query, by which the [result plan](../sql.md#result-decoding) chooses the variant of the row.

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
