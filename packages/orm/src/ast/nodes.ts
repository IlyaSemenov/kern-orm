// Nodes and their nested objects are frozen, but their arrays are not, since freezing an array in Bun 1.4.4 costs about 180 ns and makes iterating it about 30 times slower, on every query built and compiled; only their `readonly` types protect them.
// Values of users, such as parameter values and objects of column values, are held by reference and never frozen.

import type { SqlFragment } from "kern-db"
import type { ResultMode } from "kern-db/builder"

import type { AnyDb } from "../execution/db"
import type { NestedSelectionNode, QueryNode } from "../query/node"
import type {
  RecordTemplateField,
  ResultConversion,
  ResultField,
  ResultVariant,
  ScalarField,
  VaryingField,
} from "../result/result"
import type { SchemaObject } from "../schema/schema"
import type { AnyRowSource } from "../table/table"
import type { AnyType } from "../type/type"

/** Occurrence of a table in `FROM`. */
export interface TableSourceNode {
  readonly kind: "table"
  readonly table: AnyRowSource
  /** Whether a left join gives the occurrence, so that its columns can be `NULL` whatever their types. */
  readonly nullable?: boolean
}

/** Rows of several queries together, as `UNION ALL`; each query sees only the sources that the union sees. */
export interface UnionNode {
  readonly kind: "union"
  /** Queries, at least one, whose projections have the same keys in the same order. */
  readonly queries: readonly SelectNode[]
}

/**
 * Definition of a common table expression, the rows of a query of `cte`, which the outermost query of its reads has in `WITH`.
 *
 * Each read is a derived source of this node, whose identity tells that they read one definition.
 */
export interface CteNode {
  readonly kind: "cte"
  /** Name that the compiler bases the name of the definition on: that of the table of its query. */
  readonly name: string
  /** Query of the rows, which sees no source outside it. */
  readonly query: SelectNode
  /** Whether PostgreSQL plans the query apart, as `MATERIALIZED`, or can merge it into each query that reads the rows, as `NOT MATERIALIZED`; `undefined` leaves the choice to it. */
  readonly materialized: boolean | undefined
}

/** Query of a derived source: a subquery, or a common table expression that it reads. */
export type DerivedQueryNode = SelectNode | UnionNode | CteNode

/**
 * Occurrence of a subquery, or of a common table expression, in `FROM`, whose columns are the projections of its query, referenced by their keys.
 *
 * A plain one sees only the sources of enclosing queries; a `LATERAL` one also sees the sources before it in the same `FROM`.
 */
export interface DerivedSourceNode<Query extends DerivedQueryNode = DerivedQueryNode> {
  readonly kind: "derived"
  readonly query: Query
  /** Whether the source is `LATERAL`; a read of a common table expression is written without it, but the sources before it are visible there too. */
  readonly lateral: boolean
  /**
   * Occurrence of a table, or of the rows of queries, that the derived source stands for outside `query`, such as with the rows of a page of the table.
   *
   * Outside `query`, a column reference to the occurrence resolves to the projection of `query` under the key of the column.
   */
  readonly replaces?: TableSourceNode
}

/**
 * One occurrence of a source in `FROM`.
 *
 * Column references point to a source by object identity, so two occurrences of the same table never get confused.
 * The compiler assigns SQL aliases to sources.
 */
export type SourceNode = TableSourceNode | DerivedSourceNode

export interface ColumnRefNode {
  readonly kind: "column"
  readonly source: SourceNode
  /** Key of a column of a table, or of a projection of a derived source. */
  readonly key: string
}

/**
 * Column named by an alias that SQL text gives its source, such as a column of `aliasOf`, rather than by an occurrence of a source of the statement.
 *
 * It refers to no source, so the statement does not check that the alias exists.
 */
export interface AliasColumnNode {
  readonly kind: "aliasColumn"
  readonly alias: string
  /** Physical name of the column. */
  readonly name: string
}

/**
 * Name that SQL text gives rows, such as those of a common table expression or a derived table, which rows of `rowsOf` interpolate: the name alone, without a schema.
 *
 * It refers to no source, so the statement does not check that the text defines the name.
 */
export interface AliasNode {
  readonly kind: "alias"
  readonly alias: string
}

