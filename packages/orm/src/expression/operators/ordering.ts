import type { ComparisonNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import { getType, toBooleanExpression, toNode, toValueNode } from "../expression"

import type { BetweenSignature, ComparisonSignature } from "./comparison"
import { compare } from "./comparison"
import { equalityOperators } from "./equality"
import { defineGenericOperator } from "./generic"

/** Operators of ordered types: those of `equalityOperators`, and `lt`, `lte`, `gt`, `gte`, and `between`, which includes both bounds, comparing with operands of the expression type. */
export const orderingOperators = {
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
        low: toValueNode(low, type),
        high: toValueNode(high, type),
      }),
    )
  }),
}

function createComparison(operator: ComparisonNode["operator"]) {
  return defineGenericOperator<ComparisonSignature>((self, value) => compare(self, operator, value))
}
