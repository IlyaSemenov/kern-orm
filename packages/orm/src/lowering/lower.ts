// Lowering of a query, a mutation, or a statement of SQL text to the SQL statement that executes it.

import type {
  RawSqlNode,
  SelectNode,
  SourceNode,
  StatementNode,
  UnfrozenSelectNode,
} from "../ast/nodes"
import { noFilters, noJoins, noOrder } from "../ast/nodes"
import type { AnyDb } from "../execution/db"
import { isAggregateQuery } from "../query/aggregate"
import { isExistsQuery } from "../query/exists"
import type { MutationNode, QueryNode, RecordQueryNode } from "../query/node"
import type { QueryRowsNode } from "../query/query-source"
import { checkNoVaryingField } from "../query/query-source"
import type { RelationDefinition } from "../schema/relation"
import { formatRelationName } from "../schema/relation"

import { lowerAggregate } from "./aggregate"
import type { LoweringContext } from "./context"
import { checkRelation } from "./context"
import { checkDistinct, checkDistinctOn } from "./distinct"
import { lowerExists } from "./exists"
import { lowerExpression, lowerFilters, lowerKeys, lowerOrder, lowerValue } from "./expression"
import { checkGroupAggregates } from "./group"
import { lowerJoins } from "./join"
import { lowerMutation } from "./mutation"
import { sortByPositions } from "./order"
import { lowerPage } from "./page"
import {
  createRecordTemplate,
  getSqlFields,
  lowerProjections,
  projectExists,
  separateNamedFields,
} from "./projection"
import { readFields, readRows } from "./read"
import { lowerSource, lowerUnion } from "./source"
import { moveClauses } from "./union"
import { addPosition, createVariants, findVaryingFields } from "./varying"

/**
 * Lowers a query to the SQL statement that executes it: the select statement of `lowerQuery` that sorts by the positions of the projections that have the values of its sort expressions, the statement without a source of a query of `$select`, or the statement of a mutation.
 *
 * A selected expression repeated in `ORDER BY` would get parameters of its own, and PostgreSQL may evaluate it again.
 * The statement selects each scalar field of its result of a type with a read expression by the expression, whose result the type decodes.
 * It replaces and checks the queries nested in every statement as `lowerQuery` does.
 */
export function lowerStatement(
  node: QueryNode | RecordQueryNode,
  definitions?: ReadonlySet<RelationDefinition>,
  db?: AnyDb,
): SelectNode
export function lowerStatement(
  node: QueryNode | RecordQueryNode | MutationNode,
  definitions?: ReadonlySet<RelationDefinition>,
  db?: AnyDb,
): StatementNode
export function lowerStatement(
  node: QueryNode | RecordQueryNode | MutationNode,
  definitions?: ReadonlySet<RelationDefinition>,
  db?: AnyDb,
): StatementNode {
  const context = createContext(definitions, db, true)
  let statement: StatementNode
  switch (node.kind) {
    case "query":
      statement = lowerSelect(node, context, true, true)
      break
    case "record":
      statement = lowerRecord(node, context)
      break
    default:
      statement = lowerMutation(node, context)
  }
  return withTextAliases(statement, context)
}

/**
 * Lowers a query to a SQL select statement, packing the rows of each nested query into the value of its field, or selecting the value of a nested aggregate query or `EXISTS` of a nested query of `exists`, and replacing each query in an expression, such as in a condition, with `EXISTS` or a scalar subquery.
 * A query of records or of rows `many` in SQL text becomes its statement in parentheses.
 *
 * The statement of a query other than an aggregate query or a query of `exists` keeps the sort expressions of the query, which packing reads when the query is nested.
 * With `definitions`, such as the relations of the schema of a `Db`, a query of a relation outside them is rejected at any depth.
 * With `db`, the `Db` that runs the statement, a nested query bound to another `Db` is rejected at any depth; without it, such as for `toSQL` of an unbound query, a nested query bound to any `Db` is.
 */
