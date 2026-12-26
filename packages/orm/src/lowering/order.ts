// Sort keys that are projections: the same value as a selected field, referred to by the position of its projection, and the derived sources of rows that are read in order, such as by an aggregate.

import type {
  ColumnRefNode,
  DerivedSourceNode,
  ExpressionNode,
  OrderNode,
  ProjectionNode,
  RawSqlNode,
  SelectNode,
  TableSourceNode,
} from "../ast/nodes"
import { createNode, noOrder } from "../ast/nodes"
import { findValueProjection } from "../ast/projections"
import { text } from "../type/builtins/text"

/** Creates the number of the projection at `position`, by which `ORDER BY` sorts by its value instead of evaluating an expression again. */
export function createPositionNode(position: number): RawSqlNode {
  return createNode({ kind: "raw", fragments: [String(position + 1)], values: [] })
}

/** Creates the order of a statement that sorts by the positions of the projections among `projections` that have the values of its sort expressions, and by the other expressions as they are. */
export function sortByPositions(
  orderBy: readonly OrderNode[],
  projections: readonly ProjectionNode[],
): readonly OrderNode[] {
  const result: OrderNode[] = []
  for (const order of orderBy) {
    const position = findValueProjection(projections, order.expression)
    result.push(
      position === -1
        ? order
        : Object.freeze({
            expression: createPositionNode(position),
            direction: order.direction,
            nulls: order.nulls,
          }),
    )
  }
  return result
}

/** Derived source of the rows of a query, and the order in which its reader takes them, such as an aggregate. */
export interface OrderedSource {
  readonly source: DerivedSourceNode<SelectNode>
  /** Sort keys over the projections of the source, in the order of the query; empty unless the rows are read in order. */
  readonly order: readonly OrderNode[]
}

/**
 * Creates the derived source of the rows of `query`, and, when `ordered`, the order of the query over the projections of the source, in which its reader takes the rows, such as an aggregate.
 *
 * The order of a derived source does not carry into the query that reads it, so the reader sorts by sort keys: the projections that have the values of the sort expressions, as for an executed query, or projections of the sort expressions added to the source.
 * With a limit or an offset, the source sorts by the positions of the sort keys, so that the rows it chooses, their values, and their order in the reader come from one evaluation; so it does with `DISTINCT ON`, whose order chooses the first row of each group, and with a row lock, which takes the rows in the order of its query.
 * Without them, it has no order, unless `keepsOrder`, for sort keys that change the rows, such as an aggregate.
 * `offset` replaces the offset of `query` in the source, such as `OFFSET 0` that keeps PostgreSQL from merging it, and the source replaces the occurrence of a table `replaces` for its reader.
 * With `lateral`, the source sees the sources before it.
 */
export function deriveOrderedSource(
  query: SelectNode,
  ordered: boolean,
  offset: ExpressionNode | undefined = query.offset,
  replaces?: TableSourceNode,
  keepsOrder = false,
  lateral = false,
): OrderedSource {
  const { orderBy } = query
  if (orderBy.length === 0 && offset === query.offset) {
    return { source: createDerivedSource(query, lateral, replaces), order: noOrder }
  }
  const projections = query.projections.slice()
  const sorted =
    keepsOrder ||
    query.limit !== undefined ||
    query.offset !== undefined ||
    query.distinctOn !== undefined ||
    query.lock !== undefined
  const sortKeys: SortKey[] = []
  const positions: OrderNode[] = []
  if (orderBy.length > 0 && (ordered || sorted)) {
    for (let index = 0; index < orderBy.length; index++) {
      const { expression, direction, nulls } = orderBy[index]!
      const position = projectSortKey(projections, expression, index)
      if (ordered) {
        sortKeys.push({ key: projections[position]!.key, direction, nulls })
      }
      if (sorted) {
        positions.push(
          Object.freeze({ expression: createPositionNode(position), direction, nulls }),
        )
      }
    }
  }
  const derivedQuery = Object.freeze({ ...query, projections, orderBy: positions, offset })
  const source = createDerivedSource(derivedQuery, lateral, replaces)
  const order: OrderNode[] = []
  for (const { key, direction, nulls } of sortKeys) {
    order.push(
      Object.freeze({ expression: createNode({ kind: "column", source, key }), direction, nulls }),
    )
  }
  return { source, order }
}

