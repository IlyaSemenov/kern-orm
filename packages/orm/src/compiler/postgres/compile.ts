import type { SqlStatement } from "kern-db"
import { literal } from "kern-db"
import {
  addComment,
  encodePreparedParameter,
  quoteIdentifier,
  renderFragment,
} from "kern-db/builder"

import { combineFilters } from "../../ast/boolean"
import type {
  AssignmentNode,
  ColumnRefNode,
  CteNode,
  DerivedQueryNode,
  ExpressionNode,
  InsertNode,
  MutationStatementNode,
  NameNode,
  OrderNode,
  ProjectionNode,
  QueryFilters,
  RawSqlNode,
  SelectNode,
  StatementNode,
  TableSourceNode,
  UnionNode,
  UpdateNode,
} from "../../ast/nodes"
import { findValueProjection } from "../../ast/projections"
import type { AnyDb } from "../../execution/db"
import type { StatementPlan } from "../../result/result"
import type { SchemaObject } from "../../schema/schema"
import { getColumnName } from "../../table/column"
import type { AnyDeclaredSource } from "../../table/table"
import { findKeyTests, requireColumn } from "../../table/table"
import { qualifyTypeName } from "../../type/type-name"
import { capitalize } from "../../utils/capitalize"

import type { OpenDefinition } from "./context"
import { CompileContext } from "./context"
import { nameProjection, toSchemaPrefix } from "./identifier"
import type { OperandPosition } from "./parentheses"
import { getBinaryPositions, needsParentheses } from "./parentheses"
import type { Scope } from "./scope"
import { checkDefinedSources, declareSource, resolveSource } from "./scope"

/** Physical placement of the tables and sequences of a query, fixed at compilation. */
export interface CompileOptions {
  /** PostgreSQL schema qualifying every table and sequence whose declaration names none, and every enum whose name has none; they stay unqualified when it is not set. */
  schemaName?: string
}

/** Compiled statement with the result plan that decodes its result. */
export interface CompiledQuery extends SqlStatement, StatementPlan {
  /** Whether a select statement locks rows at any depth, so that it is of use only in a transaction, which holds the locks after it. */
  readonly locksRows: boolean
  /** Whether a query of groups by an expression, at any depth, has a nested query, which PostgreSQL before 19 rejects when it repeats that expression. */
  readonly nestsInExpressionGroups: boolean
}

const noFields: readonly ProjectionNode[] = /* @__PURE__ */ Object.freeze([])

/**
 * Compiles a statement for PostgreSQL with the result plan that decodes its result: a select statement or a mutation.
 *
 * With `objects`, such as the tables and sequences of the schema of a `Db`, an occurrence or a name of any other table or sequence at any depth of the statement is rejected.
 * `db` is the `Db` that runs the statement: a table interpolated from a query bound to a `Db`, or a sequence bound to one, compiles only when that `Db` is `db`.
 * `comment`, the label of `comment` of the query that runs the statement, starts its text as a block comment.
 */
export function compileStatement(
  node: StatementNode,
  options: CompileOptions = {},
  objects?: ReadonlySet<SchemaObject>,
  db?: AnyDb,
  comment?: string,
): CompiledQuery {
  const context = new CompileContext(options.schemaName, objects, db, node.textAliases)
  switch (node.kind) {
    case "select":
      return {
        text: addComment(compileQuery(context, undefined, node), comment),
        parameters: context.parameters,
        // A projection is a result field, so the result needs no copy of the projections.
        fields: node.projections,
        recordTemplate: node.recordTemplate,
        variants: node.variants,
        conversion: node.conversion,
        rows: node.rows,
        value: node.value,
        counted: undefined,
        // The fields above compile the statement first, which finds its locks and nested queries.
        locksRows: context.locksRows,
        nestsInExpressionGroups: context.nestsInExpressionGroups,
      }
    default: {
      const { returning } = node
      return {
        text: addComment(compileMutation(context, node), comment),
        parameters: context.parameters,
        fields: returning ?? noFields,
        recordTemplate: node.recordTemplate,
        conversion: node.conversion,
        rows: node.rows,
        value: node.value,
        // PostgreSQL rejects `RETURNING` without fields, so a mutation that returns records without fields counts them.
        counted:
          returning === undefined ? "number" : returning.length === 0 ? "records" : undefined,
        // A lock in a query of its values or filters holds the row for the change of the statement, whereas an update without assignments changes no row and is a select statement; the text above finds its locks.
        locksRows: node.kind === "update" && node.set.length === 0 && context.locksRows,
        nestsInExpressionGroups: context.nestsInExpressionGroups,
      }
    }
  }
}

