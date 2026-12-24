// `join` and `leftJoin`: the types of their arguments, the references to the joined columns, and the creation of a join.

import type { IsIndexKey } from "kern-db/builder"

import { combineNodes } from "../ast/boolean"
import type { ExpressionNode, TableSourceNode } from "../ast/nodes"
import { visitNodes } from "../ast/references"
import type { Expression } from "../expression/expression"
import { isOperandSource, operandNode } from "../expression/expression"
import type { OperatorDefinitions } from "../expression/operators/definitions"
import type { Predicate, PredicateQuery } from "../expression/predicates"
import type { UsedRelation } from "../schema/relation"
import type { AnyRowSource } from "../table/table"
import type { ColumnTypesOf } from "../type/type"
import type { IsUnion } from "../utils/type-helpers"

import type { ColumnRefs, QueryContext, RelationRefs } from "./column-refs"
import { createSelectionRefs } from "./column-refs"
import type { QueryJoinNode, QueryNode } from "./node"
import { hasNoClauses } from "./node"
import type { AnySelectQuery, ChangeState, QueryOf } from "./select"
import { checkSelectQuery } from "./select"
import type { SelectQueryState, StateOf } from "./state"
import { createTableScope } from "./table-scope"

/** State of a query that a join takes as its source: records without a conversion or an aggregate; the runtime rejects the clauses that the state does not tell, such as `where`. */
type JoinSourceState = SelectQueryState & {
  readonly value: false
  readonly aggregate: false
}

// Mapped over the keys of `J` rather than over any string, so that an interface, which has no index signature, fits, and an optional key stays optional, for `JoinSourceCheck` to tell.
/** First argument of a join, which maps the name of a source to a query of a table without clauses, such as `{ form: db.form }`, or of the rows of another query, such as `{ form: from(query) }`. */
export type JoinSource<J = Record<string, unknown>> = {
  readonly [N in keyof J]: QueryOf<JoinSourceState>
}

/** Type that the first argument of a join is checked against when it does not have exactly one known key, naming the reason. */
export interface NotOneSource {
  readonly "a join takes an object of one source under a required string literal key, such as { form: db.form }; call it again for another source": never
}

/** Keys of every branch of `J`, whereas `keyof` of a union gives only those that all its branches have. */
type KeysOfEach<J> = J extends unknown ? keyof J : never

/** Tells whether `K` is one string literal: neither no key, nor a union of several, nor the key of an index signature, nor a number or a symbol. */
type IsOneName<K extends PropertyKey> = [K] extends [never]
  ? false
  : [K] extends [string]
    ? true extends IsUnion<K> | IsIndexKey<K>
      ? false
      : true
    : false

/** Check of `J`, the first argument of a join, which rejects no source, several sources, also in branches of a union, and a key that is optional or not a string literal. */
export type JoinSourceCheck<J> =
  // `{}` alone does not tell an optional key that names a member of `Object`, such as `toString`.
  {} extends J
    ? NotOneSource
    : [J] extends [Required<J>]
      ? IsOneName<KeysOfEach<J>> extends true
        ? unknown
        : NotOneSource
      : NotOneSource

// `& {}` drops the alias, so that the declaration of a query with joins names the tables rather than the whole queries of their sources.
/** Tables that `J`, the first argument of a join, names. */
export type JoinedTables<J extends JoinSource<J>> = {
  readonly [N in keyof J]: StateOf<J[N]>["table"]
} & {}

/** Relations whose records the queries of `J`, the first argument of a join, select, such as in the query of `from`. */
export type JoinedUses<J extends JoinSource<J>> = StateOf<J[keyof J]>["uses"]

/** References to the columns of each source name in `Tables` after `join`. */
export type InnerRefs<Tables extends Readonly<Record<string, AnyRowSource>>> = {
  readonly [N in keyof Tables]: ColumnRefs<Tables[N]>
}

/** References to the columns of each source name in `Tables` after `leftJoin`; each column is `NULL` without a match. */
export type LeftRefs<Tables extends Readonly<Record<string, AnyRowSource>>> = {
  readonly [N in keyof Tables]: {
    readonly [K in keyof Tables[N]["columns"]]: NullableExpression<
      ColumnTypesOf<Tables[N]["columns"][K]["type"]>["aggregate"]
    >
  }
}

// A column of a row without a match has the types of an aggregate of the column without rows: those of its values or `NULL`.
/** Expression of the types `Types` of an aggregate of a column. */
export type NullableExpression<
  Types extends {
    readonly output: unknown
    readonly input: unknown
    readonly operators: OperatorDefinitions
    readonly mapping: unknown
  },
> = Expression<Types["output"], Types["operators"], Types["input"], Types["mapping"]>

// A class rather than an interface, so that a spread of the references leaves `$joined` out, as for `ThroughRefs`; see `contributing/decisions/queries/joins.md`.
/** What a join adds to the references of the callbacks of a query: `Refs`, the columns of the source by its name, as `$joined`. */
export declare class JoinedRefs<Refs> {
  /** Columns of the joined sources by the names of the sources. */
  get $joined(): Refs
}

// An intersection with the whole context, so that it keeps the references of earlier joins and `$through`, and the mark of the callback of a helper.
/** State `S` of a query after a join that gives its callbacks `Refs` as `$joined`, and whose source selects records of relations `U`. */
export type JoinedState<
  S extends SelectQueryState,
  Refs,
  U extends UsedRelation = never,