/** Creates the derived source of `query`, `LATERAL` with `lateral`, which replaces the occurrence of a table `replaces`, if any, for its reader. */
function createDerivedSource(
  query: SelectNode,
  lateral: boolean,
  replaces: TableSourceNode | undefined,
): DerivedSourceNode<SelectNode> {
  return Object.freeze(
    replaces === undefined
      ? { kind: "derived", query, lateral }
      : { kind: "derived", query, lateral, replaces },
  )
}

/** Number `0`, the offset that keeps PostgreSQL from merging a derived source into its query. */
export const zeroNode = /* @__PURE__ */ createNode<RawSqlNode>({
  kind: "raw",
  fragments: ["0"],
  values: [],
})

/**
 * Creates the derived source of the rows of `query` as `deriveOrderedSource` does, for a reader that refers to a scalar of a row more than once, such as packing, which tests an expression for `NULL` and then reads it.
 *
 * The expressions of a derived source are evaluated once per row unless PostgreSQL merges it into the query that reads it, which would evaluate them at each reference.
 * So `OFFSET 0` keeps PostgreSQL from merging a source that selects scalars other than table columns, if it is mergeable, as `isMergeable` tells.
 */
export function deriveSeparateSource(query: SelectNode, ordered: boolean): OrderedSource {
  const separate =
    isMergeable(query) &&
    query.projections.some(
      projection => projection.nested === undefined && !isTableColumn(projection.expression),
    )
  return deriveOrderedSource(query, ordered, separate ? zeroNode : query.offset)
}

/**
 * Tells whether PostgreSQL may merge a derived source of the rows of `query` into the query that reads it: `query` has no `DISTINCT`, `DISTINCT ON`, `GROUP BY`, row lock, limit, or offset, which prevent that.
 *
 * PostgreSQL merges no source with a volatile function in its select list either, which lowering cannot tell, so such a source counts as mergeable.
 */
export function isMergeable(query: SelectNode): boolean {
  return (
    !query.distinct &&
    query.distinctOn === undefined &&
    query.groupBy === undefined &&
    query.lock === undefined &&
    query.limit === undefined &&
    query.offset === undefined
  )
}

/** Tells whether `node` is a column of a declared table or view rather than of the rows of a query. */
export function isTableColumn(
  node: ExpressionNode,
): node is ColumnRefNode & { readonly source: TableSourceNode } {
  return (
    node.kind === "column" && node.source.kind === "table" && node.source.table.kind !== "query"
  )
}

/** Projection of a derived source that the reader of the source sorts by, with the direction and the placement of `NULL` of its order. */
interface SortKey extends Omit<OrderNode, "expression"> {
  readonly key: string
}

/**
 * Returns the position of the projection that sorts by `expression`: the projection of `findValueProjection`, or one added to `projections`.
 *
 * `index` is the position of the expression in the order.
 */
function projectSortKey(
  projections: ProjectionNode[],
  expression: ExpressionNode,
  index: number,
): number {
  const position = findValueProjection(projections, expression)
  if (position !== -1) {
    return position
  }
  // A sort key is never decoded, so its type `text` only completes the projection; it adds no cast, so the key keeps the SQL type of its expression.
  projections.push(
    Object.freeze({
      key: createProjectionKey(projections, `$order${index + 1}`),
      expression,
      type: text,
    }),
  )
  return projections.length - 1
}

/** Creates a key of a projection that none of `projections` has: `base`, or `base` with a number. */
export function createProjectionKey(
  projections: readonly { readonly key: string }[],
  base: string,
): string {
  let key = base
  for (let number = 2; projections.some(projection => projection.key === key); number++) {
    key = `${base}_${number}`
  }
  return key
}