/**
 * Compiles the SQL text of a statement, such as of `$query`, with the checks of `compileStatement` of the tables and sequences that it names.
 *
 * It has no result plan: the query of SQL text that runs it holds its own.
 */
export function compileTextStatement(
  node: RawSqlNode,
  options: CompileOptions = {},
  objects?: ReadonlySet<SchemaObject>,
  db?: AnyDb,
): SqlStatement {
  const context = new CompileContext(options.schemaName, objects, db, node.textAliases)
  const text = compileExpression(context, undefined, node)
  return { text, parameters: context.parameters }
}

/** Compiles a mutation after `WITH` of the common table expressions that it reads, as `compileQuery` does an outermost query. */
function compileMutation(context: CompileContext, node: MutationStatementNode): string {
  context.nested = true
  return finishOutermost(context, compileMutationBody(context, node))
}

/** Compiles a mutation, whose expressions see the occurrence of its table, apart from the values of an insert, which see no source, and the values of `DO UPDATE SET`, which also see the row proposed for insertion as `excluded`. */
function compileMutationBody(context: CompileContext, node: MutationStatementNode): string {
  // PostgreSQL finds `excluded` of `DO UPDATE` and `DO SELECT` ambiguous beside a source of that alias, even the table of the insert, so the statement takes the alias before any source.
  if (
    node.kind === "insert" &&
    node.conflict !== undefined &&
    node.conflict.action.kind !== "skip"
  ) {
    context.namesExcludedRow = true
    context.createAlias(excludedAlias)
  }
  const scope = declareSource(context, undefined, node.target)
  const target = compileSource(context, undefined, scope)
  let text: string
  switch (node.kind) {
    case "insert":
      text = `INSERT INTO ${target}${compileValues(context, node)}${compileConflict(context, scope, node)}`
      break
    case "update": {
      if (node.set.length === 0) {
        return compileUnchangedRows(context, scope, target, node)
      }
      text = `UPDATE ${target} SET${compileAssignments(context, scope, node.target, node.set)}`
      text += compileWhere(context, scope, node.filters)
      break
    }
    case "delete":
      text = `DELETE FROM ${target}${compileWhere(context, scope, node.filters)}`
      break
    default:
      return node satisfies never
  }
  const { returning } = node
  if (returning !== undefined && returning.length > 0) {
    text += ` RETURNING${compileProjections(context, scope, returning)}`
  } else if (node.kind === "insert" && node.conflict?.action.kind === "keep") {
    // `DO SELECT` requires `RETURNING`; the result reads only the number of the rows, by the command tag.
    text += " RETURNING 1"
  }
  return text
}

// PostgreSQL rejects `SET` without assignments, and a select of the rows reports their number in its command tag, as the update would; it takes no row lock, since it changes no row.
/** Compiles an update without assignments, which changes no row, as a select of the rows that it would change, with its returned fields as the select list, so that it resolves to their number or their fields. */
function compileUnchangedRows(
  context: CompileContext,
  scope: Scope,
  target: string,
  node: UpdateNode,
): string {
  const { returning } = node
  // The select list precedes `WHERE`, so its parameters come first.
  const fields = returning === undefined ? "" : compileProjections(context, scope, returning)
  return `SELECT${fields} FROM ${target}${compileWhere(context, scope, node.filters)}`
}