/** Value bound as a query parameter and numbered only when the complete statement is compiled. */
export interface ParamNode {
  readonly kind: "param"
  readonly value: unknown
  readonly type: AnyType | undefined
}

/** Cast of an expression to the `castType` of a type. */
export interface CastNode {
  readonly kind: "cast"
  readonly operand: ExpressionNode
  readonly type: AnyType
}

/**
 * Value of `operand` as the SQL that `read`, a function of a type, gives for it: the read expression of the type, whose result it decodes, or the cast of the value to text.
 *
 * Only lowering creates it, where a value leaves a statement as a field of its result; a value that a statement computes with keeps its PostgreSQL type.
 */
export interface ReadNode {
  readonly kind: "read"
  readonly operand: ExpressionNode
  readonly read: (value: string) => string
}

export interface BooleanNode {
  readonly kind: "boolean"
  readonly value: boolean
}

export interface AndNode {
  readonly kind: "and"
  readonly operands: readonly ExpressionNode[]
}

export interface OrNode {
  readonly kind: "or"
  readonly operands: readonly ExpressionNode[]
}

export interface NotNode {
  readonly kind: "not"
  readonly operand: ExpressionNode
}

/** Equality conditions by column key, resolved against the query source by `where` before compilation. */
export interface ValuesNode {
  readonly kind: "values"
  readonly values: Readonly<Record<string, unknown>>
}

/**
 * Query of a table in an expression, such as of `exists` in a condition, which lowering replaces with the SQL of its value before compilation.
 *
 * A query interpolated into SQL text may be of records or of rows `many`, which lowering replaces with its statement.
 */
export interface NestedQueryNode {
  readonly kind: "nestedQuery"
  readonly query: QueryNode
  /** `Db` that the query is bound to, which must be the `Db` that runs the statement. */
  readonly db: AnyDb | undefined
  /** Selected field of an aggregate or of `exists` whose value the node is, in a reference of the callback of `orderBy`, by which lowering sorts by the projection of the field. */
  readonly field?: NestedSelectionNode
}

/**
 * Sort key or key of a group or of `distinctOn` that is the selected field `key` of `expression`, which lowering replaces with the expression of the projection of the field.
 *
 * It names the field, since a query can select one expression, such as `random()`, under several keys.
 * It is only ever a whole key: a part of an expression, a condition, or a selected value holds `expression` itself, whose kind and identity they depend on.
 */
export interface SelectedFieldNode {
  readonly kind: "selectedField"
  readonly key: string
  readonly expression: ExpressionNode
}

/**
 * Computed column `key` of the table of `source`, which lowering replaces with `expression`, what its function returned for this reference.
 *
 * It names the column, since each reference has nodes and parameters of its own, while a sort key or a key of a group must be recognized as the selected column.
 */
export interface ComputedNode {
  readonly kind: "computed"
  readonly source: TableSourceNode
  readonly key: string
  readonly expression: ExpressionNode
  /** Type of the values of `expression`. */
  readonly type: AnyType
}

export interface ComparisonNode {
  readonly kind: "comparison"
  readonly operator:
    | "="
    | "<>"
    | "<"
    | "<="
    | ">"
    | ">="
    | "LIKE"
    | "ILIKE"
    | "IS NOT DISTINCT FROM"
  readonly left: ExpressionNode
  readonly right: ExpressionNode
}

/** `BETWEEN` of two bounds, both included. */
export interface BetweenNode {
  readonly kind: "between"
  readonly operand: ExpressionNode
  readonly low: ExpressionNode
  readonly high: ExpressionNode
}

/** Binary SQL operator of a value, such as `+`, whose precedence decides the parentheses of its operands. */
export interface BinaryNode {
  readonly kind: "binary"
  readonly operator: string
  readonly left: ExpressionNode
  readonly right: ExpressionNode
}

export interface InNode {
  readonly kind: "in"
  readonly operand: ExpressionNode
  /** Never empty: an empty list is represented as a `FALSE` boolean node. */
  readonly list: readonly ExpressionNode[]
}

/** `IN` of the values of a query, such as of `pluck`, whatever its rows. */
export interface InQueryNode {
  readonly kind: "inQuery"
  readonly operand: ExpressionNode
  /** Query of the values: a query in an expression, which lowering replaces with its statement of one projection. */
  readonly query: NestedQueryNode | SelectNode
}

