# `insertMany` without records

`insertMany` of an empty array rejects, as [values](../contributing/architecture/mutations.md#values) state.

Take it, so that code that passes the records of a request needs no check such as `if (records.length > 0)`.
It changes no row: the number `0`, or an empty array of the selected fields.
Decide whether it runs a statement, and what `toSQL` and `$compile` give for it, since it has none.