/** Compiles the columns and the rows of `VALUES` of an insert, `DEFAULT VALUES` for one row of the defaults of every column, or a select of no rows for an insert without rows. */
function compileValues(context: CompileContext, node: InsertNode): string {
  const { columns, values } = node
  if (values.length === 0) {
    // PostgreSQL rejects `VALUES` without rows, and takes a select without fields for any table.
    return " SELECT WHERE FALSE"
  }
  if (columns.length === 0) {
    if (values.length !== 1) {
      throw new Error("An insert of several rows must list a column")
    }
    return " DEFAULT VALUES"
  }
  let text = " ("
  for (let index = 0; index < columns.length; index++) {
    text += `${index === 0 ? "" : ", "}${compileColumnName(node.target, columns[index]!)}`
  }
  text += ") VALUES"
  for (let row = 0; row < values.length; row++) {
    const items = values[row]!
    text += row === 0 ? " (" : ", ("
    for (let index = 0; index < items.length; index++) {
      const item = items[index]
      // An insert sees no source, so its values refer to none.
      text += `${index === 0 ? "" : ", "}${item === undefined ? "DEFAULT" : compileExpression(context, undefined, item)}`
    }
    text += ")"
  }
  return text
}

/** Alias of the row proposed for insertion in `DO UPDATE` and `DO SELECT` of `ON CONFLICT`, which PostgreSQL names `EXCLUDED`. */
const excludedAlias = "excluded"

/**
 * Compiles `ON CONFLICT` of an insert, which names the physical columns of its key, followed by the predicate that the table declares for its index, or the expression `(true)` of the unique index of a singleton table, or nothing for an insert without it.
 *
 * The values of `DO UPDATE` and the condition of the action see the existing row in `scope`, the occurrence of the table of the insert, and the row proposed for insertion as `excluded`.
 */
function compileConflict(context: CompileContext, scope: Scope, node: InsertNode): string {
  const { conflict } = node
  if (conflict === undefined) {
    return ""
  }
  const { target, action } = conflict
  let text = " ON CONFLICT"
  // PostgreSQL infers the unique index of the expression `(true)`, whatever its name, as it infers the index of the columns of a key.
  if (target === "singleton") {
    text += " ((true))"
  } else {
    for (let index = 0; index < target.length; index++) {
      text += `${index === 0 ? " (" : ", "}${compileColumnName(node.target, target[index]!)}`
    }
    if (target.length > 0) {
      text += `)${compileKeyPredicate(node.target, target)}`
    }
  }
  switch (action.kind) {
    case "skip":
      return `${text} DO NOTHING`
    case "keep":
      // contributing/decisions/mutations/upsert-without-values.md
      return `${text} DO SELECT${compileConflictWhere(context, scope, action.where)}`
    case "update": {
      // `compileMutation` took the alias before any source, so no source of the statement takes it.
      const excluded: Scope = { source: action.excluded, alias: excludedAlias, outer: scope }
      text += ` DO UPDATE SET${compileAssignments(context, excluded, node.target, action.set)}`
      return text + compileConflictWhere(context, excluded, action.where)
    }
    default:
      return action satisfies never
  }
}

// PostgreSQL infers a partial unique index only when the target states a condition that implies its predicate.
/** Compiles `WHERE` of the target of `ON CONFLICT` on `key`, the predicate that the table of `target` declares for its unique index, or nothing for a key without one. */
function compileKeyPredicate(target: TableSourceNode, key: readonly string[]): string {
  const tests = findKeyTests(target.table, key)
  if (tests === undefined) {
    return ""
  }
  let text = ""
  for (const column of Object.keys(tests)) {
    text += `${text === "" ? " WHERE " : " AND "}${compileColumnName(target, column)} ${tests[column] === null ? "IS NULL" : "IS NOT NULL"}`
  }
  return text
}

