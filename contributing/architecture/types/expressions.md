# Expressions

- **Expression** (`expression/`): public wrapper over an expression node and its type, with operators, `and`/`or`/`not`, [`sql`/`param` fragments](sql-fragments.md), and functions such as `coalesce` and `caseWhen`.
  Every expression has `isNull` and `isNotNull`.
  The operators of its type replace either method of the same name in types and at runtime alike.
  SQL `=` is a capability of a type given only by the operators of `equalityOperators`, which `orderingOperators` include; these operators are marked, so that another operator named `eq` does not give it, and an array type has them only when its element type has the capability.
  Two types are compared with `=` as they are, as the keys of a relation, when both have the capability and they are one SQL type by `haveOneSqlType` of `type/type-name.ts`, whatever their type parameters and the representation of their values, or both belong to an explicit family of one B-tree operator family: `smallint`, `integer`, and `bigint`, or `text` and `varchar`.
  Equal TypeScript types are not enough, such as of `uuid` and `text`, which PostgreSQL does not compare.
  An object condition matches a column by calling the `eq` operator of its type, whichever operator it is, and accepts the values of its single operand; it matches `null` with `IS NOT DISTINCT FROM NULL` without calling operators, except for a type of `transformWithNull` ([values of `NULL`](../types.md#values-of-null)).
  `IS NULL`, which `isNull()` writes, also holds for a composite value whose fields are all `NULL`, while PostgreSQL parses both into the same test for other values.
  A plain value compared with an expression takes no cast, since PostgreSQL types its parameter by the expression, except for a type defined with `composite: true` ([decision](../../decisions/types/composite-types.md)).
  The cast applies in the operators of `equalityOperators` and `orderingOperators`, object conditions, the constants of relations, `after` and `before`, and `param` with an expression of the type.
  `toComparedNode` and `castComparedNode` add it, while `in` checks the type once for its list and casts the values with `toCastValueNode`.
  A value written to a column takes none for any type.
  An expression is typed by the values it returns and the values it accepts in comparisons, which differ for types such as `timestamptz`, which also accepts a `Date`.
  An operator defined as a function receives expressions of the type that `withOperators` was called on, even on a type derived from it, so its arguments keep that encoding and its `self` has the operators its definition was typed with.
  A generic operator from `defineGenericOperator`, such as `lt` of `orderingOperators`, receives the expression with its own type; its method is typed by an `OperatorSignature` interface that reads the value types of the expression and the operators of its type from `this`, because TypeScript cannot instantiate a generic function type.
  `ApplySignature` names the method with the concrete types of the expression so a consumer can emit the declaration of a bound operator.
  Its `Self` constraint checks which types can receive it through `withOperators`, independently of its method signature on derived types; the implementation accepts any expression because `transform` can change the value representation.
  A SQL expression has no intrinsic JavaScript type.
  The type that decodes the SQL value determines its JavaScript representation.
  A raw expression, such as a fragment of `sql`, has `isNull`, `isNotNull`, and the operators of `equalityOperators`, and compares plain values that an untyped parameter can encode ([decision](../../decisions/expressions/raw-sql-operands.md)).
  Only a raw expression can bypass the JavaScript value check of a SQL operand.
  Operations that infer nullability treat a raw expression as possibly `NULL` by default.
  Calling its method `assumeNotNull()` returns the same expression and tells TypeScript to trust the caller's assertion that its SQL value is never `NULL`.
  `between` of `orderingOperators` is a node of its own rather than two comparisons, which would repeat the parameters of the expression it is called on.

## Expression objects

- Library code builds expressions from nodes and calls no expression method except `eq` for an object condition, so a custom operator changes only its own calls and the object conditions of its type.
- Types, columns, and expressions are told apart at runtime by a brand or a class, never by their shape or `typeof`, so `sql`, `param`, and `declareTable` reject a column where a type is expected.
- The internals of an expression live under symbol keys, so operators of any name cannot replace them; the operators of a type are methods of an expression prototype created once per type.
  `withOperators` rejects an operator named `then`, which would make expressions thenable.

## Boolean logic

- Boolean logic is an expression tree; the compiler parenthesizes by tree structure, not by call order.
- The AST preserves an explicit `not` around `isNull` or `isNotNull`, since both tests are false for a row value with a mix of `NULL` and non-null fields.
- `and`/`or`/`not` simplify constants only with identities valid in three-valued logic.
  An empty `IN` list is `FALSE`, an empty `and` is `TRUE`, and an empty `or` is `FALSE`.
- `TRUE` and `FALSE` (`expression/constants.ts`) are Boolean expressions of the constant nodes, so every position of a condition or an expression takes them, and `or` drops `FALSE` and `and` drops `TRUE`, as the neutral branch of a condition built in code.
  - A condition takes no plain Boolean value, since TypeScript types the negation of an expression, such as `!form.published`, as `false`, so that types would accept it and the condition would silently lose its branch.
  - Creating them reads the Boolean type, so they have a module of their own, which no module of the import cycle of expressions imports.
- A condition of a type of `transformWithNull` must store Boolean values, whatever its `decode` returns, also in a query of one value.
- Built-in Boolean expressions carry the Boolean runtime type for encoding and decoding.
  Their nullability is tracked only in TypeScript: results include `null` when the value of the expression an operator is called on or of an operand can be `NULL`, such as of a nullable column, of a query of `get` without its row, or among the values of a query of `in`.
  `isNull`, `isNotNull`, and `in` with an empty list never include it, and `and`/`or` include it when any operand does, such as a query of a condition whose value can be `NULL` ([queries](../queries/filters.md#queries-in-expressions)).
  Comparison methods assume that non-null operands give a non-null result, which row constructor comparisons and user-defined PostgreSQL operators can violate.
  The shared runtime type does not describe whether an expression can evaluate to `NULL`; result decoding reads `NULL` independently of it.

## Functions of expressions

- `coalesce`, `greatest`, and `least` (`expression/functions.ts`) are functions of their operands rather than operators of a type, since each type has them and their first operand may be a query, which has no operators.
- The first operand gives the result its type, which decodes its values and gives it its operators; it requires an expression with a type or a query of one value, whose projection has the type, in types and at runtime.
  The type encodes the plain values among the following operands.
  They take no cast, since PostgreSQL types a parameter by the other operands, and a first operand always types them.
- A following operand is what an operand of an operator is ([queries](../queries/filters.md#queries-in-expressions)): a value that the type encodes, or an expression or a query of one value of the values of the first operand.
  - It rejects `undefined` and a plain value that its type passes as `NULL`, as the method `coalesce` of a query does, since a function skips `NULL` and a parameter has no `undefined`.
    A query rejects them when it is built; types reject `undefined`, and `null` when the type has no `encodeNull` of its [conversions](../types.md#values-of-null).
- For typed operands, TypeScript checks their JavaScript values, as for the operands of operators.
  PostgreSQL resolves the common type of the operands ([PostgreSQL](https://www.postgresql.org/docs/current/typeconv-union-case.html)) and rejects operands without one, such as `text` and `uuid`.
  - No runtime check compares the cast types of the operands, as it would reject operands whose common type the first operand reads, such as a count, a `bigint` decoded as a number, beside an `integer`, which is the common case of aggregates beside columns.
  - The type of the first operand reads the value in the common type, so it fails to decode with `ResultDecodeError` where the formats differ, such as a `timestamp` before a `timestamptz`, so the wider type must come first.
  - For the same reason, an `integer` before a count reads a value outside the safe integer range of numbers without the error of a count.
- The result is `NULL` only when every operand can be, as PostgreSQL gives for each of them, which types follow.
  An array of following operands may be empty, so it does not make a nullable first operand a value other than `NULL`.
  The following operands are `const`, since TypeScript otherwise widens a literal of a union of literals, such as of an enum, which fails the constraint and leaves the constraint itself, whose operands can be `NULL`; a plain array, which the mutable values of an array type do not take as `const`, keeps `null` in the same way, unlike the expression of `param`.
- Unlike the method `coalesce` of a query, which keeps a missing row missing, a query among the operands of `coalesce` is `NULL` without its row, as in any expression, so the function replaces a missing row too.
- `coalesce`, `greatest`, `least`, `positionIn` and `caseWhen` mark their raw nodes `scalar` so [list validation](../queries/sorting.md), `none` and [page lowering](../sql/nested-rows.md) check only their operands for possible aggregates.
- `positionIn` is `array_position` of a list of plain values and of its first operand, which gives the type of the values, as it does for the other functions ([decision](../../decisions/expressions/position-in-a-list.md)).
  - The list is one parameter, whatever its length, cast to an array of the cast type of the values.
    The array type only encodes it, so it also takes a type with a read expression, which the array types of users reject.
  - It takes `null` where the type of the values does, and a value passed as `NULL`, since `array_position` finds `NULL` in an array, unlike `=`.
  - The type of the values must have SQL `=`, in types and at runtime, and must not be an array, at runtime alone: PostgreSQL has no arrays of arrays, and types do not tell an array from JSON decoded to one.
  - The position is an `integer` that may be `NULL`, whatever the list and the nullability of the value.
- `assumeNotNull` returns its argument, an expression with a type, and tells TypeScript to trust the caller that its SQL value is never `NULL` ([decision](../../decisions/expressions/assumed-nullability.md)).
  - Its result keeps the operators of the type and the values that they take, and a value of [conversions](../types.md#values-of-null) keeps what they decode values other than `NULL` to.
  - It does not carry the group mark of an aggregate, as no other function of one does.
- `cast` is a `cast` node of an expression, also one without a type, or of a query of one value, to the cast type of its second argument, which decodes the result and gives it its operators ([decision](../../decisions/expressions/cast-function.md)).
  - PostgreSQL 18 and newer cast a JSON `null` value of `jsonb` to a number or a Boolean value as `NULL`, which PostgreSQL 17 rejects, and types cannot always tell that an operand is JSON, such as after `transform`, without JSON operators, or for a fragment.
    So the result follows the nullability of an operand of an ordered type, one with the operator `lt`, such as of numbers, text, or dates, and can be `NULL` for any other operand.
    It can also be `NULL` for an operand of an ordered type that has `isJsonNull` or values of `jsonNull`; one such operand of a union suffices.
    Types do not recognize a [JSON type that shows neither](../../../backlog/json-types-without-json-operators.md).
  - A parameter without a cast whose type is known, such as of `param` with an expression, is cast to that type first, such as `$1::numeric::integer`; PostgreSQL would otherwise read its text as the new type.
  - Types do not check that PostgreSQL has a cast between the two types.
- `caseWhen` is a searched SQL `CASE` expression of its branches in order, of a type given as its first argument rather than read from an operand, since its values are often plain values, which have no SQL type.
  - The type decodes the result and gives it its operators.
    It casts each plain value to the cast type, as `param` with a type does, since PostgreSQL resolves `CASE` of parameters alone as `text`, whose `max` compares strings, so that `50` is above `100`.
    An expression or a query keeps its SQL type, and types check its values, so the [common type](#functions-of-expressions) of the values applies as it does for the other functions.
  - The value of a branch and the fallback also take a plain value passed as `NULL`, such as `null`, which has an effect here, unlike among the operands of `coalesce`.
  - The result type includes the value of `NULL` of the type, `null` or what its `decodeNull` returns, without a fallback or when a branch value or the fallback can be `NULL`; a nullable type alone does not add it.
    The fallback is an overload of its own rather than an optional parameter, so that types reject a fallback that may be `undefined`, which would omit `ELSE`.
    Its values are `const`, as the following operands of the other functions are, for the same reason.
  - A condition is a predicate or a query of one Boolean value, at runtime too; an object of column values has no table here, and a plain Boolean value is a matter of the code that builds the branches.
  - Without branches, which PostgreSQL rejects in `CASE`, it is the fallback, or `NULL` of its type, so that a list built in code may be empty, as those of `and` and `or` may.
  - Simple `CASE x WHEN ...` is not offered: `x.eq(...)` in each condition writes it.
  - A call is a raw node, as `createList` makes those of the other functions.

## Aggregate functions

- `count`, `countDistinct`, `min`, `max`, `sum`, `avg`, `every`, `some`, and `stringAgg` (`expression/aggregates.ts`) are [functions of expressions](#functions-of-expressions) whose call is an `aggregate` node, of the definitions that the aggregate methods read from `query/aggregate.ts`; [queries](../queries/aggregates.md#aggregate-functions) tell what a query that holds one does.
- Counts accept any expression or a scalar query because they have their own result type.
  Other aggregates require an argument with a type that decodes the result.
  `count` takes a call without an argument as `count(*)` and rejects an argument of `undefined`, which would count the rows silently.
  `stringAgg` requires a delimiter after it, as the method does.
- Each takes options as its last argument: `filter`, and for `stringAgg` also `orderBy`.
  - `filter` is a Boolean expression or a query of one Boolean value, the condition of the rows that the function takes, compiled as `FILTER (WHERE ...)` after the call; an object of column values, which `where` resolves against its table, has no table there, so types and the runtime reject it.
  - `orderBy` takes `OrderTerms`, as the callback of `orderBy` of a query returns them, compiled as `ORDER BY` in the call; without it, `stringAgg` joins the values in an order that PostgreSQL chooses, and the other functions take no order, since their values do not depend on it.
  - At runtime, `count` takes a plain object as its options and any other value as its argument, and each function rejects options other than a plain object and a key other than its options, so that an object of column values passed instead of an argument, such as `count({ status: "approved" })`, rejects rather than counts every row.
  - The aggregate methods take no options: `where` chooses the rows of a method, and `stringAgg` of a query joins them in the order of the query.
- The values follow the aggregate methods: `count` and `countDistinct` give a number, and the others a value of the type of the argument, or what that type decodes `NULL` to, also without rows that `filter` takes.
  `sum`, `avg`, and `stringAgg` compute a value rather than return one of the input values, so their result types widen the input literals as [computed values](#computed-values).
  The type of the expression is the one of the method, so it decodes the value and gives it its operators; `sum` of `smallint` and `integer` values rejects a sum outside the safe integer range of numbers, and `avg` of a type of the cast type `bigint`, and `sum` of `smallint` and `integer` values of a type with a read expression, reject when they are called.
  Types do not check that PostgreSQL has the aggregate for the type of the argument, as for the methods.
- An overload without a filter marks an aggregate with its value in a group that has rows, which a [query of groups](../queries/aggregates.md#groups) reads to decide the nullability of the aggregate.

## Text functions

- `contains`, `startsWith`, and `endsWith` of `textOperators` are `LIKE`, and `icontains`, `istartsWith`, and `iendsWith` are `ILIKE`, of a pattern whose wildcards and backslashes in the searched text are escaped: in JavaScript for a string, whose pattern is one parameter, and by `replace` for an expression or a query.
  As for `like`, the trailing spaces of `char` count in the text that they search, so `endsWith` of a shorter value does not match, but not in a searched expression of `char`, since PostgreSQL drops them when it converts the value to `text`.
- `lower`, `upper`, `trim`, `left`, `right`, `substr`, and `length` of `textOperators` are operators rather than [functions](#functions-of-expressions), since their first operand is text and only text types have them.
- The result of `lower`, `upper`, `trim`, `left`, `right`, and `substr` is an expression of `text`, and of `length` of `integer`, whatever the type they are called on, since PostgreSQL returns these types for `varchar`, `char`, and `citext` too, and a decoder of `transform` expects values that it encoded rather than results of a function.
  It is `NULL` when the expression or another operand can be.
- A count or a position of `left`, `right`, and `substr` is a number or an expression or a query of one number.
  A plain number is encoded as `integer` without a cast, since the signature of the function types its parameter, and PostgreSQL rejects a fraction; an expression or a query keeps its SQL type.
  Types check its values rather than its SQL type, as for the operands of arithmetic, so PostgreSQL rejects an expression of `doublePrecision` or `bigint`, such as `count()`.
  Omitting the count of `substr`, or passing `undefined`, calls `substr` of two arguments, which takes the rest of the text.
- `trim` removes only spaces, as `btrim` of one argument does, rather than all whitespace.
- `length` counts what PostgreSQL stores: the characters of the text encoded by the type, without the trailing spaces of `char`.
- `type/text.ts` and `type/number.ts` create `text` and `integer` on first use, as `type/boolean.ts` creates `boolean`, since text operators and these types depend on each other.

## Arithmetic operators

- `add`, `sub`, `mul`, and `div` of `arithmeticOperators` (`expression/operators/arithmetic.ts`) are the SQL `+`, `-`, `*`, and `/` of an expression with an operand, and `exactArithmeticOperators` add `mod`, the SQL `%`.
  - The built-in integer types and `numeric` have `exactArithmeticOperators`, and `real` and `doublePrecision` `arithmeticOperators`, since PostgreSQL has no `%` of floating-point types.
  - They are generic operators of a binary node, of any SQL operator of a value, which the compiler parenthesizes by the precedence of its operator in PostgreSQL rather than as a raw node, which a page after an offset would take for a fragment of a user.
  - They can be added only to types of numbers, bigints, or strings, which types check without telling a string of a decimal number from text.
- The result has the type of the expression the operator is called on, as the first operand of a [function](#functions-of-expressions) gives it, so it decodes the result, gives it its operators, and encodes a plain operand, which takes no cast, as a compared value; it is not read from the types of both operands ([decision](../../decisions/expressions/arithmetic-result-type.md)).
  - An operand is what an operand of `lt` is: a value that the type accepts, or an expression or a query of one value of the values of the expression.
    Its literals widen, so that a column of `of<1 | 2>()` takes `add(3)`, although `lt(3)` rejects it.
    Types check the values of an operand rather than its SQL type, as for the operands of functions, so they take `doublePrecision` beside `integer`, whose values are both numbers, and reject `bigint` beside `integer`, which requires `cast`.
  - PostgreSQL computes the result in the common type of the operands, so dividing integers truncates the quotient, and the type of the expression reads the value in that type, as the first operand of a function does.
  - Its types widen the literals of the expression as [computed values](#computed-values).
  - It is `NULL` when the expression or the operand can be.
- An increment of a column is `add` in the callback of `update`, without a method of a mutation of its own ([decision](../../decisions/mutations/increment-as-an-operator.md)).

## Computed values

A value that PostgreSQL computes, such as the result of `add` or `sum`, can fall outside the literals that `of` narrowed the values to, so the types of `type/computed-value.ts` widen them:

- `ComputedValue` widens literals to `number`, `bigint`, or `string`; a value of `transform` of another kind stays as it is, and so does `undefined` that its decoder returns.
  Types do not tell literals of `of` from those that a decoder always returns, so they widen both.
- Operations on the result of `sum`, `avg`, and `stringAgg`, such as its comparisons and `coalesce`, take the values of `ComputedInput`, which widens the inputs of the type only when, apart from `null`, they are the values that it returns, or with `transformWithNull` both those that the converted type accepts and returns.
  Other inputs show a custom encoder, which may take no other values; types do not see one of `transform` that takes exactly what its decoder returns.
  Arithmetic operators widen the values of their operands and of operations on their results by `ComputedValue` for every type.
- The computed types of a column are in `ColumnTypesOf`, so that a query of a table of a type parameter resolves them from its constraint.

## JSON operators

- `get`, `getText`, and `isJsonNull` of `jsonOperators` and `jsonbOperators` (`expression/operators/json.ts`) are the SQL `->`, `->>`, and a test of `json_typeof` or `jsonb_typeof`, and `contains` and `containedIn` of `jsonbOperators` are `@>` and `<@`, as binary nodes, except the test, which is a comparison.
- `hasKey`, `hasAnyKey`, and `hasAllKeys` of `jsonbOperators` (`expression/operators/json-keys.ts`) are `?`, `?|`, and `?&`, as binary nodes, whose results are those of PostgreSQL for every kind of value.
  - The keys are parameters of `text` and `text[]`, with which PostgreSQL uses a GIN index in a generic plan too.
  - The types take only the keys of the objects of the shape (`JsonObjectKey`), although the operators find a string element of an array and a string too: `contains` finds an element by its type, also a number.
- `set` and `remove` of `jsonbOperators` (`expression/operators/json-change.ts`) are `jsonb_set` and `#-` ([decision](../../decisions/expressions/changes-of-json-properties.md)).
  - The result has the type of the expression, its decoder and operators too, and is `NULL` when the expression is.
  - The path is a parameter of `text[]`, since no index serves the result, so statements that differ only in the path share their text.
  - After `get`, they keep the `nullif`, unlike the operators that read a property: both fail in PostgreSQL for a whole value that is a scalar, also a JSON `null` value.
  - `set` writes a property of `undefined` inside the value as the column does, by leaving it out, and rejects the other values that `contains` rejects at any depth, also an element of `undefined`, which JSON would write as `null`.
    A SQL `NULL` would make the whole result `NULL`, so a plain `null` is a JSON `null` value.
  - The types follow each path of a union on its own, through every member of the shape that has each key (`JsonPlacesOf`), and `set` takes the intersection of the values at the ends (`JsonSetValue`).
    A member that certainly lacks a key is left out, since PostgreSQL changes nothing there, except for the last key of `set`.
    A key that may be another one at runtime makes the path invalid: a string for an array, whose digits PostgreSQL reads as an index, and a key of many values, such as a `string`, beside declared properties or a narrower index signature.
    A template such as `field_${key}` is rejected beside any declared property, since TypeScript finds a template of a branded string disjoint from a key that it can equal (`KeyConflict`).
    The checks `JsonSetPathCheck` and `JsonRemovePathCheck` name in the error the keys that the end of the path takes.
    `set` replaces an element of a tuple only by the literal index of a required one, since another index may add an element, and `remove` deletes none, while a path may lead through any element.
    A shape of both arrays and objects takes no key.
- `get` gives `NULL` for a JSON `null` value, by `nullif` around the property ([decision](../../decisions/expressions/json-null-of-a-property.md)), so its result is an ordinary nullable expression of `json` or `jsonb`, whatever takes it, such as `coalesce`, a column of a union, or a cursor.
  - `json` has no `=`, so its property is compared as text, which PostgreSQL gives without the spaces around the value.
  - A JSON operator called on the result of `get` reads the property without the `nullif`, which it recognizes by the identity of the fragments of the raw node: a JSON `null` value has no properties, and PostgreSQL uses an expression index only for the same expression.
    So `isJsonNull` tests the property itself, and `contains`, `containedIn`, and the tests of keys give for a JSON `null` value what PostgreSQL gives for it, such as `FALSE` of `contains` of an array, rather than `NULL`, unlike for a selected field and in a query that reads the property from a source.
    PostgreSQL gives a `jsonb` scalar itself for its first and last index, so for `get(0)` and `get(-1)` of a property that is a JSON `null` value instead of an array, `isJsonNull` is `TRUE` and `contains` `FALSE`, as for an array of a JSON `null` value.
  - `get`, `getText`, `contains`, `containedIn`, and the tests of keys of a selected field, or of the value that a query selects, keep the `nullif`, since it may be a key of groups, which PostgreSQL finds in `HAVING` only as the same expression.
    PostgreSQL rejects a query that repeats a key such as `details.get("status")` to read a property of it, rather than reads it from the selected field.
    `isJsonNull` drops it there too, so PostgreSQL rejects it for a key of groups, which puts both values into one group.
- A key of `get` and `getText` is a `literal` node, a constant of the statement text, rather than a parameter, with which a generic plan uses no expression index and PostgreSQL does not find the same expression among the keys of groups.
  An integer is an index of an array, and a string a key of an object, also when it has only digits.
- `isJsonNull` is never `NULL`, as `isNull`.
- `contains` and `containedIn` bind the JSON text of a plain value, and reject a value that JSON would leave out, write as an empty object, or write as `null` at any depth, such as `undefined`, an expression, a `Map`, or `NaN`, since the condition would match other rows.
  They check the values that `toJSON` returns, so an invalid `Date` inside a value is `null`, and reject a whole value that JSON writes as `null`.
  They do not check symbol keys, which JSON leaves out too.
  The types of `contains` take a part of the shape, and those of `containedIn` a whole value: one that lacks a required key would contain no value of the shape.
  They check an expression or a query as the operand by its decoded values, as other operators do, although PostgreSQL compares the JSON that a type of `transform` stores.
- The types read the shape of the value from its SQL value, so `nullable` and `transformWithNull` keep it.
  `transform` puts the values that its base type decodes into the signatures of the JSON operators (`TransformedOperators`), since its own values do not tell what the column stores.
  Adding `jsonbOperators` again to a type of `transform` replaces these signatures with those that read its own values.
  - `JsonKey` gives the keys of every member of a union, and `JsonProperty` the values of those that have the key, without `undefined` and `null`; the result adds `null` for every key, since the shape is not checked.
    For a shape without keys, such as a number, it gives `NoJsonKeys`, which rejects every key and names the reason, rather than `never`, with which the operators of a type of `transform` would not match `OperatorDefinitions`, so that `param`, `sql`, `caseWhen`, and `cast` would reject the type.
  - An index of a scalar gives the scalar itself, as PostgreSQL does for the first and the last index of a `jsonb` scalar.
  - `getText` keeps a union of strings, whose text is the string itself, and gives `string` for any other value.
  - A result of `get` of a Boolean property passes for a condition, as a column of `jsonb.of<boolean>()` does, and PostgreSQL rejects the statement.
- `type/json.ts` creates `json` and `jsonb` on first use, as `type/text.ts` creates `text`.

## Vector distances

- `vector` (`type/builtins/vector.ts` of both packages) is the type of pgvector, a built-in type although PostgreSQL has it only with the extension `vector`, whose values are arrays of numbers in the text representation `[1,2.5,1e-05]`, which is JSON.
  - It decodes with `JSON.parse`, which is faster than splitting the text, and rejects JSON other than an array, which would be another kind of value, without checking its elements, and encodes with `join`, so that PostgreSQL rejects a `NaN` or an infinite element with the error of pgvector rather than reads the `null` that JSON writes for it.
  - Its type of the ORM has `equalityOperators`, since pgvector has `=` for it, and `vectorOperators`, without `orderingOperators`, whose order of vectors has no use.
- `l2Distance`, `negativeInnerProduct`, `cosineDistance`, and `l1Distance` of `vectorOperators` (`expression/operators/vector.ts`) are the SQL `<->`, `<#>`, `<=>`, and `<+>` of pgvector of an expression with an operand, as a binary node, which the compiler parenthesizes as any operator other than arithmetic.
  - They compile to the operators rather than to the functions of pgvector, such as `l2_distance`, since only an operator in `ORDER BY` can use an index of pgvector.
  - `negativeInnerProduct` is the value of `<#>` as it is, the inner product with its sign changed, under a name that tells the sign ([decision](../../decisions/expressions/negative-inner-product.md)).
- An operand is what an operand of `lt` is, encoded by the type of the expression without a cast, which PostgreSQL resolves to the type of the expression, so that the operators apply to any vector type of pgvector, such as `halfvec` that users define.
  Types do not restrict the types that take them, since the type of the expression encodes the operand whatever its values.
- The result is an expression of `doublePrecision`, which pgvector returns for every distance, so it has the operators of numbers, such as `lt` of a distance within which a query keeps the rows.
  It is `NULL` when the expression or the operand can be.