export function lowerQuery(
  node: QueryNode,
  definitions?: ReadonlySet<RelationDefinition>,
  db?: AnyDb,
): SelectNode {
  return lowerSelect(node, createContext(definitions, db, true), false, false)
}

/** Lowers the SQL text of a statement, such as of `$query`, replacing the queries in the expressions interpolated into it, and checking them as `lowerStatement` does. */
export function lowerTextStatement(
  node: RawSqlNode,
  definitions?: ReadonlySet<RelationDefinition>,
  db?: AnyDb,
): RawSqlNode {
  const context = createContext(definitions, db, false)
  // Lowering keeps the kind of a node of SQL text.
  return withTextAliases(lowerExpression(node, context) as RawSqlNode, context)
}

/**
 * Returns `statement` with the text aliases that lowering found in it, which the compiler reserves before it creates its own aliases, so that a source of the compiler and a source of SQL text, such as of `aliasOf`, never shadow each other.
 *
 * A text alias is known only by visiting the text, which lowering does for every node, so the compiler needs no walk of its own.
 */
function withTextAliases<N extends StatementNode | RawSqlNode>(
  statement: N,
  context: LoweringContext,
): N {
  const { textAliases } = context
  // `Object.assign` rather than a spread, which types a node of a type parameter as an index signature.
  return textAliases === undefined
    ? statement
    : Object.freeze(Object.assign({}, statement, { textAliases }))
}

/**
 * Creates the context of lowering a statement with `definitions` and `db`, whose nested queries `lowerSelect` lowers.
 *
 * With `nested` unset, for SQL text, each query that the text interpolates outside any other is an outermost one, which defines the common table expressions that it reads.
 */
function createContext(
  definitions: ReadonlySet<RelationDefinition> | undefined,
  db: AnyDb | undefined,
  nested: boolean,
): LoweringContext {
  const context: LoweringContext = {
    definitions,
    db,
    lowerSelect: (node, positions) =>
      context.nested
        ? lowerSelect(node, context, positions, false)
        : lowerOutermost(lowerSelect, node, context, positions),
    lowerExists: node =>
      context.nested
        ? lowerExists(node, context)
        : lowerOutermost(lowerExists, node, context, false),
    nested,
    textAliases: undefined,
    ctes: undefined,
    copiedParameters: 0,
  }
  return context
}

/** Lowers `node`, an outermost query of SQL text, with `lower`, `lowerSelect` or `lowerExists`, so that the next one defines its common table expressions anew. */
function lowerOutermost<N>(
  lower: (node: QueryNode, context: LoweringContext, positions: boolean, executed: boolean) => N,
  node: QueryNode,
  context: LoweringContext,
  positions: boolean,
): N {
  context.nested = true
  const lowered = lower(node, context, positions, false)
  context.nested = false
  context.ctes = undefined
  return lowered
}

/**
 * Lowers a query as `lowerQuery` does, with the conversion of its result.
 *
 * With `positions`, the statement sorts by the positions of its projections, and with `executed`, the statement of a query that a `Db` executes, it reads the fields of its result by the read expressions of their types, as `lowerStatement` does.
 */
function lowerSelect(
  node: QueryNode,
  context: LoweringContext,
  positions: boolean,
  executed: boolean,
): SelectNode {
  const statement = lowerSelectStatement(node, context, positions, executed)
  const { conversion } = node
  return conversion === undefined ? statement : Object.freeze({ ...statement, conversion })
}