/** Compiles `WHERE` of the action of `ON CONFLICT`, or nothing without a condition. */
function compileConflictWhere(
  context: CompileContext,
  scope: Scope,
  where: ExpressionNode | undefined,
): string {
  return where === undefined ? "" : ` WHERE ${compileExpression(context, scope, where)}`
}

/** Compiles the assignments of `SET` of an update or of `DO UPDATE` to the columns of the table of `target`, whose values see the sources of `scope`. */
function compileAssignments(
  context: CompileContext,
  scope: Scope,
  target: TableSourceNode,
  set: readonly AssignmentNode[],
): string {
  let text = ""
  for (let index = 0; index < set.length; index++) {
    const { key, value } = set[index]!
    text += `${index === 0 ? " " : ", "}${compileColumnName(target, key)} = ${compileExpression(context, scope, value)}`
  }
  return text
}

/** Compiles the physical name of the column of the table of `target` under `key`, as `SET`, the column list of an insert, and the target of `ON CONFLICT` name it, without an alias. */
function compileColumnName(target: TableSourceNode, key: string): string {
  return quoteIdentifier(getColumnName(requireColumn(target.table, key), key))
}

/** Compiles a query at a position of the statement where the sources of `outer` are visible; one outside any other query starts with `WITH` of the common table expressions that it reads at any depth. */
function compileQuery(context: CompileContext, outer: Scope | undefined, node: SelectNode): string {
  if (context.nested) {
    return compileSelect(context, outer, node)
  }
  context.nested = true
  return finishOutermost(context, compileSelect(context, outer, node))
}

/** Returns `text`, that of an outermost query or mutation, after `WITH` of the common table expressions that it reads at any depth, if any. */
function finishOutermost(context: CompileContext, text: string): string {
  // The next query of SQL text has its own.
  context.nested = false
  const { ctes } = context
  if (ctes === undefined) {
    return text
  }
  context.ctes = undefined
  let definitions = ctes[0]!.text
  for (let index = 1; index < ctes.length; index++) {
    definitions += `, ${ctes[index]!.text}`
  }
  return `WITH ${definitions} ${text}`
}

function compileSelect(
  context: CompileContext,
  outer: Scope | undefined,
  node: SelectNode,
): string {
  const { from } = node
  if (from === undefined && node.joins.length > 0) {
    throw new Error("A query without FROM cannot join sources")
  }
  // The select list sees the sources but precedes them in the text: they are declared first and compiled after it, so that the parameters of the query are numbered in the order of its text, apart from those of a common table expression, whose text comes first.
  // A query without a source sees only the sources of enclosing queries.
  const fromScope = from === undefined ? undefined : declareSource(context, outer, from)
  let scope = fromScope ?? outer
  const joinScopes: Scope[] = []
  for (const join of node.joins) {
    scope = declareSource(context, scope, join.source)
    joinScopes.push(scope)
  }

  const { groupBy, having } = node
  const { inExpressionGroups } = context
  if (inExpressionGroups) {
    context.nestsInExpressionGroups = true
  } else if (groupBy?.some(key => key.kind !== "column")) {
    context.inExpressionGroups = true
  }
  // PostgreSQL accepts an empty select list and returns rows without columns, unless the query is distinct.
  let text = "SELECT"
  if (node.distinct) {
    text += " DISTINCT"
  }
  const { distinctOn } = node
  if (distinctOn !== undefined) {
    // The keys precede the select list in the text, so they are compiled first, which numbers their parameters in the order of the text.
    text += ` DISTINCT ON (${compileKeys(context, scope, distinctOn, node.projections)})`
  }
  text += compileProjections(context, scope, node.projections)

  if (fromScope !== undefined) {
    text += ` FROM ${compileSource(context, outer, fromScope)}`
    for (let index = 0; index < node.joins.length; index++) {
      const joinScope = joinScopes[index]!
      const { type, on } = node.joins[index]!
      text += ` ${type === "left" ? "LEFT JOIN" : "JOIN"} ${compileSource(context, outer, joinScope)} ON ${compileExpression(context, joinScope, on)}`
    }
  }

  text += compileWhere(context, scope, node.filters)

  if (groupBy !== undefined) {
    text += ` GROUP BY ${compileKeys(context, scope, groupBy, node.projections)}`
  }
  if (having !== undefined) {
    text += ` HAVING ${compileExpression(context, scope, having)}`
  }

  if (node.orderBy.length > 0) {
    text += ` ${compileOrderBy(context, scope, node.orderBy)}`
  }

  if (node.limit) {
    text += ` LIMIT ${compileExpression(context, outer, node.limit)}`
  }
  if (node.offset) {
    text += ` OFFSET ${compileExpression(context, outer, node.offset)}`
  }
  const { lock } = node
  if (lock !== undefined) {
    context.locksRows = true
    text += ` FOR ${lock.strength}`
    // Without `OF`, PostgreSQL locks the rows of the joined sources too.
    if (fromScope !== undefined && node.joins.length > 0) {
      text += ` OF ${quoteIdentifier(fromScope.alias)}`
    }
    if (lock.onLocked !== undefined) {
      text += ` ${lock.onLocked}`
    }
  }
  context.inExpressionGroups = inExpressionGroups
  return text
}

