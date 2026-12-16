# Typed implementations of generic operators

Some implementations of generic operators that build an expression, such as `lower` of `textOperators`, `add` of `arithmeticOperators`, and the distances of `vectorOperators`, return it `as never`, so types do not check what they return.

- The return type of an implementation is that of the signature applied to `unknown`, such as `Expression<string | null, TextTypeOperators>` for `lower`, while `toExpression` and `applyBinaryOperator` return an expression without the values and the operators of the type they take, such as `Expression<unknown>` from `callTextFunction`.
- `toExpression<T>` does not relate `T` to its argument `type`, so `const text: Expression<string> = toExpression(node, getIntegerType())` compiles too.
- `as never` hides a wrong result, such as an expression of `integer` where the signature gives `text`, which only runtime tests of `getType` and tests in PostgreSQL catch.
- Decide between:
  - a helper that asserts the return type of an implementation, so that the cast and its reason are in one place;
  - relating the result of `toExpression` to the values and the operators of its argument `type`, so that types check the type that an implementation passes against its signature;
  - keeping the casts and documenting them at `defineGenericOperator`.
