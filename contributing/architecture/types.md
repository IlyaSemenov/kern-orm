# Types and expressions

A type of the database layer converts the values of a PostgreSQL type between JavaScript values and their PostgreSQL text representation, by which `kern-db` encodes parameters and decodes results.
A type of the ORM is a type of the database layer with the operators of its expressions and the factories of columns, so the database layer takes it wherever it takes its own.
An expression of the ORM wraps an expression node and, unless it is raw, a type of the ORM, which decodes its value and gives it its operators; parameters and SQL fragments of the ORM are expressions too.
The database layer has SQL fragments of its own, which have no type of their value and no operators, and which the templates of the ORM interpolate.
A type of either package may convert its values with `transformWithNull`, such as `NULL` to another value of the application, by rules that every part follows ([values of `NULL`](#values-of-null)).

## Types of the ORM

- **Type of the ORM** (`type/` of `kern-orm`): a PostgreSQL type, the conversion between JavaScript values and their PostgreSQL text representation, and the operators of its expressions, shared by columns, parameters, and SQL expressions.
  `defineType` of the ORM creates a type from the options of `defineType` of `kern-db`, from a derivable type of `kern-db`, such as one defined without the ORM, or from another type of the ORM; it keeps the values and the type parameters of the type it takes, without the operators of a type of the ORM.
  PostgreSQL type parameters, such as `varchar.with(255)`, change only the SQL type name and not the cast type of parameters, so they apply at any point of a chain of type changes.
  `nullable` adds `null` to the values that a type returns and accepts, where it stands for `NULL`, as `coalesce`, object conditions, and the results of operators read it, so the decoder of `transform` cannot return `null` in types; it can return `undefined`, which stays a value and reaches the decoder of a type derived from it.
  A type is nullable when it accepts `null`, which a query always passes as `NULL`: `primaryKey`, the keys of a table, `of`, and `transform` read nullability from the values that a type accepts rather than from those that it returns ([decision](../decisions/types/nullability-of-accepted-values.md)).
  Only `nullable` makes a type nullable, and sets `isNullable`, which `declareTable` and `$relations` check at runtime: a type of `transform` accepts the values that its `encode` takes without `null` and `undefined`, such as `{}` of an `encode` of `unknown`, since a query passes `null` as `NULL` without calling it.
  A type of [`transformWithNull`](#values-of-null) reads its nullability from the values that it stores instead.
  - The values of `json` and `jsonb` are `unknown`, which includes a JSON `null` value: it decodes to `null`, which kern-orm does not tell from `NULL` unless the type [decodes `NULL` to a value](#values-of-null).
    They accept `{}`, the values other than `null` and `undefined`, so that only `nullable` makes them nullable.
  - For such values, `coalesce` keeps `unknown`, and the result of an operator includes `null`, such as of `eq` of a `jsonb` column that is not nullable, until `of` declares a shape, which has no `null`.
    Consumers require `strictNullChecks`, without which `null` belongs to every type; `primaryKey` then rejects every type and column with an error that names the option.
    `of<T>()` of a type narrows the values that it returns and accepts to `T` only in types, and returns the type itself at runtime, since values are not validated ([decision](../decisions/types/narrowed-values.md)); it rejects a type of [`transformWithNull`](#values-of-null).
  - `T` must be among the values that the type both returns and accepts, since a narrowed value reaches its encoder; a type that accepts none of the values it returns, such as one whose `transform` decodes text into numbers without `encode`, rejects every `T` with an error that names the reason.
  - `nullable` adds `null` before or after `of`, which keeps it beside `T`.
  - Generic operators, such as `eq`, `in`, and `lt`, read `T` from the expression, while an operator defined as a function keeps the values of the type it was added to, and a pattern of `like` stays a string.
  - `enum` narrows its values with `of` rather than with an identity `transform`, which would call a decoder for each value.
  - `jsonWithJsonNull` and `jsonbWithJsonNull` tell a JSON `null` value from `NULL` by a marker instead, so their values have no `null` apart from `NULL`, also without a shape, and the rules of the `unknown` values of `json` and `jsonb` do not apply to them.
    Their expressions are typed as those of any type whose values have no `null`: `eq` of a `jsonbWithJsonNull` column that is not nullable with `jsonNull` is `boolean`, and includes `null` only when its operand can be `NULL`; `jsonWithJsonNull` has no `eq`, as `json` has none.
    `transformWithNull` of them can give the marker and `NULL` other values of the application, such as `null` and a symbol, which conditions, parameters, and results then tell apart both ways.
  - A type copies the members of its type of the database layer with the brand, so the database layer takes a type of the ORM wherever it takes its own, and `encode` and `decode` of a type are the functions of its type of the layer, without a call of the type for each value.
  - `nullable`, `transform`, `transformWithNull`, `withParameters`, and `with` of a type derive its type of the database layer and give the result the operators of the type as they are, so an operator defined as a function is wrapped once, by the `withOperators` that added it.
  - `Type` of the ORM declares the members of `Type` of `kern-db` and these methods itself rather than inheriting them, which would cost instantiations for each type derived in user code ([decision](../decisions/types/db-type-members-of-a-type.md)); type tests check that a type of the ORM is assignable to `Type` of `kern-db`.
  - A type of the database layer is not a type of the ORM, which `isType` of the ORM tells by a brand of its own: `sql`, `param`, `caseWhen`, and `declareTable` reject it in types and at runtime, with an error that names `kern-orm/types` and `defineType` of `kern-orm`.

## Values of `NULL`

`transformWithNull` of a type of either package converts its values where the application has another value than the database for a missing one, such as an empty string for `NULL`, or `null` for an empty string of a column that is not nullable ([decision](../decisions/types/conversions-of-null.md)).

- It takes four optional functions, and at least one: `decode` of a value other than `NULL`, after the decoder of the type, which may return `null`; `decodeNull` of each `NULL`; `encode` of a value other than `null` and `undefined`, whose `null` passes `NULL`; and `encodeNull` of `null`, which must give a value other than `null` and `undefined`.
  A case without its function is converted as the type converts it.
  The functions must return synchronously: a thenable fails decoding or the parameter, as of the callbacks of `map` ([queries](queries/results.md#converting-results)).
  - `decode` and `decodeNull` become the members `decode` and `decodeNull` of the contract of a type, so that every place that decodes a value converts it, such as nested rows, `columnsOf`, a query of SQL text, `decodeNull` of `kern-db/builder`, and the elements of an array.
  - `encode` and `encodeNull` are the member `parameterMapping` of the contract, since the database layer applies them itself: `toStoredValue` converts a value before `encode` of the type, for `param`, `encodeParameter`, and the elements of an array.
    A value calls one function: `null` calls only `encodeNull`, so that a value that `encode` passes as `NULL` stays apart from `null` that `encodeNull` writes, such as `NULL` and a JSON `null` value of one column.
  - `null` without `encodeNull` passes `NULL` whatever `isNullable` tells, as for every type; types reject `null` of a type that is not nullable.
    `undefined` is converted by none: an insert omits it, an update keeps its column, and a parameter rejects it.
- The conversions are the last change of the values of a type: `transform`, `of`, `nullable`, and `transformWithNull` reject after them, in types and at runtime, since a later conversion would need a contract of each order of two; `with`, `withParameters`, `withOperators`, and the methods of columns keep them.
  The result of `transformWithNull` of the database layer, `MappedType`, has only `with` and `withParameters`, and the methods of a type of the ORM take `this` of a type without conversions.
  `defineType` of the ORM rejects a type of the database layer with conversions, whose expressions would be typed without them.
- A query converts a value once, when it is built: `toValueNode` keeps the result of `prepareParameter` of `kern-db/builder` in the node of a parameter, which the compiler encodes with `encodePreparedParameter`, so that an error of a function is thrown where the query is built and a statement compiled again does not call them again.
  The type of an array of an element type with conversions encodes its text when the parameter is built, by a mark of the type that its derivations and copies keep, so that the conversions of its elements also run once.
- An object condition and `matches` convert the value of a column of `transformWithNull` whose `eq` is that of `equalityOperators`: a value converted to `NULL` gives a test for `NULL`, and another value `=` with the converted parameter.
  A replaced `eq` receives the value as it is, also `null`, since its operand may be of another type, such as a number of a text column; types accept `null` only when the operator takes it.
  A column without conversions keeps the test for `NULL` of `null` whatever its `eq`.
  - `find` and `findBy` convert a key the same way and reject one converted to `NULL`; with a replaced `eq`, they reject `null` and `undefined`.
  - A plain fallback of `coalesce`, `greatest`, `least`, and `setval` converted to `NULL` is rejected when a query is built.
- A result has what `decodeNull` gives wherever the type decodes `NULL`: a field of a column or of an expression of the type, in the row of a statement and in a packed row, the value of `get` and `pluck`, and `NULL` of an expression that has the type, such as an aggregate without values, `caseWhen` without a branch that holds, or a query of one value without its row.
  The type of a sum of `smallint` and `integer` values keeps the conversions of its argument, so that a sum converts its values as the other aggregates of its values do.
  - A missing row is told apart from the type: nested rows of rows `nullable` are `null` and of rows `optional` `undefined` without their row, whatever their value decodes `NULL` to.
    A query of `get` of rows `optional` of a type that decodes `NULL` to `undefined` resolves to `undefined` for both, which a record of the row tells apart.
- In types, a type of the ORM of `transformWithNull` keeps its nullability apart from its values, as the last parameter of `Type` and `Expression`, `ValueMapping`, which is `undefined` for another type ([decision](../decisions/types/nullability-of-accepted-values.md)).
  It holds the values that the type stores, whose `null` tells that a value can be `NULL`, the values decoded from a value other than `NULL`, the value of `NULL`, and the values whose write can pass `NULL`: those of an `encode` whose result includes `null`, and `null` without `encodeNull`.
  - The type returns the values of `decode` and, when it stores `null`, those of `decodeNull`; it accepts the values of the parameter of `encode`, or those of the type without it, and `null` when it has `encodeNull` or stores `null`.
  - An expression keeps the result type it had before `transformWithNull` under `sqlValue`, with the SQL nullability of the expression.
    A Boolean expression therefore remains a valid predicate when its base encoder accepts strings.
    `BooleanResult` of `SqlValueOf` includes `null` when the expression or one of its operands can be `NULL`, including a plain value that its encoder can pass as `NULL`.
    When an operand is widened to `AnyExpression<T>` or `ScalarQuery<T>`, comparisons allow a `NULL` result even if `T` excludes `null`, because its decoder may return another value for `NULL`.
    A custom signature that reads `this["T"]` instead types the expressions of such a type by their values.
  - A function that makes `NULL` of a value that is not, or a value of `NULL`, such as `coalesce`, `caseWhen`, an aggregate, `in` of a query, and a query of one value, gives its result the stored values of its own nullability and decodes it with the value of `NULL`.
  - `primaryKey`, the keys of a table, and the columns that an insert may omit read nullability from the stored values.
  - `BaseType` keeps the inferred types of a column, its operands and its aggregates under the type-only symbol `columnTypes`, so that a query need not instantiate them from the values and the conversions on every use.
    Read them through `ColumnTypesOf<T>` so that consumers can emit declarations of generic selections ([internal types](compatibility.md#public-and-internal-types)).
  - The signature of `encode` tells only that some of its values pass `NULL`, not which, so a key or a plain fallback that `encode` converts to `NULL` passes types and is rejected when the query is built.

## Values for a table, a column, or an expression chosen by a condition

- A plain value for a column, a field, or an expression that code chooses by a condition, such as `flag ? form.name : form.published`, must fit the type of every branch: the type of the chosen one encodes the value, and `t.boolean` would encode the text `"false"` as true.
- The accepted values of a union of types are the union of those of its members, so `ArgumentOfEach` of `utils/type-helpers.ts` intersects them.
  - `ExpressionInput` and `TypedOperandInput` give the values that every expression of a union encodes, so operands, functions, aggregates, and queries of `get` and `pluck` take only such values.
  - `WhereValues`, `SortKeyValues`, and `ColumnValue` intersect the values of a column over the tables of a union.
- A value of a branch that another branch accepts too, such as a number of `integer` and `bigint`, stays accepted.
- `matches` and the functions of expressions take an expression or a query of the values of any branch, since PostgreSQL rejects one of an incompatible SQL type.
- Types do not check a value of only one branch in these places:
  - `find` and `findBy` of a union of tables, and the method `coalesce` of a query of a column key chosen by a condition or of such a union, such as `from(form).get(flag ? "name" : "published")`;
  - a column that a table declares by a condition, in `where`, `find`, and `findBy`;
  - `param` with an expression chosen by a condition, since the check would cost each type with an operator half as many instantiations again;
  - a branch that TypeScript drops from the union, as for [the columns of a query](queries/sources.md#columns).

## Database types, expressions, and SQL fragments

- [Types of the database layer](types/database-layer.md): the contract of a type of `kern-db`, its read expression and `castToText`, and the built-in types of both packages with their decoders; open it to define or change a type or a built-in type.
- [Expressions](types/expressions.md): expression objects, Boolean logic, the functions and aggregate functions of expressions, and the operators of text, arithmetic, and vectors; open it to change an operator, a function, or how an expression is typed.
- [Parameters and SQL fragments](types/sql-fragments.md): `param`, the templates of `sql`, `aliasOf`, `rowsOf`, `columnNameOf`, `identifier`, `unsafeSql`, `joinSql`, and the fragments of the database layer with their rendering; open it to change how SQL text takes values, names, and queries.