/** Compiles the projections of a select list or of `RETURNING`, each after a space or a comma. */
function compileProjections(
  context: CompileContext,
  scope: Scope | undefined,
  projections: readonly ProjectionNode[],
): string {
  let text = ""
  for (let index = 0; index < projections.length; index++) {
    const projection = projections[index]!
    // Rows are decoded by position, so the SQL name of a projection matters only to references through a derived source, which name it the same way.
    text += `${index === 0 ? " " : ", "}${compileExpression(context, scope, projection.expression)} AS ${quoteIdentifier(nameProjection(projection.key, index))}`
  }
  return text
}

/** Compiles the `WHERE` clause of the effective predicate of `filters` after a space, or nothing when they restrict no row. */
function compileWhere(
  context: CompileContext,
  scope: Scope | undefined,
  filters: QueryFilters,
): string {
  const where = combineFilters(filters)
  return where.kind === "boolean" && where.value
    ? ""
    : ` WHERE ${compileExpression(context, scope, where)}`
}

// A repeated expression with a correlated subquery or with parameters other than of casts would not be the key for PostgreSQL, since it has aliases and parameters of its own, so a key refers to its projection by position.
/** Compiles the keys of `GROUP BY` or `DISTINCT ON` of a query of `projections`, its final select list, also with those that lowering adds, such as of a sort key of packed rows: each key is the position of the projection that has its value, or its expression without one. */
function compileKeys(
  context: CompileContext,
  scope: Scope | undefined,
  keys: readonly ExpressionNode[],
  projections: readonly ProjectionNode[],
): string {
  let text = ""
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]!
    const position = findValueProjection(projections, key)
    text += `${index === 0 ? "" : ", "}${position === -1 ? compileExpression(context, scope, key) : String(position + 1)}`
  }
  return text
}

/** Compiles the `ORDER BY` clause of a query or an aggregate, which has at least one sort key. */
function compileOrderBy(
  context: CompileContext,
  scope: Scope | undefined,
  orderBy: readonly OrderNode[],
): string {
  let text = "ORDER BY"
  for (let index = 0; index < orderBy.length; index++) {
    const order = orderBy[index]!
    text += `${index === 0 ? " " : ", "}${compileExpression(context, scope, order.expression)}`
    if (order.direction === "desc") {
      text += " DESC"
    }
    if (order.nulls !== undefined) {
      text += order.nulls === "first" ? " NULLS FIRST" : " NULLS LAST"
    }
  }
  return text
}

