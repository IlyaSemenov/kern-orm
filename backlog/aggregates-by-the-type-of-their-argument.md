# Aggregates by the type of their argument

Research: types reject an aggregate whose argument PostgreSQL cannot aggregate, such as `sum` of `text`, so that completions of the argument offer only the columns it can.

An application can create an aggregate for any type, such as `CREATE AGGREGATE sum(text)`, with which `db.event.sum("payload")` works.
So neither the operators of a type nor the aggregates that PostgreSQL has tell that a call always fails, and rejecting such a call by default is a breaking change: a stricter check must be a choice of the application.

- `min` and `max` of ordered types, as `orderingOperators` give them, except `uuid`, which has no `min` and `max` in PostgreSQL; `sum` and `avg` of numbers, such as of the types that have `arithmeticOperators`, and of `interval`; `every` and `some` of `boolean`; `stringAgg` of text.
- Types could also tell the type of the value of an aggregate by the type of its argument, such as a number for the average of `bigint` values, which `avg` rejects: a property of a type that `transform` drops, carried by column references and expressions.
- The [aggregate functions](../contributing/architecture/types/expressions.md#aggregate-functions) take the same argument, so the design applies to both.
- Profile the cost of each aggregate call with `bench:types` before choosing a design.
