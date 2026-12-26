# Common columns of types with different operators

`unionAll` takes a field as a [common column](../docs/orm/queries/unions.md#common-columns) only when its types have the same operators in all the queries, both in types (`HasOneOperatorSet`) and at runtime (`areCompatibleColumnTypes`).
So an operator added to a built-in type, such as `between`, would break correct code in a minor version:

- a custom type with the operators that the built-in type had is not of one type with it any more;
- the declaration that a package emitted for a table writes out the operators of some types, such as `t.date`, so types reject a column of that table beside one of the current `t.date`.

Do this before the first operator is added to a built-in type, such as of [JSON](json-operators.md), or in the same release.

## Preliminary decisions

- Take such a field as a common column that keeps the operators that all the queries share.
  This accepts more unions and changes none that works, so a minor version can make it.
- Keep rejecting types with other values, conversions, or PostgreSQL types.

## Open questions

- Whether operators of one name and different implementations or signatures leave only that operator out, or make the types incompatible, as they do today.
- The cost of the intersection of the operators in types: measure it with `bench:types`.
