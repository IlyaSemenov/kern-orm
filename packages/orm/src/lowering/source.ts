// Lowering of the sources of queries, which `from(query)` makes, to derived sources.

import type { OrderNode, SourceNode } from "../ast/nodes"
import { visitNodes } from "../ast/references"
import { isQueryRows } from "../query/query-source"

import type { LoweringContext } from "./context"
import { deriveOrderedSource } from "./order"

/**
 * Lowers `source` of `FROM` or of a join: a query becomes a derived source, which replaces the occurrence for the references to its columns, and a table stays as it is.
 *
 * The derived source is sorted only when the order chooses its rows, such as with a limit, or may change them, as `mayChangeRows` tells.
 * With `lateral`, for a source of a join, it sees the sources before it.
 * It needs no check of the `Db` of the query, which is that of the query or the join that reads it.
 */
export function lowerSource(
  source: SourceNode,
  context: LoweringContext,
  lateral = false,
): SourceNode {
  if (source.kind !== "table" || !isQueryRows(source.table)) {
    return source
  }
  const query = context.lowerSelect(source.table.query, false)
  return deriveOrderedSource(
    query,
    false,
    query.offset,
    source,
    query.orderBy.some(mayChangeRows),
    lateral,
  ).source
}

// An aggregate in `ORDER BY` makes one row of a query without groups, or of such an enclosing query whose columns it reads.
/** Tells whether a sort key may change the rows rather than only sort them: it holds an aggregate, a query, or SQL text that is not known to be scalar. */
function mayChangeRows({ expression }: OrderNode): boolean {
  let found = false
  visitNodes(expression, node => {
    switch (node.kind) {
      case "aggregate":
      case "subquery":
      case "exists":
      case "textSubquery":
      case "inQuery":
      case "fragment":
        found = true
        break
      case "raw":
        found ||= node.scalar !== true
        break
      default:
    }
    return found
  })
  return found
}
