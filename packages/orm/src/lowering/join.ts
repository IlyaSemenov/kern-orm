// Lowering of the sources that a query joins.

import type { JoinNode } from "../ast/nodes"
import type { QueryJoinNode } from "../query/node"

import type { LoweringContext } from "./context"
import { checkDb } from "./context"
import { lowerEach, lowerExpression } from "./expression"

/** Lowers the joins of a query, replacing the queries in their conditions and checking the `Db` of each source; without such queries, it returns `joins` itself. */
export function lowerJoins(
  joins: readonly QueryJoinNode[],
  context: LoweringContext,
): readonly JoinNode[] {
  return lowerEach(joins, context, lowerJoin)
}

function lowerJoin(join: QueryJoinNode, context: LoweringContext): QueryJoinNode {
  const { type, source, db } = join
  checkDb(db, context, "A joined source")
  const on = lowerExpression(join.on, context)
  return on === join.on ? join : Object.freeze({ type, source, on, db })
}