/**
 * A PostgreSQL null test.
 *
 * `IS NULL` and `IS NOT NULL` test the fields of a composite value, and both are false for a mix of `NULL` and non-null fields.
 * The operators with `DISTINCT` tell `NULL` itself from every value, also from a composite value whose fields are all `NULL`.
 */
export interface NullTestNode {
  readonly kind: "nullTest"
  readonly operator:
    | "IS NULL"
    | "IS NOT NULL"
    | "IS NOT DISTINCT FROM NULL"
    | "IS DISTINCT FROM NULL"
  readonly operand: ExpressionNode
}

/** Constant of the statement text, such as the key of a JSON property, which must be the same text wherever PostgreSQL compares expressions, such as with an index or a key of `GROUP BY`. */
export interface LiteralNode {
  readonly kind: "literal"
  /** SQL text of the literal, such as `'type'`. */
  readonly text: string
}

/** SQL fragment whose interpolations stay structured nodes until compilation. */
export interface RawSqlNode {
  readonly kind: "raw"
  /** Text around interpolations; always one element longer than `values`. */
  readonly fragments: readonly string[]
  readonly values: readonly ExpressionNode[]
  /** Aliases that SQL text gives its sources at any depth of the statement, such as of `aliasOf`, which lowering sets on the statement that it returns, for the compiler to reserve; `undefined` without them. */
  readonly textAliases?: ReadonlySet<string> | undefined
  /**
   * Whether the SQL aggregates no rows itself, such as a row of values that kern-orm builds, so that the checks of what may aggregate the rows of a query read only its values; `undefined` for SQL that may, such as of a user.
   */
  readonly scalar?: true
}

/** SQL fragment of the database layer, such as a quoted name of `identifier`, which the layer renders with the parameters of the statement. */
export interface FragmentNode {
  readonly kind: "fragment"
  readonly fragment: SqlFragment
}

/** Name of a table, a view, or a sequence of a schema in an expression, qualified by the PostgreSQL schema of its declaration, or else of the statement. */
export interface NameNode {
  readonly kind: "name"
  readonly object: SchemaObject
  /** `Db` that the table or the sequence is bound to, such as by its query, which must be the `Db` that runs the statement. */
  readonly db: AnyDb | undefined
  /** Whether the name is a `regclass` constant, such as `'"app"."form_number_seq"'::regclass`, which the functions of a sequence take, rather than an identifier. */
  readonly regclass: boolean
  /** Alias that follows the name of a table of `aliasOf`, such as `"job" AS "j"`. */
  readonly alias?: string
}

/** Scalar subquery: the value of the only projection of its query, which must return at most one row. */
export interface SubqueryNode {
  readonly kind: "subquery"
  readonly query: SelectNode
}

export interface ExistsNode {
  readonly kind: "exists"
  readonly query: SelectNode
}

/** Subquery interpolated into SQL text: its query in parentheses, of any fields and rows, which the text reads, such as with `EXISTS` or in `FROM`. */
export interface TextSubqueryNode {
  readonly kind: "textSubquery"
  readonly query: SelectNode
}

/** Call of an aggregate function over the rows of its query, with the order of its input rows. */
export interface AggregateNode {
  readonly kind: "aggregate"
  /** Name of the function, such as `json_agg`. */
  readonly name: string
  /** Whether the function takes each distinct value of its arguments once, as `count(DISTINCT ...)`. */
  readonly distinct: boolean
  readonly arguments: readonly ExpressionNode[]
  readonly orderBy: readonly OrderNode[]
  /** Condition of the rows that the function takes, as `FILTER (WHERE ...)`, or `undefined` for every row. */
  readonly filter: ExpressionNode | undefined
}

export type ExpressionNode =
  | ColumnRefNode
  | AliasColumnNode
  | AliasNode
  | ParamNode
  | CastNode
  | ReadNode
  | BooleanNode
  | AndNode
  | OrNode
  | NotNode
  | ValuesNode
  | NestedQueryNode
  | SelectedFieldNode
  | ComputedNode
  | ComparisonNode
  | BetweenNode
  | BinaryNode
  | InNode
  | InQueryNode
  | NullTestNode
  | LiteralNode
  | RawSqlNode
  | FragmentNode
  | NameNode
  | SubqueryNode
  | ExistsNode
  | TextSubqueryNode
  | AggregateNode