/** Compiles a declared source of a query at a position of the statement where the sources of `outer` are visible. */
function compileSource(context: CompileContext, outer: Scope | undefined, declared: Scope): string {
  const { source, alias } = declared
  if (source.kind === "table") {
    // Every occurrence of a table, including in nested queries and joins, is compiled here; lowering replaces that of the rows of a query with a derived source.
    return `${compileObjectName(context, source.table as AnyDeclaredSource)} AS ${quoteIdentifier(alias)}`
  }
  // A plain derived source does not see the sources before it in the same FROM, only those of enclosing queries.
  const visible = source.lateral ? declared.outer : outer
  const { query } = source
  let text: string
  switch (query.kind) {
    case "cte":
      // PostgreSQL rejects `LATERAL` before a name.
      return `${compileCteName(context, visible, query)} AS ${quoteIdentifier(alias)}`
    case "union":
      text = compileUnion(context, visible, query)
      break
    case "select":
      text = compileQuery(context, visible, query)
      break
    default:
      return query satisfies never
  }
  return `${source.lateral ? "LATERAL " : ""}(${text}) AS ${quoteIdentifier(alias)}`
}

// Compiled at the first read that the statement writes rather than collected by lowering, which also visits what a statement leaves out, such as the order of `count`.
/** Compiles the name of a common table expression that a source reads where the sources of `scope` are visible, and at the first read, its definition in `WITH` of the outermost query. */
function compileCteName(context: CompileContext, scope: Scope | undefined, node: CteNode): string {
  const reader = context.definition
  let cte = context.ctes?.find(compiled => compiled.node === node)
  if (cte === undefined) {
    const definition: OpenDefinition = { sources: new Set(), scope, outer: reader }
    context.definition = definition
    const query = compileQuery(context, undefined, node.query)
    context.definition = reader
    const name = context.createCteName(node.name)
    const { materialized } = node
    const option =
      materialized === undefined ? "" : materialized ? "MATERIALIZED " : "NOT MATERIALIZED "
    cte = {
      node,
      name,
      text: `${quoteIdentifier(name)} AS ${option}(${query})`,
      sources: definition.sources,
    }
    ;(context.ctes ??= []).push(cte)
  }
  checkDefinedSources(scope, cte.sources)
  if (reader !== undefined) {
    for (const source of cte.sources) {
      reader.sources.add(source)
    }
  }
  return quoteIdentifier(cte.name)
}

/** Compiles the queries of a union, each in parentheses, since it can have an order and a limit of its own, at a position of the statement where the sources of `outer` are visible. */
function compileUnion(
  context: CompileContext,
  outer: Scope | undefined,
  { queries }: UnionNode,
): string {
  let text = ""
  for (let index = 0; index < queries.length; index++) {
    text += `${index === 0 ? "" : " UNION ALL "}(${compileQuery(context, outer, queries[index]!)})`
  }
  return text
}

/**
 * Compiles the name of `object`, a table, a view, or a sequence, qualified by the PostgreSQL schema of its declaration, or else of the statement, rejecting an object outside the objects of the statement.
 *
 * With `regclass`, the name is the value of a constant, which PostgreSQL never reads as a common table expression.
 */
function compileObjectName(
  context: CompileContext,
  object: SchemaObject,
  regclass = false,
): string {
  if (context.objects !== undefined && !context.objects.has(object)) {
    throw new Error(`${capitalize(object.kind)} "${object.name}" is not part of the schema`)
  }
  // The name itself is quoted as it is, also one with a dot: contributing/decisions/schemas/postgresql-schema-of-a-table.md
  const schemaPrefix =
    object.schemaName === undefined ? context.schemaPrefix : toSchemaPrefix(object.schemaName)
  if (schemaPrefix !== undefined) {
    return schemaPrefix + quoteIdentifier(object.name)
  }
  if (context.objects === undefined && !regclass) {
    context.addTableName(object)
  }
  return quoteIdentifier(object.name)
}

