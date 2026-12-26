# Sorting by a relation through a join

Sorting by a field of a related record, such as fields by the name of their form, is a [scalar subquery](../contributing/architecture/queries/sorting.md) of the relation in `orderBy`, which PostgreSQL evaluates for every row that it sorts.
A [join](../contributing/architecture/queries/joins.md) lets the planner choose the order of the tables, such as an index of the name of the form.

Benchmark queries that give the same rows in the same order: `leftJoin` for a relation that is not required, and `join` only where every row has its record.
Run both with and without a limit and an index of the order, on tables of different sizes.
If the join is much faster, document it as the way to sort such lists, or decide whether lowering turns a sort key of a relation `one` into a left join.

A join is not the same query when the relation finds several records: the scalar subquery fails with `cardinality_violation`, while a join repeats the row.
So lowering may use a left join only where a declared key makes the record unique, also with deleted records included.
