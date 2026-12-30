# Selection

- A query returns only explicitly selected fields, and `select("*")` selects all columns of the table, except over [`unionAll`](sources.md#varying-fields), which rejects it.
  A query starts without fields, except that of `unionAll`, which starts with [those of its queries](sources.md#unions).
  A fixed argument that names a single column guarantees its field.
  Keys chosen from a union, an index signature, or an array of unknown length are optional in the result and in references to selected fields unless another selection or argument guarantees them ([decision](../../decisions/queries/dynamic-column-keys.md)).
  A key must be typed as string literals, `string`, or a template: a key typed as a member of a string enum is not told as the column of its value, so that it loses or mistypes the field beside a key or a selected field of that value ([decision](../../decisions/queries/string-literal-column-keys.md)).
  A record is a plain object, so reading an optional field whose key names a member of `Object.prototype`, such as `toString`, gives the inherited member when the query does not select it, which its type does not include ([backlog](../../../backlog/prototype-members-as-keys-of-optional-fields.md)).
- A selected field other than a fixed field and a [varying field of a union](sources.md#varying-fields) is a projection: an expression, the key of the field, and the type of the expression, which decodes its values; the projections are the result fields of the compiled query.
  A projection of nested rows has the result plan of their query instead of a type.
  An expression without a type, such as a raw fragment of `sql`, cannot be selected, since a TypeScript type does not determine how to decode its values; it is rejected at runtime by its missing type and in types by the mark of `TypedExpression`, which selection requires, `Expression` includes, and `AnyExpression`, such as an operand of a generic operator, lacks.
- Each `select` appends fields under new keys and replaces fields under existing keys without moving them; the same expression can be selected under several keys.
  Two fields that select the same expression, such as `random()`, may have different values, so [a sort key](sorting.md) or a key of a group or of `distinctOn` names its field.
  The last selection of a key determines the whole field, such as its expression and its decoding type, so each key has one field and repeating a column is idempotent, within a call as well as across calls.
  Result types merge fields by replacing overlapping keys, independently for each branch of a union of records or selections; a result of `any` stays `any`.
  Numeric keys are normalized to strings before merging, matching JavaScript object keys.
  A lookup through an index signature includes the values of overlapping fields from either selection and `undefined` for a missing field, including in references to projections.
  An optional selection retains the input field's requiredness and allows either its previous value or the selected property value, including `undefined`.
  `clearSelect` removes all fields and keeps the other clauses.
  Outside helper callbacks, TypeScript can reduce a union to a query of fewer fields when the shared fields have compatible types and the other state parts match; selecting a key hidden by that reduction replaces its runtime field.
- A callback of `select` comes last, alone or after column keys or `"*"`, and such a call selects the same fields as a call of the keys followed by one of the callback, in types and at runtime ([decision](../../decisions/queries/keys-before-a-callback-of-select.md)).
  Types take one list of keys and one callback, so a list of keys that may be one of several, such as `[] | ["id"]`, must be in a call of its own before that of the callback.
  A callback before another argument rejects at runtime too, and `"*"` after the first argument is the key of a column, so that a list of keys chosen at runtime does not select all columns after other keys.
- `orderBy` takes the keys of [columns and selected fields](sorting.md).
  The keys of other methods, such as `groupBy`, and column references name only the columns of their source, and those of an object condition also its relations.
- A fixed field (`query/fixed.ts`), which `fixed` creates, is a field whose value comes from code and never reaches PostgreSQL, unlike `param` ([decision](../../decisions/queries/name-of-fixed.md)): it has no projection, and its value is in the result plan ([SQL generation](../sql.md#result-decoding)).
  - It is not an expression: types take it only in a selection, and at runtime it rejects as an operand, also as the value of a column of an unknown type, and `get`, `pluck`, and the aggregate methods reject it as their value.
  - Types keep the literal type of a primitive, such as `"none"`, so that a branch beside a column gives a union of its values, and leave objects and arrays mutable.
  - A selection holds it in place among its fields, so a later selection replaces it by key as any other field; reading it among the references of the callback of `orderBy` throws, as reading nested rows does, rather than dropping a sort key silently, and a query that selects a field conditionally must sort by it under the same condition.
  - Its record holds the value by reference, the same in every row.

## Nested queries and relations

- The references of the callbacks of a query, of `select`, `where`, `having`, `groupBy`, `orderBy`, `get`, `pluck`, the aggregate methods, and `update`, have the columns of the query source and the relations of its table in the schema context of the query, all as own enumerable properties, so returning or spreading them in `select` selects every field their type has; those of a union also have a property that throws an error then.
  The relations make each call with a callback cost more in types ([decision](../../decisions/queries/relations-in-callbacks.md)).
  A relation gives an unbound query of its related records over a new occurrence of the target table, in the context of the target table in the same schema, even for a query of a `Db`.
  Its relation filter compares the columns of the keys with SQL `=` in order, and columns of the target with the constants of `where` of the relation, built from SQL nodes rather than by calling the `eq` operators of their types.
  So the condition of a relation applies wherever its query does, such as in object conditions, `exists`, sort keys, and aggregates, and no method removes it, also not `includeDeleted`.
  - A query of a relation through a table joins a new occurrence of the table to the target, in `joins` of its node, and its relation filter compares the columns of the table with those of the parent row.
    The constants of `where` of `through` are in `ON` of the join, beside the keys of the target and the default scope of the table.
    So it has a row for each pair of a row of the table and a record of the target that it relates, which every clause, aggregate, and `exists` reads alike ([decision](../../decisions/schemas/many-to-many-relations.md)).
  - The references of the callbacks of such a query, but not of the queries nested in it, have the columns of the joined table under `$through`, a getter of the prototype of the references, so that returned or spread references select no field of it.
    The context of the query holds the joined source at runtime and the type of these references as `refs` in types, which every callback intersects with its references without a condition of its own ([decision](../../decisions/schemas/many-to-many-relations.md#columns-of-the-join-table)).
    `ThroughRefs` declares `$through` as an accessor of a class, which TypeScript leaves out of a spread; it still rejects references returned without a copy, since it takes `$through` for a field of them.
    - `$through` has no relations, and [`after` and `before`](sorting.md#rows-after-the-values-of-sort-keys) read the value of a sort key of it by the key of its selected field.
    - A helper of the target table applies to such a query, and its callback has [no `$through` in types](helpers.md).
    - The checks of the query that an expression or an aggregate reads take the joined sources of the query beside its table (`QuerySources` of `ast/references.ts`).
  - The references of a query with [joins](joins.md) have the columns of its sources under `$joined` in the same way.
  - In types, a schema context whose table key is `string`, such as that of the queries a `Db` accepts, has no relations, since queries of relations there would keep the queries of a `Db` from being assigned to them.
  - `relationNamesOf` lists the relations of the table from the context of the query, without starting their queries, so that an extension reads neither the context nor the references of a callback.
    It returns strings, since the schema of a query may define relations that are missing from its type, such as when it is passed as a query of a part of the schema ([decision](../../decisions/queries/names-of-relations.md)).
    `RelationNameOf` reads the names from the schema context in types: `never` for a context without relations, and `string` for one whose table key is not known.
    `RelatedQueryOf` gives the query of the relation of such a name, as the references of the callbacks have it, and `AnySelectQuery` where the names are `string`.
    Both must stay conditional types themselves rather than aliases of one, so that emitted declarations name them instead of the parts of the state.
- The callback of `get`, `pluck`, and an aggregate method can return an expression or a query of one value, including the result of `defineExpression`.
  A scalar query supplies its expression through `expr`.
  Reading a value requires its type, while counting it requires only its SQL.
  - Without its row, such a query is `NULL`, as in an expression, and types give it its value there, `ScalarValue`, unlike a nested query of a selection, which keeps its rows mode: the projection of `get` and `pluck` is one scalar, which `coalesce`, a sort key, and the argument of an aggregate read as one.
  - The projection holds the node of the query, so that a sort key of the value is its projection and the statement evaluates the query once.
  - The argument of an aggregate does not refer to a source of its query outside the nested query, so the aggregate reads it from a derived source ([SQL generation](../sql.md)).
  - Counts take a `ScalarQuery`; operations that use the type of the operand take a `TypedScalarQuery`, as the first operand of `coalesce` does.
    The state adds the relations of such a query, as those of a nested query of a selection; a query of a column and `count()` pay nothing for them, since the state of an aggregate of a callback is an alias of its own ([decision](../../decisions/aggregates/aggregate-state-of-callbacks.md)).
- A selected field is an expression with a type, a query with either binding, also [converted in code](results.md#converting-results), whose rows become the value of the field, or a fixed field.
  A nested query bound to a `Db` runs only in a statement of the same `Db`, since the statement takes the options of its `Db`, such as the PostgreSQL schema; lowering checks the `Db` by identity at any depth, and types do not check it.
  So `toSQL` of an unbound query rejects a nested query bound to a `Db`, which `$compile` of that `Db` compiles.
  Nested rows are the result that their query would give when executed; the state of the nested query adds the relations it selects to the state of the parent.

## Queries of `$select`

- `$select` of a `Db` and of a schema starts a bound or an unbound query of one record whose fields are the values of expressions, the results of independent queries, and fixed fields, with the first two selected in one statement without a source.
  It takes an object of the fields that the callback of `select` returns, under the same rules, and reads its keys and values when it is called.
  - The field of a query has the result that the query gives when it is executed: its rows are nested, so a query of one row without its row rejects with `NotFoundError` whose path is the field.
  - Its state has the record, rows `one`, and the relations that its queries select, as `SelectionState` gives them.
  - The methods `$select` are independent of the tables and relations of their schema, so that they are the same in every schema and `Db`; a query of `$select` of a `Db` is checked when it runs, as an awaited query is.
- The query is a `RecordQuery`, a class apart from `SelectQuery`, with the members that differ by binding and `toSQL`, since the methods of a query of a table have no source to apply to.
  It is covariant in its state and its binding, like `SelectQuery`.
  A selection rejects it as a field, in types and at runtime.
- `$execute` and `$compile` of a `Db` take a query of `$select`, a [query of `transform`](results.md#converting-results), and a [mutation](../mutations.md) beside a query of a table, and check them in the same way: in types the relations that they select, and at runtime their `Db`, the relations, the bound queries, and the tables at any depth.
  A [query of SQL text](../sql-queries.md) executes when awaited instead.
  Their parameter is constrained by a union of the four classes rather than overloaded, since a call that matches no overload reports the errors of the last overload, which would name another class ([decision](../../decisions/queries/execute-parameter.md)).
