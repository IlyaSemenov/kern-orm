// Lowering of the sources that a query joins.

import type { JoinNode } from "../ast/nodes"
import type { QueryJoinNode } from "../query/node"

import type { LoweringContext } from "./context"
import { checkDb } from "./context"
import { lowerEach, lowerExpression } from "./expression"
import { lowerSource } from "./source"

/** Lowers the joins of a query, replacing the queries that they read and those in their conditions, and checking the `Db` of each source; without such queries, it returns `joins` itself. */
export function lowerJoins(
  joins: readonly QueryJoinNode[],
  context: LoweringContext,
): readonly JoinNode[] {
  return lowerEach(joins, context, lowerJoin)
}

function lowerJoin(join: QueryJoinNode, context: LoweringContext): QueryJoinNode {
  const { type, db, lateral } = join
  checkDb(db, context, "A joined source")
  const on = lowerExpression(join.on, context)
  const source = lowerSource(join.source, context, lateral)
  return on === join.on && source === join.source
    ? join
    : Object.freeze({ type, source, on, db, lateral })
}
