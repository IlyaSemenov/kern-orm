// Lowering of the sources of queries, which `from(query)`, `unionAll`, and `cte` make, to derived sources.

import type {
  CteNode,
  DerivedSourceNode,
  OrderNode,
  ScalarProjection,
  SelectNode,
  SourceNode,
  TableSourceNode,
  UnionNode,
} from "../ast/nodes"
import { createNode, noFilters, noJoins, noOrder } from "../ast/nodes"
import { visitNodes } from "../ast/references"
import type { VaryingSelectionNode } from "../query/node"
import type { CteRowsNode, QueryRowsNode } from "../query/query-source"
import { hasReadableColumn, isCteRows, isQueryRows } from "../query/query-source"

import type { LoweringContext } from "./context"
import { deriveOrderedSource, sortByPositions } from "./order"
import type { UnionClauses } from "./union"
import { addQueryFields } from "./varying"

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
  if (isCteRows(source.table)) {
    return Object.freeze({
      kind: "derived",
      query: lowerCte(source, source.table, context),
      lateral,
      replaces: source,
    })
  }
  const { queries } = source.table
  return queries.length === 1
    ? deriveRows(context.lowerSelect(queries[0]!, false), source, lateral)
    : lowerUnion(source, context, lateral, clauses, []).source
}

/** Lowers `table`, the rows of `cte` that `source` reads, to their definition, once for all the reads in the outermost query. */
function lowerCte(source: TableSourceNode, table: CteRowsNode, context: LoweringContext): CteNode {
  let cte = context.ctes?.get(table)
  if (cte === undefined) {
    const query = context.lowerSelect(table.queries[0]!, false)
    cte = Object.freeze({
      kind: "cte",
      name: table.name,
      // Without an order, there is nothing for `deriveRows` to change.
      query: query.orderBy.length === 0 ? query : deriveRows(query, source, false).query,
      materialized: table.materialized,
    })
    ;(context.ctes ??= new Map()).set(table, cte)
  }
  return cte
}

/** Lowered union: its derived source, and the statements of its queries by their positions. */
interface LoweredUnion {
  readonly source: DerivedSourceNode<UnionNode>
  readonly queries: readonly SelectNode[]
}

/**
 * Lowers `source`, the rows of a union, as `lowerSource` does, also of a single query.
 *
 * Its queries select every column, and, when there are `varying` fields that the statement over the union selects, those and the position of the query.
 */
export function lowerUnion(
  source: TableSourceNode,
  context: LoweringContext,
  lateral: boolean,
  clauses: UnionClauses | undefined,
  varying: readonly VaryingSelectionNode[],
): LoweredUnion {
  const table = source.table as QueryRowsNode
  const { queries, columns } = table
  const statements: SelectNode[] = []
  const shared: ScalarProjection[] = []
  for (const { key } of queries[0]!.projections) {
    if (!hasReadableColumn(table, key)) {
      continue
    }
    shared.push(
      Object.freeze({
        key,
        expression: createNode({ kind: "column", source, key }),
        type: columns[key]!.type,
      }),
    )
  }
  const members: SelectNode[] = []
  for (let position = 0; position < queries.length; position++) {
    const statement = context.lowerSelect(queries[position]!, false)
    statements.push(statement)
    members.push(
      Object.freeze({
        kind: "select",
        // It replaces the occurrence of the union inside its member, so that the clauses refer to its columns without a change.
        from: deriveRows(statement, source, false),
        joins: noJoins,
        projections:
          varying.length === 0
            ? shared
            : addQueryFields(shared, varying, position, source, statement),
        filters: clauses?.filters ?? noFilters,
        orderBy: clauses === undefined ? noOrder : sortByPositions(clauses.orderBy, shared),
        limit: clauses?.limit,
        offset: undefined,
        rows: "many",
        value: false,
        guaranteedBy: undefined,
      }),
    )
  }
  return {
    source: Object.freeze({
      kind: "derived",
      query: Object.freeze({ kind: "union", queries: members }),
      lateral,
      replaces: source,
    }),
    queries: statements,
  }
}

/**
 * Creates the derived source of the rows of `query`, the statement of a query, that replaces `source`.
 *
 * It is sorted only when the order chooses its rows, such as with a limit, or may change them, as `mayChangeRows` tells.
 */
function deriveRows(
  query: SelectNode,
  source: TableSourceNode,
  lateral: boolean,
): DerivedSourceNode<SelectNode> {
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
