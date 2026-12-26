# Helpers

- `use` returns the query of its callback, which must have the source occurrence of the query the callback receives at runtime and the same binding in types.
  The check does not tell a derived query from an ancestor, which drops the clauses added after it.
  A callback can apply a clause in one branch and return the query it receives in the other ([decision](../../decisions/queries/conditional-clauses.md)).
  Branches of a callback that leave different states give a union of queries, which takes the methods that keep the state, such as `orderBy`, and `where` unless one of the queries is guaranteed, but not those that change it, such as `select` and `take`, unless TypeScript reduces the union to a query of fewer fields ([decision](../../decisions/queries/state-changing-methods-on-unions.md), [backlog](../../../backlog/conditional-filters-of-required-relations-in-use.md)).
- The callback of a helper of `defineHelper` receives a query with either binding whose result is a marker record.
  The effect of the helper is read from the query it returns and describes its selection, rows mode, and whether the callback ends the guarantee of the row, which its query starts with.
  - The effect records only the rows mode that the callback ends with: `required` is typed as `take`, so a query of one row keeps its rows mode in types while the helper makes it `one`, and a helper that calls `nullable` before `optional` or `required` passes types on a query of values and fails at runtime.
  - The effect records only whether the callback ends the guarantee, not which call ends it: a helper that calls `required` makes the row of a required relation `nullable` in types, as a filter does, while the helper makes it `one`.
    Branches that differ only by a filter give one query type.
    On a required relation, the branch without the filter keeps the guarantee and the other ends it, so the type allows both, and the methods that change the state, such as `exists`, apply.
    A branch that ends with rows `optional` or `nullable` does not affect the guarantee of the other branches.
  - The marker starts with no selected keys and accumulates their union on every selection, including through another helper.
    The marker prevents a branch selecting extra keys from being reduced to one selecting fewer fields or none, preserving possible overwrites of input fields.
  - The public type of a helper holds the record of the selected fields without the marker, so that the record of a query does not get it.
    Declarations can name the marker without an import, so that a module can export a helper whose `map` nests the record inside its result ([decision](../../decisions/results/key-of-the-marker-of-a-helper.md)).
  - `ResultOf` of a helper gives the fields that its callback selects, what its `map` gives, or one value of `pluck` or `get` for each branch, without the fields or grouping of the query it is applied to ([decision](../../decisions/queries/result-of-a-helper.md)).
  - Each branch must retain the marker on its records, convert records with `map`, or select a value with `pluck` or `get`.
    A record selection after `clearSelect` lacks the marker, an aggregate method or `exists` makes an aggregate query, and `transform` leaves no select query, so the helper rejects each.
  - A branch returning values requires a query of records, since its effect cannot tell which calls preceded the value ([decision](../../decisions/queries/values-of-a-helper.md)).
    The callback's schema context carries a mark that survives the replacement of the record, so a separate query of values fails the check of the result.
    The effect replaces the entire selection with the value and carries its `valueType` for grouping, operators and `coalesce`.
    It applies the filter and the limit to one row of `get` as for records, then changes rows `nullable` to `optional` as a direct `pluck` does.
    A helper that only filters or sorts keeps the selected value and its type.
  - The callback of `map` in a helper keeps the fields selected before the helper where its result keeps the marker, which TypeScript copies through a spread, the rest of a destructured record, and a generic function of the record ([decision](../../decisions/results/fields-kept-by-map-of-a-helper.md)).
    The effect records such a result as an extension of the record: its fields, which the record merges as those of `select`, and the keys that the helper knows and the result lacks, whose fields types take for removed by the callback.
    The helper knows the keys that the marker lists, of the fields that it has selected, and those of the fields that a result of an earlier `map` gave; the marker of a selection under a key of any string lists every key.
    In the callback of a helper, `map` also adds the keys of the fields of such a result to the `fieldTypes` part of the state, so that the effect tells a field that a later `map` removes; outside of a helper, `map` leaves the part as it is.
    A field of the query becomes optional, keeping its type, where the result gives a field under a key that the helper knows as optional, since types do not tell whether the callback removes it.
    Where only some results of an earlier `map` gave the key that the result lacks, types leave the field of the query out, while the record keeps it where that `map` did not give the key.
    A marker other than that of the row that the callback receives does not tell the fields of the query: it comes from a record inside the row, such as one that an earlier `map` wrapped in an object or an array, also with fields added inside, or from a record of another query, such as of a nested query.
    With such a marker, the helper knows every key, as after a selection under a key of any string, so types take every field of the query that the result lacks for removed.
    Types tell markers apart by their keys, so a record of another query with the same keys passes for the record of the helper ([decision](../../decisions/results/fields-kept-by-map-of-a-helper.md)).
    Any other result, such as a new object or a string, replaces the record, for each member of a union.
    A record that the callback puts inside its result, such as in an object or an array, lacks in types the fields that only the query selects before the helper ([backlog](../../../backlog/records-nested-in-the-results-of-map-of-a-helper.md)).
    Where the helper is applied to a query whose records lack the marker, types remove the marker from these records as well, within a few levels of object literals, arrays, and tuples, and leave any other type that holds one as it is, such as a class or a `Map`; applied in a callback to the query of another helper, whose records have the marker, they keep it, since a later `map` may take one out ([decision](../../decisions/results/records-nested-by-map-of-a-helper.md)).
    There, an optional field of such a record and its fields under a key of any string get the type of the field of the query as well, which the record keeps where the callback does not give it.
    Types give the callback only the fields that the helper selects and those of an earlier `map`, while at runtime it also receives those selected before the helper.
    So a field that the helper adds only under a condition, such as with `...(flag ? { slug: "a" } : undefined)` next to the spread record in an earlier `map`, or with `...(flag ? { slug: columns.name } : undefined)` in `select`, has the type that the helper gives, while the callback receives the field that the query selects under the same key when the condition is false ([decision](../../decisions/results/fields-kept-by-map-of-a-helper.md)).
    A key given in every case, such as `slug: flag ? "a" : undefined` in `map`, or with [`fixed`](../../../docs/orm/queries/composing.md#conditional-fields) in `select`, replaces that field.
    The callback must leave the fields that the helper does not know as they are, or replace the record: types take them for unchanged where the marker stays, also when a generic function removes one by its key, such as `omit(row, "id")`, or converts fields by their types, such as each `Date` to a string, which TypeScript does not tell; a function that converts every field changes the marker too, so its result replaces the record.
    A parameter of the callback with a type of its own, such as of a function that is not generic over the record, has no marker, so its result replaces the record.
    A query of values, and one that `map` already converts, reject a helper that selects fields or maps them, as the callback could not read their fields.
    A query of values also rejects a helper with any branch ending in rows `nullable`.
    A helper that only filters applies to a query that `map` converts.
    The check of a mapped result rejects a helper that maps a value by the `valueType` part that `map` keeps.
  - A helper that only selects fields and maps them also applies to a [mutation](../mutations.md#helpers), with its `use`.
  - A branch selecting records adds or replaces fields and the [types of their values](aggregates.md#groups) by the same merge as `select`.
  - The aggregate fields and values of a helper narrow on a grouped query, whether the helper or the query groups it.
    A helper that groups only conditionally does not narrow them.
  - A helper checks that its callback returns the input query or one derived from it, also when called directly.
    The returned query keeps the binding and the `Db` of the input query.
- In types, the callback of a helper defined with a query of a schema or a `Db` receives a query of the relations and the table key of its schema context.
  At runtime, it receives the query the helper is applied to, whose schema shares the definitions of the relations by identity when it includes that schema.
  The callback reads relations by name from the query it is applied to, so applying a helper that selects relations of its schema context requires a query of its table under the same key with those relations, also when it is called directly.
  Relations of other schemas that the helper selects, such as of an independent query that it nests in a field, stay in the state of the result for the `Db` to check; a helper defined with a table reads no relations.
  The effect does not record the relations that a condition or a key of `groupBy` of the callback reads, which stay out of the state, so types accept a helper that filters or groups by a relation of its schema context on a query without the relation, where the callback fails to read it.
  `HelperState` leaves out the `refs` of the schema context, such as `$through` of a query of a [relation through a table](selection.md#nested-queries-and-relations), also when the helper is defined with such a query.
  A helper requires its target table of the queries that it is applied to, but not a table that they go through.
  So in types, the callback of a helper has no `$joined` of the query that it is applied to.
  The `refs` of the query that the callback returns are thus those of the sources that it [joins](joins.md): the effect records them as `joined` and adds them to the query, so that the later callbacks receive the columns of these sources.
  A helper that joins requires a query of many rows, as `join` does.
  Branches that differ only by their joins give one query, whose types tell only the sources of every branch.
  Types also accept a helper with a branch that joins nothing on a query of one row, where `join` fails at runtime.
  TypeScript may reduce such branches to one of them, as it reduces a choice between two such queries outside a helper: where they join rows under one name and one has more columns, the type of `$joined` may leave those columns out, so selecting the whole source replaces a field that keeps its former type.
- The type of a helper is invariant in its effect, by `ExactEffect`, also without `strictFunctionTypes`, since TypeScript does not tell apart the calls of most helpers of different effects ([decision](../../decisions/queries/choice-between-helpers.md)).
  So a helper does not stand for one with a different effect, such as one that selects other fields, takes one row, filters, or joins a source under another name.
  For this comparison, the effect records the keys of the fields selected or added in any branch, including optional fields.
  `ComparedEffect` leaves out the types of the values, which differ for a column selected by its key and in a callback.
  `use` accepts a choice between helpers of different effects only where TypeScript finds one type for both as it infers the argument, such as one helper that filters and one that sorts; a callback of `use` that makes the choice gives the results of both.
  The effect of a helper that selects no relations is the same whether it is defined with a table or with a schema.
- `defineExpression` returns its callback, so it only gives the callback its types: a query of a schema or a `Db` gives the relations of its schema context, and a table only the columns.
  At runtime, the callback receives the references that its caller passes, so it refers to the columns of their occurrence of the table, in whichever query it is called.
  - A call has the type that the callback returns, which must be an expression or a query of one value, so it keeps the nullability and the operators of its values, and `select` takes it as it takes that value: an expression without a type, such as a raw fragment of `sql`, cannot be selected ([selection](selection.md)).
  - The result is a type parameter, which gives `and`, `or`, and `not` in the callback no table, so they reject objects of column values there; `matches` and a `where` in the callback take them.
    No signature was found that both keeps the type of an expression and takes such objects in `or`, which reads its table from the contextual return type: a type parameter of the result gives none, and an overload is not retried for a nested call.
  - The further arguments are a tuple of the parameters of the callback, as of `defineHelper`, so a parameter without a type is `unknown`, and using it fails in the callback.
  - An expression defined with a relation query requires compatible references for all columns exposed by its `$through`, even when the expression uses none of them.
  - An expression defined with a query of a schema or a `Db` requires the relations of its schema context, so a query without them, such as of `from(table)`, calls only one defined with a table.
- A helper checks the query it is applied to by the constraint of its state rather than by a conditional type: TypeScript defers a conditional type of a generic state and accepts a query for it only when the query fits both branches, one of which is the error.
  A state constrained to `value: false` accepts helpers that select fields or values, map records, or end with `nullable`.
  A helper that reads relations requires a schema context with those relations.
  The constraint of `value` is `false` or the error that names what the helper cannot do, so that the error of a query of values names it; for a missing relation, TypeScript names the relation itself.