/**
 * Filters of a query, kept apart so that composing one kind never changes the others.
 *
 * The effective predicate is `relation AND scope AND user`.
 * In particular, a user `OR` cannot bypass a relation condition.
 */
export interface QueryFilters {
  /** Correlation with the parent query of a relation. */
  readonly relation?: ExpressionNode
  /** Default scope of the table: a condition that queries apply by default, such as that a record is not deleted, and can leave out. */
  readonly scope?: ExpressionNode
  /** Conditions added with `where`. */
  readonly user?: ExpressionNode
}

/**
 * Expression selected under the key of a result field.
 *
 * The key names only the field of the result record: it never shadows a column of a source.
 */
export type ProjectionNode = (ResultField | VaryingField) & {
  readonly expression: ExpressionNode
}

/** Projection of a scalar expression, decoded by its type. */
export type ScalarProjection = ScalarField & { readonly expression: ExpressionNode }

/** Source joined to the sources before it, with `JOIN` for `"inner"` or `LEFT JOIN` for `"left"`; its `ON` condition sees them and the joined source. */
export interface JoinNode {
  readonly type: "inner" | "left"
  readonly source: SourceNode
  readonly on: ExpressionNode
}

/** Sort key of `ORDER BY`; `nulls` overrides the placement of `NULL` that PostgreSQL derives from the direction. */
export interface OrderNode {
  readonly expression: ExpressionNode
  readonly direction: "asc" | "desc"
  readonly nulls: "first" | "last" | undefined
}

/** Lock of the rows that a select statement reads, in the words of PostgreSQL. */
export interface RowLockNode {
  /** Strength of the lock, which follows `FOR`. */
  readonly strength: "UPDATE" | "NO KEY UPDATE" | "SHARE" | "KEY SHARE"
  /** What the statement does with a row that another transaction has locked, instead of waiting for it. */
  readonly onLocked: "NOWAIT" | "SKIP LOCKED" | undefined
}

/** Select query; its result mode applies only when it is executed or its rows are packed. */
export interface SelectNode<
  From extends SourceNode | undefined = SourceNode | undefined,
> extends ResultMode {
  readonly kind: "select"
  /** Source of `FROM`; a query without it has no joins. */
  readonly from: From
  readonly joins: readonly JoinNode[]
  /** Projections in the order of the result fields, with unique keys; a query without them returns records without fields. */
  readonly projections: readonly ProjectionNode[]
  readonly filters: QueryFilters
  /** Keys of `GROUP BY`, at least one; a key that a projection has is compiled as the position of the projection, whichever part of lowering adds it. */
  readonly groupBy?: readonly ExpressionNode[] | undefined
  /** Condition of `HAVING`; it requires `groupBy`, which the semantic query checks. */
  readonly having?: ExpressionNode | undefined
  readonly orderBy: readonly OrderNode[]
  // PostgreSQL evaluates them before the rows of the query, so they see only the sources of enclosing queries.
  readonly limit: ExpressionNode | undefined
  readonly offset: ExpressionNode | undefined
  /** Whether the query removes the duplicates of its rows, as `SELECT DISTINCT`; it requires a projection, as PostgreSQL does. */
  readonly distinct?: boolean | undefined
  /** Keys of `DISTINCT ON`, at least one, whose equal values give one row, the first in the order; a key that a projection has is compiled as the position of the projection, as a key of `groupBy` is. */
  readonly distinctOn?: readonly ExpressionNode[] | undefined
  /** Lock of the rows of the source of the statement, which reaches neither the joined sources nor the subqueries of its other clauses; it requires a source of rows, as PostgreSQL does. */
  readonly lock?: RowLockNode | undefined
  /** Required relation that guarantees the row of the query, such as `field.form`; see `ResultPlan`. */
  readonly guaranteedBy: string | undefined
  /** Template of the records of a query with fixed fields; see `ResultPlan`. */
  readonly recordTemplate?: readonly RecordTemplateField[] | undefined
  /** Variants of the records of a union with varying fields; see `ResultPlan`. */
  readonly variants?: ReadonlyMap<unknown, ResultVariant> | undefined
  /** How code converts the decoded result of the query; see `ResultPlan`. */
  readonly conversion?: ResultConversion | undefined
  /** Aliases that SQL text gives its sources at any depth of the statement, such as of `aliasOf`, which lowering sets on the statement that it returns, for the compiler to reserve; `undefined` without them. */
  readonly textAliases?: ReadonlySet<string> | undefined
}

