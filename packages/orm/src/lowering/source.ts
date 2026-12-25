// Lowering of the sources of queries, which `from(query)` and `unionAll` make, to derived sources.

import type {
  DerivedSourceNode,
  OrderNode,
  ScalarProjection,
  SelectNode,
  SourceNode,
  TableSourceNode,
} from "../ast/nodes"
import { createNode, noFilters, noJoins, noOrder } from "../ast/nodes"
import { visitNodes } from "../ast/references"
import type { QueryNode } from "../query/node"
import { isQueryRows } from "../query/query-source"

import type { LoweringContext } from "./context"
import { deriveOrderedSource, sortByPositions } from "./order"
import type { UnionClauses } from "./union"

/**
 * Lowers `source` of `FROM` or of a join: queries become a derived source, which replaces the occurrence for the references to its columns, and a table stays as it is.
 *
 * With `lateral`, for a source of a join, it sees the sources before it.
 * The queries of a union apply `clauses`, those that `moveClauses` gives, to their rows.
 * It needs no check of the `Db` of the queries, which is that of the query or the join that reads them.
 */
export function lowerSource(
  source: SourceNode,
  context: LoweringContext,
  lateral = false,
  clauses?: UnionClauses,
): SourceNode {
  if (source.kind !== "table" || !isQueryRows(source.table)) {
    return source
  }
  const { queries, columns } = source.table
  if (queries.length === 1) {
    return deriveRows(queries[0]!, source, context, lateral)
  }
  const projections: ScalarProjection[] = []
  for (const { key } of queries[0]!.projections) {
    projections.push(
      Object.freeze({
        key,
        expression: createNode({ kind: "column", source, key }),
        type: columns[key]!.type,
      }),
    )
  }
  const members: SelectNode[] = []
  for (const query of queries) {
    members.push(
      Object.freeze({
        kind: "select",
        // It replaces the occurrence of the union inside its member, so that the clauses refer to its columns without a change.
        from: deriveRows(query, source, context, false),
        joins: noJoins,
        projections,
        filters: clauses?.filters ?? noFilters,
        orderBy: clauses === undefined ? noOrder : sortByPositions(clauses.orderBy, projections),
        limit: clauses?.limit,
        offset: undefined,
        rows: "many",
        value: false,
        guaranteedBy: undefined,
      }),
    )
  }
  return Object.freeze({
    kind: "derived",
    query: Object.freeze({ kind: "union", queries: members }),
    lateral,
    replaces: source,
  })
}

/**
 * Creates the derived source of the rows of `query` that replaces `source`.
 *
 * It is sorted only when the order chooses its rows, such as with a limit, or may change them, as `mayChangeRows` tells.
 */
function deriveRows(
  query: QueryNode,
  source: TableSourceNode,
  context: LoweringContext,
  lateral: boolean,
): DerivedSourceNode {
  const lowered = context.lowerSelect(query, false)
  return deriveOrderedSource(
    lowered,
    false,
    lowered.offset,
    source,
    lowered.orderBy.some(mayChangeRows),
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