// The statement runs with the options of its Db, such as its PostgreSQL schema, so a table or a sequence bound to a Db is named only in a statement of that Db.
/** Compiles the name of a table or a sequence in an expression, rejecting one bound to a `Db` other than the one that runs the statement. */
function compileName(context: CompileContext, node: NameNode): string {
  const { db, object } = node
  if (db !== undefined && db !== context.db) {
    // A table is named only by its query interpolated into SQL text, whereas a sequence is also named by its functions.
    const subject = `${capitalize(object.kind)} "${object.name}"${object.kind === "sequence" ? "" : " interpolated into SQL"}`
    throw new Error(
      context.db === undefined
        ? `${subject} is bound to a Db, so only that Db can compile the query`
        : `${subject} is bound to another Db`,
    )
  }
  const name = compileObjectName(context, object, node.regclass)
  if (node.alias !== undefined) {
    // `AS`, which an insert requires before the alias of its table, and `FROM`, `JOIN`, `UPDATE`, and `DELETE FROM` take.
    return `${name} AS ${compileTextAlias(context, node.alias)}`
  }
  // A constant of the name, rather than a parameter, adds no parameter, so that a script takes the functions of a sequence.
  return node.regclass ? `${renderFragment(literal(name), context)}::regclass` : name
}

/**
 * Compiles an alias that SQL text gives a source, such as a table of `aliasOf` or rows of `rowsOf`, which the compiler reserves before it creates its own.
 *
 * It rejects `excluded` in an insert of `ON CONFLICT` with `DO UPDATE` or `DO SELECT` that the compiler builds, such as of `onConflict(...).update(...)`, `merge`, or `upsert`, which reserves that name for the row proposed for insertion.
 */
function compileTextAlias(context: CompileContext, alias: string): string {
  if (context.namesExcludedRow && alias === excludedAlias) {
    throw new Error(
      `An alias "${excludedAlias}" of SQL text is reserved for the row proposed for insertion in ON CONFLICT; give its source another alias`,
    )
  }
  return quoteIdentifier(alias)
}

function compileColumn(
  context: CompileContext,
  scope: Scope | undefined,
  node: ColumnRefNode,
): string {
  const { key } = node
  const declared = resolveSource(context, scope, node)
  // A derived source that replaces the table of a reference has the column under the key of its projection.
  const { source } = declared
  let name: string
  if (source.kind === "table") {
    name = getColumnName(requireColumn(source.table, key), key)
  } else {
    const { projections } = getNamingQuery(source.query)
    const index = projections.findIndex(projection => projection.key === key)
    if (index === -1) {
      throw new Error(`Unknown field "${key}" of a subquery`)
    }
    name = nameProjection(key, index)
  }
  return `${quoteIdentifier(declared.alias)}.${quoteIdentifier(name)}`
}

/** Returns the query whose projections name the columns of a derived source of `query`. */
function getNamingQuery(query: DerivedQueryNode): SelectNode {
  switch (query.kind) {
    case "select":
      return query
    case "union":
      // The queries of a union have the same keys at the same positions, and PostgreSQL names its columns by the first one.
      return query.queries[0]!
    case "cte":
      return query.query
    default:
      return query satisfies never
  }
}

