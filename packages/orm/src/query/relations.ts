// Queries of relations: the runtime contexts of the tables of a schema, whose references in the callbacks of queries start the correlated queries of their relations.

import { combineNodes } from "../ast/boolean"
import type { ExpressionNode, TableSourceNode } from "../ast/nodes"
import { createNode, createNullTestNode, noJoins } from "../ast/nodes"
import type { AnyExpression } from "../expression/expression"
import { toNode } from "../expression/expression"
import type { RelationConstant, RelationDefinition, SchemaRelations } from "../schema/relation"

import type { QueryContext } from "./column-refs"
import { noContext } from "./column-refs"
import type { QueryJoinNode } from "./node"
import { createQueryNode } from "./node"
import type { AnySelectQuery } from "./select"
import { SelectQuery } from "./select"
import { createTableScope } from "./table-scope"

/** Creates the contexts of the queries of the tables under `keys` in a schema of relations `relations`, by table key. */
export function createQueryContexts(
  keys: readonly string[],
  relations: SchemaRelations,
): Readonly<Record<string, QueryContext>> {
  const contexts: Record<string, QueryContext> = Object.create(null)
  for (const key of keys) {
    const named = relations[key]
    if (named === undefined) {
      contexts[key] = noContext
      continue
    }
    // Without a prototype, a relation named as a member of `Object`, such as `__proto__`, stays an own property.
    const getters: PropertyDescriptorMap = Object.create(null)
    for (const name of Object.keys(named)) {
      const definition = named[name] as RelationDefinition
      getters[name] = Object.freeze({
        get(this: ParentRefs) {
          return startRelated(definition, contexts, column => toNode(this[column]!))
        },
        enumerable: true,
      })
    }
    contexts[key] = Object.freeze({
      relations: Object.freeze(getters),
      startRelated(source: TableSourceNode, name: string) {
        if (!Object.hasOwn(named, name)) {
          return undefined
        }
        return startRelated(named[name] as RelationDefinition, contexts, column =>
          createNode({ kind: "column", source, key: column }),
        )
      },
      through: undefined,
      joined: undefined,
    })
  }
  return Object.freeze(contexts)
}

/** References of the callback of a query whose relation a getter starts, with the columns of the source of the parent row by key. */
type ParentRefs = Readonly<Record<string, AnyExpression>>

/**
 * Starts the query of the records of relation `definition` of a row, in the context of the target table among `contexts`.
 *
 * The relation filter compares the key columns of the target, or of the table that the relation goes through, with the nodes that `readKey` gives for those of the row, and columns of the target with the constants of the relation, which no method of the query removes.
 * A relation through a table joins it to the target, so the query has a record once for each row of the table that relates it, and its number of rows agrees with `count`; see `contributing/decisions/schemas/many-to-many-relations.md`.
 */
function startRelated(
  definition: RelationDefinition,
  contexts: Readonly<Record<string, QueryContext>>,
  readKey: (key: string) => ExpressionNode,
): AnySelectQuery {
  const { target, targetKey, from, through, to, constants, throughConstants } = definition
  const source: TableSourceNode = Object.freeze({ kind: "table", table: target })
  let relation: ExpressionNode
  let joins: readonly QueryJoinNode[] = noJoins
  // The target is a table of the schema, so it has a context once all contexts are created.
  let context = contexts[targetKey]!
  if (through === undefined) {
    relation = compareKeys(source, to, from, readKey)
  } else {
    const joined: TableSourceNode = Object.freeze({ kind: "table", table: through.table })
    relation = compareKeys(joined, through.from, from, readKey)
    const keys = compareKeys(joined, through.to, to, key =>
      createNode({ kind: "column", source, key }),
    )
    // In `ON`, apart from the filters of the query, so that `includeDeleted` of the query keeps it.
    const scope = createTableScope(joined)
    const matched = addConstants(keys, joined, throughConstants)
    const on = scope === undefined ? matched : combineNodes("and", [matched, scope])
    joins = [Object.freeze({ type: "inner", source: joined, on, db: undefined, lateral: false })]
    context = Object.freeze({
      relations: context.relations,
      startRelated: context.startRelated,
      through: joined,
      joined: undefined,
    })
  }
  relation = addConstants(relation, source, constants)
  return new SelectQuery(target, createQueryNode(source, definition, relation, joins), context)
}

/**
 * Creates the condition that columns `keys` of `source` equal, in order, the nodes that `readOther` gives for `otherKeys`, the columns of another source.
 *
 * It compares them with SQL `=` directly rather than with the `eq` operators of their types, which a custom type can replace.
 */
function compareKeys(
  source: TableSourceNode,
  keys: readonly string[],
  otherKeys: readonly string[],
  readOther: (key: string) => ExpressionNode,
): ExpressionNode {
  const conditions: ExpressionNode[] = []
  for (let index = 0; index < keys.length; index++) {
    conditions.push(
      createNode({
        kind: "comparison",
        operator: "=",
        left: createNode({ kind: "column", source, key: keys[index]! }),
        right: readOther(otherKeys[index]!),
      }),
    )
  }
  return combineNodes("and", conditions)
}

/**
 * Adds to `condition` that columns of `source` equal `constants` of a relation, by SQL `=` as `compareKeys` does, or are `NULL`.
 *
 * The test of `NULL` is written with `DISTINCT`, since `IS NULL` also holds for a composite value whose fields are all `NULL`; see `contributing/decisions/schemas/conditions-of-relations.md`.
 */
function addConstants(
  condition: ExpressionNode,
  source: TableSourceNode,
  constants: readonly RelationConstant[],
): ExpressionNode {
  if (constants.length === 0) {
    return condition
  }
  const conditions = [condition]
  for (const { key, value } of constants) {
    const column = createNode({ kind: "column", source, key })
    conditions.push(
      value === undefined
        ? createNullTestNode(column, "IS NOT DISTINCT FROM NULL")
        : createNode({ kind: "comparison", operator: "=", left: column, right: value }),
    )
  }
  return combineNodes("and", conditions)
}
