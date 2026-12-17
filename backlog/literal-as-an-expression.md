# `literal` as an expression of `kern-orm`

`literal` at the root of `kern-orm`, an expression of the SQL literal of a value, as `sql`, `joinSql`, `identifier`, `unsafeSql`, and `param` each have an expression at the root beside their fragment of `kern-db`.
A statement of the ORM imports `literal` from `kern-orm/db`, the only function of fragments that it takes from there, and a function of hand-written SQL that returns it returns a `SqlFragment` rather than an expression.

- Decide whether the root exports it: an application would then build its SQL with the functions of the root alone, at the cost of one more function of the name of both packages that an editor offers to import.
- It would return an `UntypedExpression`, as `identifier` and `unsafeSql` do, of a `fragment` node of `literal` of `kern-db`.
- Record what is chosen in the [decision](../contributing/decisions/expressions/fragments-of-both-packages.md) of the fragments of both packages.
