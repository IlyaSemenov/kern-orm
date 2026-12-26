// Lowering of a query of exists to EXISTS of the rows that the query chooses.

import type { ExistsNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { QueryNode } from "../query/node"

import type { LoweringContext } from "./context"
import { checkRelation } from "./context"
import { lowerRows } from "./rows"

// Whether a row exists depends on neither the selected fields, including nested queries, nor the order, even of the rows of a page, so the query of `EXISTS` has neither, apart from the fields that `distinct` compares, the keys of `distinctOn`, and the selected keys of groups.
/** Lowers a query of `exists` to `EXISTS` of the rows that its filters, limit, and offset choose, also the distinct rows of `distinct` and the first rows of `distinctOn`. */
export function lowerExists(node: QueryNode, context: LoweringContext): ExistsNode {
  checkRelation(node, context)
  return createNode({ kind: "exists", query: lowerRows(node, context, undefined).query })
}