function compileExpression(
  context: CompileContext,
  scope: Scope | undefined,
  node: ExpressionNode,
): string {
  switch (node.kind) {
    case "column":
      return compileColumn(context, scope, node)
    case "aliasColumn":
      return `${compileTextAlias(context, node.alias)}.${quoteIdentifier(node.name)}`
    case "alias":
      return compileTextAlias(context, node.alias)
    case "param":
      return context.bind(encodePreparedParameter(node.value, node.type))
    case "cast": {
      const { operand } = node
      const value =
        operand.kind === "param"
          ? context.bindParam(node, encodePreparedParameter(operand.value, operand.type))
          : compileOperand(context, scope, operand, "cast")
      return `${value}::${qualifyTypeName(node.type, node.type.castType, context.schemaPrefix)}`
    }
    case "read":
      return node.read(compileOperand(context, scope, node.operand, "read"))
    case "boolean":
      return node.value ? "TRUE" : "FALSE"
    case "literal":
      return node.text
    case "and":
    case "or":
      return node.operands
        .map(operand => compileOperand(context, scope, operand, "condition"))
        .join(node.kind === "and" ? " AND " : " OR ")
    case "not":
      return `NOT ${compileOperand(context, scope, node.operand, "condition")}`
    case "values":
      throw new Error("An object condition can only be used in `where`")
    case "nestedQuery":
      throw new Error("A query in an expression must be lowered before compilation")
    case "selectedField":
      throw new Error("A reference to a selected field must be lowered before compilation")
    case "computed":
      throw new Error("A computed column must be lowered before compilation")
    case "comparison":
      return `${compileOperand(context, scope, node.left, "value")} ${node.operator} ${compileOperand(context, scope, node.right, "value")}`
    case "between":
      return `${compileOperand(context, scope, node.operand, "value")} BETWEEN ${compileOperand(context, scope, node.low, "value")} AND ${compileOperand(context, scope, node.high, "value")}`
    case "binary": {
      const positions = getBinaryPositions(node.operator)
      return `${compileOperand(context, scope, node.left, positions.left)} ${node.operator} ${compileOperand(context, scope, node.right, positions.right)}`
    }
    case "in": {
      let text = `${compileOperand(context, scope, node.operand, "value")} IN (${compileOperand(context, scope, node.list[0]!, "value")}`
      for (let index = 1; index < node.list.length; index++) {
        text += `, ${compileOperand(context, scope, node.list[index]!, "value")}`
      }
      return `${text})`
    }
    case "inQuery": {
      const { query } = node
      if (query.kind === "nestedQuery") {
        throw new Error("A query in an expression must be lowered before compilation")
      }
      return `${compileOperand(context, scope, node.operand, "value")} IN ${compileSubquery(context, scope, query, "A subquery of IN")}`
    }
    case "nullTest":
      return `${compileOperand(context, scope, node.operand, "value")} ${node.operator}`
    case "raw": {
      let text = node.fragments[0]!
      for (let index = 0; index < node.values.length; index++) {
        text +=
          compileOperand(context, scope, node.values[index]!, "interpolation") +
          node.fragments[index + 1]!
      }
      return text
    }
    case "fragment":
      return renderFragment(node.fragment, context)
    case "name":
      return compileName(context, node)
    case "subquery":
      return compileSubquery(context, scope, node.query, "A scalar subquery")
    case "exists":
      return `EXISTS (${compileQuery(context, scope, node.query)})`
    case "textSubquery":
      return `(${compileQuery(context, scope, node.query)})`
    case "aggregate": {
      // Arguments precede the order and the order precedes the filter in the text, so their parameters are numbered in this order.
      let text = `${node.name}(${node.distinct ? "DISTINCT " : ""}`
      for (let index = 0; index < node.arguments.length; index++) {
        text += `${index === 0 ? "" : ", "}${compileExpression(context, scope, node.arguments[index]!)}`
      }
      if (node.orderBy.length > 0) {
        text += ` ${compileOrderBy(context, scope, node.orderBy)}`
      }
      text += ")"
      if (node.filter !== undefined) {
        text += ` FILTER (WHERE ${compileExpression(context, scope, node.filter)})`
      }
      return text
    }
    default:
      return node satisfies never
  }
}

/** Compiles `query` in parentheses as a subquery of one field, and rejects a query of another number of fields, naming the subquery as `subject`. */
function compileSubquery(
  context: CompileContext,
  scope: Scope | undefined,
  query: SelectNode,
  subject: string,
): string {
  const { length } = query.projections
  if (length !== 1) {
    throw new Error(`${subject} must select one field, not ${length}`)
  }
  return `(${compileQuery(context, scope, query)})`
}

/** Compiles an operand at `position` of its parent, parenthesizing it where its own operators could regroup with the parent. */
function compileOperand(
  context: CompileContext,
  scope: Scope | undefined,
  node: ExpressionNode,
  position: OperandPosition,
): string {
  const sql = compileExpression(context, scope, node)
  return needsParentheses(node, position) ? `(${sql})` : sql
}
