import type { ComparisonNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import { getType, toBooleanExpression, toComparedNode, toNode } from "../expression"

import type { BetweenSignature, ComparisonSignature } from "./comparison"
import { compare } from "./comparison"
import type { EqualityOperators } from "./equality"
import { equalityOperators } from "./equality"
import type { GenericOperator } from "./generic"
import { defineGenericOperator } from "./generic"

/** Operators of `orderingOperators`. */
export type OrderingOperators = {
  eq: EqualityOperators["eq"]
  ne: EqualityOperators["ne"]
  in: EqualityOperators["in"]
  lt: GenericOperator<ComparisonSignature>
  lte: GenericOperator<ComparisonSignature>
  gt: GenericOperator<ComparisonSignature>
  gte: GenericOperator<ComparisonSignature>
  between: GenericOperator<BetweenSignature>
}

/** Operators of ordered types: those of `equalityOperators`, and `lt`, `lte`, `gt`, `gte`, and `between`, which includes both bounds, comparing with operands of the expression type. */
export const orderingOperators: OrderingOperators = {
  ...equalityOperators,
  lt: createComparison("<"),
  lte: createComparison("<="),
  gt: createComparison(">"),
  gte: createComparison(">="),
  between: defineGenericOperator<BetweenSignature>((self, low, high) => {
    const type = getType(self)
    return toBooleanExpression(
      createNode({
        kind: "between",
        operand: toNode(self),
        low: toComparedNode(low, type),
        high: toComparedNode(high, type),
      }),
    )
  }),
}

function createComparison(operator: ComparisonNode["operator"]) {
  return defineGenericOperator<ComparisonSignature>((self, value) => compare(self, operator, value))
}
