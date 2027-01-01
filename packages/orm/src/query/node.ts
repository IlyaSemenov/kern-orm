// Semantic query nodes: what a query selects, before lowering turns it into a SQL select statement.
// They share source, expression, and order nodes with the SQL AST, so column references keep pointing to their sources by identity.

import type { ResultMode } from "kern-db/builder"

import type {
  ExpressionNode,
  JoinNode,
  MutationStatementNode,
  OrderNode,
  ProjectionNode,
  QueryFilters,
  RowLockNode,
  ScalarProjection,
  TableSourceNode,
} from "../ast/nodes"
import { noJoins } from "../ast/nodes"
import type { AnyDb } from "../execution/db"
import type { ResultConversion, VaryingField } from "../result/result"
import type { RelationDefinition } from "../schema/relation"
import type { KeyColumns } from "../table/table"

import { getRelationRows, getTableRows, guaranteesRow } from "./rows"
import { createStartFilters } from "./table-scope"

/** Selection of the rows of a nested query as the value of the field `key`. */
export interface NestedSelectionNode {
  readonly key: string
  readonly query: QueryNode
  /** `Db` that the nested query is bound to, which must be the `Db` that runs the statement. */
  readonly db: AnyDb | undefined
}

/** Selection of a value from code as the field `key` of every record, which a statement does not select. */
export interface FixedSelectionNode {
  readonly key: string
  readonly fixed: unknown
}

/**
 * Selection of a varying field of `unionAll`: one that is not a column of the same type in every query, such as nested rows, a fixed field, or a field that a query lacks.
 *
 * Only the records have it, each as its query gives it, and no clause reads it.
 */
export interface VaryingSelectionNode {
  readonly key: string
  /** Occurrence of the rows of the queries. */
  readonly union: TableSourceNode
  /** What the union selects as the value: JSON when every query that selects it in SQL nests rows, text otherwise, or `undefined` when no query selects it in SQL, such as a field that is fixed in all of them. */
  readonly format: VaryingField["format"] | undefined
}

/** Field that a statement selects: an expression, the rows of a nested query, or a varying field of a union. */
export type SqlSelectedNode = ProjectionNode | NestedSelectionNode | VaryingSelectionNode

/** Field selected by a query: one that its statement selects, or a fixed field. */
export type SelectedNode = SqlSelectedNode | FixedSelectionNode

/** Source joined to the table of a query, and the condition of its rows. */
export interface QueryJoinNode extends JoinNode {
  /** `Db` that the query of the source is bound to, which must be the `Db` that runs the statement. */
  readonly db: AnyDb | undefined
  /** Whether the source, the rows of a query, comes from a callback, whose query can read the sources before it, so that it is `LATERAL`, apart from the rows of `cte`, which the statement reads by name. */
  readonly lateral: boolean
}

/** Select query of a table; its result mode applies when it is executed or its rows are nested. */
export interface QueryNode extends ResultMode {
  readonly kind: "query"
  readonly from: TableSourceNode
  /** Sources joined to `from`, whose rows repeat a record that several of them match: the table that `relation` goes through, if any, and then those of `join` and `leftJoin`. */
  readonly joins: readonly QueryJoinNode[]
  /** Relation whose records the query selects, correlated with its parent by the relation filter. */
  readonly relation: RelationDefinition | undefined
  /** Fields in the order of the result, with unique keys; a query without them returns records without fields. */
  readonly projections: readonly SelectedNode[]
  readonly filters: QueryFilters
  /** Keys of the groups of the rows; a query with them gives one row of each group. */
  readonly groupBy: readonly ExpressionNode[]
  /** Condition of the groups, apart from `filters`, which choose the rows that they group. */
  readonly having: ExpressionNode | undefined
  readonly orderBy: readonly OrderNode[]
  readonly limit: ExpressionNode | undefined
  readonly offset: ExpressionNode | undefined
  /** Whether `distinct` removes the duplicates of the rows, comparing the fields that the query selects when it compiles. */
  readonly distinct: boolean
  /** Keys of `distinctOn`, whose equal values give one row, the first in the order of the query; none without `distinctOn`. */
  readonly distinctOn: readonly ExpressionNode[]
  /**
   * Fields that an aggregate method or `exists` replaced, or `undefined` for a query of neither.
   *
   * `distinct` compares them, and the keys, the order, and the argument of the aggregate read a selected field through its projection.
   */
  readonly replacedFields: readonly SelectedNode[] | undefined
  /** Whether `after` or `before` filters the rows by the values of sort keys, which `distinctOn` rejects, since the filter would change the first row of a group. */
  readonly keyset: boolean
  /** Lock of the rows that the query reads. */
  readonly lock: RowLockNode | undefined
  /** Whether a required relation guarantees the row of the query, so that a filter makes a query of rows `one` resolve without it; see `SelectQueryState`. */
  readonly guaranteed: boolean
  /** Whether `all` allows a mutation of the query to change every row of the table without a filter. */
  readonly all: boolean
  /** How `map` and `transform` convert the decoded result. */
  readonly conversion: ResultConversion | undefined
  /**
   * Values of the columns of the key of `find` or `findBy` of a query of a table without clauses, which `upsert` inserts, an empty object for a query that starts from a singleton table, whose key has no columns, or `undefined` for any other query.
   *
   * Every method that derives a node from the query drops them, apart from `comment`, which labels the statement without changing the query, and `includeDeleted`, which keeps the record of the key, whereas `use` returns the query of its callback, such as the query itself.
   */
  readonly foundKey: Readonly<Record<string, unknown>> | undefined
  /**
   * Key by which `findBy` or a relation `one` finds one record only among those that are not deleted, or `undefined`.
   *
   * Every query derived from it keeps the key, and with it the default scope of the table, which `includeDeleted` and `onlyDeleted` would remove.
   */
  readonly scopedKey: KeyColumns | undefined
  /** Label of `comment`, which the statement of the query starts with when it runs the query rather than nests it. */
  readonly comment: string | undefined
}

