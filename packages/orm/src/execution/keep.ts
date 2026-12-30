// Execution of inserts that keep the existing row, using SQL supported by the configured PostgreSQL version.

import type { Database, DriverResult } from "kern-db"
import { QueryError } from "kern-db"

import { combineNodes } from "../ast/boolean"
import type { ExpressionNode, InsertNode, StatementNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { CompiledQuery } from "../compiler/postgres/compile"
import { castComparedNode } from "../expression/expression"
import type { MutationNode, QueryNode, RecordQueryNode, SelectedNode } from "../query/node"
import { createQueryNode } from "../query/node"
import { requireColumn } from "../table/table"

/** Oldest major version of PostgreSQL that has `ON CONFLICT DO SELECT`. */
const doSelectVersion = 19

/** Insert whose action of `ON CONFLICT` keeps the existing row, such as of `upsert` without values. */
export type KeepInsertNode = InsertNode<SelectedNode> & {
  readonly conflict: { readonly action: { readonly kind: "keep" } }
  readonly comment: string | undefined
}

/** Prepared execution of an insert that keeps the existing row. */
export interface KeepInsertRun {
  /** Statement of the insert, whose plan decodes the result of `execute`. */
  readonly compiled: CompiledQuery
  /** Whether `execute` runs several statements, which need a transaction to be undone together. */
  readonly needsTransaction: boolean
  /** Runs the statements and gives the raw result of the one that found the rows, or a result without rows. */
  readonly execute: () => Promise<DriverResult>
}

/** Tells whether `node` is an insert that keeps the existing row. */
export function isKeepInsert(
  node: QueryNode | RecordQueryNode | MutationNode,
): node is KeepInsertNode {
  return node.kind === "insert" && node.conflict?.action.kind === "keep"
}

/**
 * Prepares the execution of `node` on `database`, compiling every statement before any of them runs: `DO SELECT`, or, when `postgresVersion` of the database is older than PostgreSQL 19, an insert with `DO NOTHING` and a select of the existing row.
 *
 * It rejects an insert that the two statements cannot run, as `createExistingQuery` tells.
 */
export function prepareKeepInsert(
  node: KeepInsertNode,
  database: Database,
  lower: (node: MutationNode | QueryNode) => StatementNode,
  compile: (statement: StatementNode) => CompiledQuery,
): KeepInsertRun {
  // Lowered once, since it calls the functions of the defaults of kern-orm.
  const statement = lower(node) as InsertNode
  // Negated, so that it also holds for a database of a copy of kern-db before 1.2, which has no `postgresVersion`.
  if (!(database.postgresVersion < doSelectVersion)) {
    const compiled = compile(statement)
    return {
      compiled,
      needsTransaction: false,
      execute: async () => {
        try {
          return await database.execute(compiled)
        } catch (error) {
          throw explainDoSelectError(error, compiled.text)
        }
      },
    }
  }
  // contributing/decisions/mutations/upsert-without-values.md
  const select = lower(createExistingQuery(node, statement))
  const compiled = compile(
    Object.freeze({
      ...statement,
      conflict: Object.freeze({
        target: node.conflict.target,
        action: Object.freeze({ kind: "skip" }),
      }),
    }),
  )
  const existing = compile(select)
  return {
    compiled,
    needsTransaction: true,
    // The select is a statement of its own, so that in read committed its snapshot has the row of a transaction that the insert waited for.
    execute: async () => {
      const inserted = await database.execute(compiled)
      return inserted.count > 0 ? inserted : database.execute(existing)
    },
  }
}

/**
 * Creates a query that selects the returned fields of `node` from the existing row, using the key values of the lowered insert.
 *
 * It rejects a value of the key other than a parameter, since the query could find another row by a value that it computes again.
 */
function createExistingQuery(node: KeepInsertNode, { columns, values }: InsertNode): QueryNode {
  const { target, conflict, returning, rows, value, comment } = node
  const filters: ExpressionNode[] = []
  if (conflict.target !== "singleton") {
    for (const key of conflict.target) {
      const given = values[0]![columns.indexOf(key)]
      if (given === undefined || !isParameter(given)) {
        throw new Error(
          `Keeping an existing record requires PostgreSQL ${doSelectVersion}, unless the insert gives a plain value for each column of its key, not a query, an expression, or a default of the database for "${key}"`,
        )
      }
      filters.push(
        createNode({
          kind: "comparison",
          operator: "=",
          left: createNode({ kind: "column", source: target, key }),
          // The column of an insert types its value, whereas a comparison casts one of a composite type.
          right: castComparedNode(given, requireColumn(target.table, key).type),
        }),
      )
    }
  }
  return Object.freeze({
    ...createQueryNode(target),
    projections: returning ?? [],
    filters: Object.freeze({
      scope: conflict.action.where,
      user: combineNodes("and", filters),
    }),
    rows,
    value,
    comment,
  })
}

/** Tells whether `node` is a parameter, also with a cast of its value, such as of `param` of a type. */
function isParameter(node: ExpressionNode): boolean {
  return node.kind === "param" || (node.kind === "cast" && node.operand.kind === "param")
}

/**
 * Returns `error` of the statement `text` with the version of PostgreSQL that the statement requires when it is the syntax error of an older server at `SELECT` of `DO SELECT`, or `error` itself for any other error.
 *
 * It tells the error by the position in the error of the client, since the language of the server translates the message, and SQL text of the application can have syntax errors of its own.
 */
function explainDoSelectError(error: unknown, text: string): unknown {
  if (!(error instanceof QueryError) || error.code !== "42601") {
    return error
  }
  const position = Number((error.cause as { position?: unknown } | null | undefined)?.position)
  // PostgreSQL counts characters from 1, where JavaScript counts UTF-16 units.
  const characters = Array.from(text)
  if (characters.slice(position - 4, position + 5).join("") !== "DO SELECT") {
    return error
  }
  return new QueryError(
    `${error.message}; keeping an existing record in one statement requires PostgreSQL ${doSelectVersion}, so state the version of an older server in postgresVersion of createDatabase`,
    { code: error.code, constraint: error.constraint, cause: error.cause },
  )
}