> = ChangeState<
  S,
  { schema: S["schema"] & { readonly refs: JoinedRefs<Refs> }; uses: S["uses"] | U }
>

/** Condition of a join: a Boolean expression or a query of one Boolean value, such as of `exists`. */
export type JoinCondition = Predicate | PredicateQuery

/**
 * Condition of a join of a query of state `S`, or a callback that returns one and receives the columns and the relations of the table of the query, and the columns of the joined sources.
 *
 * TypeScript resolves it with what it has inferred for `S` before it checks the callback, as `QueryWhereFilter` describes.
 */
export type QueryJoinCondition<S extends SelectQueryState> = [S] extends [unknown]
  ? | JoinCondition
    // An intersection rather than one alias of both, as for the callback of `select`.
    | ((columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => JoinCondition)
  : never

/** Condition of a join as the runtime takes it. */
export type AnyJoinCondition = JoinCondition | ((columns: never) => JoinCondition)

/** A join added to a query: the node of the join, and the context of the callbacks of the query after it. */
interface AddedJoin {
  readonly join: QueryJoinNode
  readonly context: QueryContext
}

/**
 * Creates the join that `method` adds to the query of `node` and `context`: `sources` names the joined query, and `on` gives the condition.
 *
 * The source is a new occurrence of its table, so that a query can join one query of a table twice, and its default scope is a part of the condition, so that a left join keeps a row whose only match the scope filters out.
 * It rejects a query of one row, whose rows a join could multiply, an object without exactly one source, a source other than a query without clauses of a table or of the rows of another query, a name that the query already joins a source by, and a condition with an object of column values, whose keys could name both the relations of the query and the joined sources.
 */
export function createJoin(
  method: "join" | "leftJoin",
  node: QueryNode,
  context: QueryContext,
  sources: JoinSource,
  on: AnyJoinCondition,
): AddedJoin {
  if (node.rows !== "many") {
    throw new Error(`${method} applies only to a query of many rows; call it before take or find`)
  }
  const { name, query } = readSource(method, sources)
  const { joined } = context
  if (joined !== undefined && name in joined) {
    throw new Error(`The query already joins a source named "${name}"; give this one another name`)
  }
  const { table } = query
  const type = method === "join" ? "inner" : "left"
  const source: TableSourceNode = Object.freeze(
    type === "left" ? { kind: "table", table, nullable: true } : { kind: "table", table },
  )
  // Without a prototype, a name such as `toString` or `__proto__` is only a name.
  const sourcesByName = Object.create(null) as Record<string, TableSourceNode>
  for (const key in joined) {
    sourcesByName[key] = joined[key]!
  }
  sourcesByName[name] = source
  const joinedContext: QueryContext = Object.freeze({
    relations: context.relations,
    startRelated: context.startRelated,
    through: context.through,
    joined: Object.freeze(sourcesByName),
  })
  const condition = toJoinCondition(method, on, node.from, joinedContext)
  // The scope of the source query names its own occurrence of the table.
  const scope = query.node.filters.scope === undefined ? undefined : createTableScope(source)
  return {
    join: Object.freeze({
      type,
      source,
      on: scope === undefined ? condition : combineNodes("and", [condition, scope]),
      db: query.db,
    }),
    context: joinedContext,
  }
}

/** Reads the name and the query of the single source in `sources`, the first argument of `method`. */
function readSource(method: string, sources: JoinSource): { name: string; query: AnySelectQuery } {
  const names =
    typeof sources === "object" && sources !== null && !isOperandSource(sources)
      ? Object.keys(sources)
      : []
  if (names.length !== 1) {
    throw new TypeError(
      `${method} takes an object of one source under its name, such as { form: db.form }; call it again for another source`,
    )
  }
  const name = names[0]!
  const query = sources[name]!
  checkSelectQuery(query, `${method} of source "${name}"`)
  if (!hasNoClauses(query.node)) {
    throw new TypeError(
      `${method} takes a table without conditions, such as db.form, as source "${name}"; put the conditions in the second argument, or select the fields of the query and pass it to from, such as { ${name}: from(query.select("id")) }`,
    )
  }
  return { name, query }
}

/** Creates the node of the condition `on` of `method`; a callback receives the references of `source` and `context`. */
function toJoinCondition(
  method: string,
  on: AnyJoinCondition,
  source: TableSourceNode,
  context: QueryContext,
): ExpressionNode {
  const condition: unknown =
    typeof on === "function"
      ? (on as (refs: unknown) => unknown)(createSelectionRefs(source, context))
      : on
  const node = isOperandSource(condition) ? condition[operandNode]() : undefined
  if (node === undefined || holdsValues(node)) {
    throw new TypeError(
      `The condition of ${method} must be a Boolean expression or a query of one Boolean value; match the columns of a source with matches, such as matches(field.$joined.form, { published: true })`,
    )
  }
  return node
}

/** Tells whether `node` holds an object of column values, such as in `and`, which only `where` and `having` resolve. */
function holdsValues(node: ExpressionNode): boolean {
  let found = false
  visitNodes(node, child => {
    found ||= child.kind === "values"
    return found
  })
  return found
}