/** Select statement whose clauses can be replaced until lowering freezes it. */
export type UnfrozenSelectNode<From extends SourceNode | undefined = SourceNode | undefined> = {
  -readonly [K in keyof SelectNode<From>]: SelectNode<From>[K]
}

/** Assignment of `SET` of an update: the value of the column under `key`. */
export interface AssignmentNode {
  readonly key: string
  readonly value: ExpressionNode
}

/**
 * Parts of a mutation statement of the table occurrence `target`, which its expressions refer to, and the result mode of the rows it changes.
 *
 * `returning` holds the fields of `RETURNING` of type `Field`, nested queries of a semantic mutation before lowering, or `undefined` for a statement that returns the number of the rows it changes.
 */
interface MutationParts<Field> extends ResultMode {
  readonly target: TableSourceNode
  readonly returning: readonly Field[] | undefined
  /** Template of the records of a mutation with fixed fields; see `ResultPlan`. */
  readonly recordTemplate?: readonly RecordTemplateField[] | undefined
  /** How code converts the decoded result of the mutation; see `ResultPlan`. */
  readonly conversion?: ResultConversion | undefined
  /** Aliases that SQL text gives its sources at any depth of the statement, such as of `aliasOf`, which lowering sets on the statement that it returns, for the compiler to reserve; `undefined` without them. */
  readonly textAliases?: ReadonlySet<string> | undefined
}

/** Insert statement of rows of `VALUES`, or of no rows. */
export interface InsertNode<Field = ProjectionNode> extends MutationParts<Field> {
  readonly kind: "insert"
  /** Keys of the columns of `VALUES`; none for a row of the defaults of every column. The columns of an insert without rows are not read. */
  readonly columns: readonly string[]
  /** Rows of `VALUES`, none for an insert of `insertMany` without records, each with a value of every column in their order, or `undefined` for `DEFAULT`. */
  readonly values: readonly (readonly (ExpressionNode | undefined)[])[]
  /** Default scope of the table, as the `scope` filter of the query of the insert, which the action of `ON CONFLICT` on an existing row takes as its condition; the insert itself does not check it. */
  readonly scope?: ExpressionNode | undefined
  /** `ON CONFLICT` of the insert, or `undefined` for an insert that rejects a row that conflicts on a key. */
  readonly conflict?: ConflictNode | undefined
}

/** `ON CONFLICT` of an insert: what `action` does with a row that conflicts on `target`. */
export interface ConflictNode {
  /**
   * What a row conflicts on: the keys of the columns of a key of the table, in its order, none for any key, which only an action `skip` takes, or `"singleton"` for the unique index of `(true)` of a singleton table, which holds its one row.
   */
  readonly target: readonly string[] | "singleton"
  readonly action: ConflictActionNode
}

/** Action of `ON CONFLICT` for a row that conflicts, as what it does rather than as its SQL. */
export type ConflictActionNode = ConflictSkipNode | ConflictKeepNode | ConflictUpdateNode

/** Skips the row that conflicts, as `DO NOTHING`, so that the statement neither counts nor returns it. */
export interface ConflictSkipNode {
  readonly kind: "skip"
}

/** Leaves the existing row unchanged, and counts and returns it as a row of the statement, as `DO SELECT`. */
export interface ConflictKeepNode {
  readonly kind: "keep"
  /** Condition of `WHERE` on the existing row, or `undefined` for every row that conflicts; an existing row that does not satisfy the condition is neither counted nor returned. */
  readonly where?: ExpressionNode | undefined
}

