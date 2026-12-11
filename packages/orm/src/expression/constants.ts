// Constant conditions. Creating them reads the Boolean type, which the modules of expressions create on first use inside their import cycle, so no module of that cycle may import this one.

import { falseNode, trueNode } from "../ast/nodes"
import { getBooleanType } from "../type/boolean"

import type { Expression } from "./expression"
import { toExpression } from "./expression"

/** Condition that always holds, such as to leave out a condition of `where` or `and` in some cases: `where(form => (search ? form.name.ilike(search) : TRUE))`. */
export const TRUE: Expression<boolean> = /* @__PURE__ */ toExpression<boolean>(
  trueNode,
  /* @__PURE__ */ getBooleanType(),
)

/** Condition that never holds, such as to leave out a condition of `or` in some cases: `or(check, isAdmin ? other : FALSE)`. */
export const FALSE: Expression<boolean> = /* @__PURE__ */ toExpression<boolean>(
  falseNode,
  /* @__PURE__ */ getBooleanType(),
)