/**
 * Mutation of a table that returns the fields of the rows it changes, which may nest queries, or the number of the rows without them.
 *
 * Its result mode is the rows mode of the rows it changes and whether a row is the value of its only field.
 */
export type MutationNode = MutationStatementNode<SelectedNode> & {
  /** Label of `comment`, which the statement of the mutation starts with. */
  readonly comment: string | undefined
}

/** Query of `$select` without a source: one record whose fields are the values of expressions, the rows of independent queries, and fixed fields. */
export interface RecordQueryNode {
  readonly kind: "record"
  /** Fields in the order of the record, with unique keys. */
  readonly projections: readonly SelectedNode[]
  /** Label of `comment`, which the statement of the query starts with. */
  readonly comment: string | undefined
}

/** Empty values of the key without columns of a query that starts from a singleton table. */
const singletonKey: Readonly<Record<string, unknown>> = /* @__PURE__ */ Object.freeze({})

/**
 * Creates a query of the rows of `from`, or of the records of `relation` with its correlation `relationFilter` and `joins` in the rows mode of the relation, that match the default scope of the table.
 *
 * A query of a singleton table without `relation` is a query of its one row, as of `find` of a key without columns, which `upsert` applies to.
 */
export function createQueryNode(
  from: TableSourceNode,
  relation?: RelationDefinition,
  relationFilter?: ExpressionNode,
  joins: readonly QueryJoinNode[] = noJoins,
): QueryNode {
  const singleton = relation === undefined && from.table.singleton
  return Object.freeze({
    kind: "query",
    from,
    joins,
    relation,
    projections: [],
    filters: createStartFilters(from, relationFilter),
    groupBy: [],
    having: undefined,
    orderBy: [],
    limit: undefined,
    offset: undefined,
    distinct: false,
    distinctOn: [],
    replacedFields: undefined,
    keyset: false,
    lock: undefined,
    rows: relation === undefined ? getTableRows(from.table) : getRelationRows(relation),
    value: false,
    guaranteed: relation !== undefined && guaranteesRow(relation),
    all: false,
    conversion: undefined,
    foundKey: singleton ? singletonKey : undefined,
    scopedKey: relation?.scopedKey,
    comment: undefined,
  })
}

/** Tells whether `node` is a query of a declared table or view without clauses, such as a table of a `Db`, which names the table where SQL text or a mutation takes one, unlike a query over the rows of another query. */
export function isTableQuery(node: QueryNode): boolean {
  return node.from.table.kind !== "query" && hasNoClauses(node)
}

/** Tells whether `node` is a query as `from` starts it, to which no method has added a clause; it may read the deleted records of its table. */
export function hasNoClauses(node: QueryNode): boolean {
  return (
    node.relation === undefined &&
    node.joins.length === 0 &&
    node.projections.length === 0 &&
    node.filters.relation === undefined &&
    node.filters.user === undefined &&
    node.groupBy.length === 0 &&
    node.orderBy.length === 0 &&
    node.limit === undefined &&
    node.offset === undefined &&
    !node.distinct &&
    node.distinctOn.length === 0 &&
    node.lock === undefined &&
    node.rows === getTableRows(node.from.table) &&
    !node.all &&
    node.conversion === undefined
  )
}

/** Tells whether a selected field is the rows of a nested query. */
export function isNestedSelection(node: SelectedNode): node is NestedSelectionNode {
  return "query" in node
}

/** Tells whether a selected field is a scalar expression, which has a type. */
export function isScalarSelection(node: SelectedNode): node is ScalarProjection {
  return "type" in node && node.type !== undefined
}

/** Tells whether a selected field is a fixed field. */
export function isFixedSelection(node: SelectedNode): node is FixedSelectionNode {
  return "fixed" in node
}

/** Tells whether a selected field is a varying field of `unionAll`. */
export function isVaryingSelection(node: SelectedNode): node is VaryingSelectionNode {
  return "union" in node
}

/** Tells whether a statement selects a value of a selected field: not of a fixed field, nor of a varying field that no query of the union selects in SQL. */
export function isSelectedInSql(node: SelectedNode): boolean {
  return !isFixedSelection(node) && (!isVaryingSelection(node) || node.format !== undefined)
}