/** Updates the existing row, as `DO UPDATE SET`, whose values see the existing row as the target of the insert and the row proposed for insertion as `excluded`. */
export interface ConflictUpdateNode {
  readonly kind: "update"
  /** Assignments of `SET`, at least one, with unique keys. */
  readonly set: readonly AssignmentNode[]
  /** Occurrence of the table that stands for the row proposed for insertion, `EXCLUDED` of PostgreSQL, which the values of `set` refer to and which is in no `FROM`. */
  readonly excluded: TableSourceNode
  /** Condition of `WHERE` on the existing row, or `undefined` to update every row that conflicts; an existing row that does not satisfy the condition is neither updated nor returned. */
  readonly where?: ExpressionNode | undefined
}

/** Update statement of the rows that its filters choose. */
export interface UpdateNode<Field = ProjectionNode> extends MutationParts<Field> {
  readonly kind: "update"
  /** Assignments of `SET`, with unique keys; without them, the update changes no row and compiles to a select of the rows that it would change. */
  readonly set: readonly AssignmentNode[]
  readonly filters: QueryFilters
}

/** Delete statement of the rows that its filters choose. */
export interface DeleteNode<Field = ProjectionNode> extends MutationParts<Field> {
  readonly kind: "delete"
  readonly filters: QueryFilters
}

/** Statement that inserts, updates, or deletes rows, with the fields of `RETURNING` of type `Field`. */
export type MutationStatementNode<Field = ProjectionNode> =
  | InsertNode<Field>
  | UpdateNode<Field>
  | DeleteNode<Field>

/** Statement that the compiler compiles with its result plan: a select statement or a mutation. */
export type StatementNode = SelectNode | MutationStatementNode

/** Freezes an expression node; nodes are shared between queries and never change. */
export function createNode<N extends ExpressionNode>(node: N): N {
  return Object.freeze(node)
}

/** Creates a null test node, such as `operand IS NULL`. */
export function createNullTestNode(
  operand: ExpressionNode,
  operator: NullTestNode["operator"],
): NullTestNode {
  return createNode({ kind: "nullTest", operator, operand })
}

/**
 * Creates SQL of `items` separated by commas between `prefix` and `suffix`, such as the arguments of a function call.
 *
 * With `scalar`, the SQL is marked as aggregating no rows itself, as `RawSqlNode.scalar` describes.
 */
export function createList(
  prefix: string,
  items: readonly ExpressionNode[],
  suffix: string,
  scalar?: true,
): RawSqlNode {
  const fragments = [prefix]
  for (let index = 1; index < items.length; index++) {
    fragments.push(", ")
  }
  if (items.length === 0) {
    fragments[0] += suffix
  } else {
    fragments.push(suffix)
  }
  return createNode(
    scalar === undefined
      ? { kind: "raw", fragments, values: items }
      : { kind: "raw", fragments, values: items, scalar },
  )
}

/** Filters of a query without conditions. */
export const noFilters: QueryFilters = /* @__PURE__ */ Object.freeze({})

/** Order without sort keys. */
export const noOrder: readonly OrderNode[] = /* @__PURE__ */ Object.freeze([])

/** Joins of a query that reads only its source. */
export const noJoins: readonly never[] = /* @__PURE__ */ Object.freeze([])

/** Projections of a query that selects nothing, such as the query of `EXISTS`. */
export const noProjections: readonly ProjectionNode[] = /* @__PURE__ */ Object.freeze([])

/** Creates a query of all rows of `from` with `projections`. */
export function createSelectNode<From extends SourceNode>(
  from: From,
  projections: readonly ProjectionNode[] = [],
): SelectNode<From> {
  return Object.freeze({
    kind: "select",
    from,
    joins: [],
    projections,
    filters: noFilters,
    orderBy: [],
    limit: undefined,
    offset: undefined,
    rows: "many",
    value: false,
    guaranteedBy: undefined,
  })
}

export const trueNode = /* @__PURE__ */ createNode<BooleanNode>({ kind: "boolean", value: true })

export const falseNode = /* @__PURE__ */ createNode<BooleanNode>({ kind: "boolean", value: false })

/** Number `1`, such as the limit of a query of one row. */
export const oneNode = /* @__PURE__ */ createNode<RawSqlNode>({
  kind: "raw",
  fragments: ["1"],
  values: [],
  scalar: true,
})