/** Lowers a query to its statement, whichever it is: of `exists`, of an aggregate, of a page that evaluates its nested queries only over its rows, or of the rows of its source. */
function lowerSelectStatement(
  node: QueryNode,
  context: LoweringContext,
  positions: boolean,
  executed: boolean,
): SelectNode {
  // `EXISTS` is a Boolean, which has no read expression.
  if (isExistsQuery(node)) {
    return selectExists(node, context)
  }
  checkRelation(node, context)
  if (isAggregateQuery(node)) {
    const aggregate = lowerAggregate(node, context)
    if (!executed) {
      return aggregate
    }
    // The statement of an aggregate has no order or keys, which would take the value of its field.
    const fields = readFields(aggregate.projections)
    return fields === aggregate.projections
      ? aggregate
      : Object.freeze({ ...aggregate, projections: fields })
  }
  const extra = node.conversion?.attach?.extra
  const varying = findVaryingFields(node)
  let selected = getSqlFields(node.projections)
  if (varying.length > 0) {
    if (node.distinct || node.groupBy.length > 0) {
      checkNoVaryingField(varying, node.distinct ? "distinct" : "groupBy")
    }
    selected = addPosition(selected, node.from)
  }
  const projections = separateNamedFields(lowerProjections(selected, context), selected, node)
  if (node.groupBy.length > 0) {
    checkGroupAggregates(projections, node)
  }
  const filters = lowerFilters(node.filters, context)
  const orderBy = lowerOrder(node.orderBy, context, selected, projections)
  const groupBy = lowerKeys(node.groupBy, context, selected, projections)
  const having = lowerValue(node.having, context)
  const distinctOn = lowerKeys(node.distinctOn, context, selected, projections)
  if (node.distinct) {
    checkDistinct(projections, orderBy)
  }
  if (distinctOn !== undefined) {
    checkDistinctOn(projections, distinctOn, orderBy)
  }
  const { relation } = node
  // Without its row, such a query breaks the promise of the relation rather than missing a record it looks up.
  const guaranteedBy =
    node.guaranteed && relation !== undefined
      ? formatRelationName(relation.key, relation.name)
      : undefined
  const moved = moveClauses(node, filters, orderBy, context)
  // Only a union has varying fields.
  const union =
    varying.length === 0 ? undefined : lowerUnion(node.from, context, false, moved, varying)
  const statement: UnfrozenSelectNode<SourceNode> = {
    kind: "select",
    from: union === undefined ? lowerSource(node.from, context, false, moved) : union.source,
    joins: lowerJoins(node.joins, context),
    projections,
    filters: moved === undefined ? filters : noFilters,
    groupBy,
    having,
    orderBy,
    limit: node.limit,
    offset: node.offset,
    distinct: node.distinct,
    distinctOn,
    lock: node.lock,
    rows: node.rows,
    value: node.value,
    guaranteedBy,
    recordTemplate: union === undefined ? createRecordTemplate(node.projections, extra) : undefined,
    variants:
      union === undefined
        ? undefined
        : createVariants(
            node.projections,
            extra ?? 0,
            projections,
            (node.from.table as QueryRowsNode).queries,
            union.queries,
          ),
  }
  // Resolve sort expressions against the final projections because `lowerPage` and `readRows` can replace both the projections and the sort keys.
  let lowered: UnfrozenSelectNode<SourceNode> = lowerPage(statement, selected) ?? statement
  if (executed) {
    lowered = readRows(lowered)
  }
  if (positions && lowered.orderBy.length > 0) {
    lowered.orderBy = sortByPositions(lowered.orderBy, lowered.projections)
  }
  return Object.freeze(lowered)
}

/** Lowers a query of `exists` to a statement without a source of one row of `EXISTS` of its rows. */
function selectExists(node: QueryNode, context: LoweringContext): SelectNode<undefined> {
  return Object.freeze({
    kind: "select",
    from: undefined,
    joins: noJoins,
    projections: [projectExists(node.projections[0]!.key, node, context)],
    filters: noFilters,
    orderBy: noOrder,
    limit: undefined,
    offset: undefined,
    rows: node.rows,
    value: true,
    guaranteedBy: undefined,
  })
}

/** Lowers a query of `$select` to a statement without a source, which returns one row of its fields. */
function lowerRecord(node: RecordQueryNode, context: LoweringContext): SelectNode<undefined> {
  return Object.freeze({
    kind: "select",
    from: undefined,
    joins: noJoins,
    projections: readFields(lowerProjections(getSqlFields(node.projections), context)),
    filters: noFilters,
    orderBy: noOrder,
    limit: undefined,
    offset: undefined,
    rows: "one",
    value: false,
    guaranteedBy: undefined,
    recordTemplate: createRecordTemplate(node.projections),
  })
}
