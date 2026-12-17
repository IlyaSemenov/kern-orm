# Values of a helper

A helper that returns a query of `pluck` or `get` takes a query of records, including one with selected fields.
It replaces the whole selection, as a direct call does.

- Requiring an empty selection would catch an accidental loss of fields, but a helper could then accept fewer queries than its clauses do, such as a query of related records that already selects their keys.
  The helper must give the same result as its clauses on those records.
- Allowing a helper to replace a selected value would match a direct `pluck` or `get`.
  The callbacks `query => query.pluck("name")` and `query => query.select("id").pluck("name")` have the same effect, but the second fails at `select` on a query of values.
  Distinguishing them would require tracking earlier calls such as `select` and `nullable`, including through other helpers.
- Leaving `pluck` at each call site keeps the choice of column visible there, but repeats it even when the column is part of the task, such as listing the labels of a form in order.
  A helper of `select("label").map(row => row.label)` keeps that choice in one place.
  The nested SQL packs each label in a one-element array for both forms, but `map` also builds a record and runs a callback in JavaScript for each row.
  The mapped query also lacks the SQL operators of the selected value.

## Type-check cost

`ApplySelectionEffect` chooses the result, value type and rows inside one `ChangeState`.
Choosing between two `ChangeState` types would keep all the changes for a value together.
In the [query benchmarks](../../../benchmarks/types/queries.bench.ts) on TypeScript 7 that costs 1763 instantiations for a helper that selects a column against 1211 with one state (+46%), and 1923 against 1347 for a helper that selects a relation (+43%).
