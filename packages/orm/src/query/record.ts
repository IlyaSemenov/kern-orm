// Queries of `$select`: one record of the values of expressions and of fixed fields and the results of independent queries, in one statement without a source.

import type { SqlStatement } from "kern-db"
import { createComment } from "kern-db/builder"

import type { CompileOptions } from "../compiler/postgres/compile"
import type { AnyDb } from "../execution/db"
import { operandNode } from "../expression/expression"
import type { UsedRelation } from "../schema/relation"

import type {
  QueryBinding,
  QueryCatch,
  QueryDb,
  QueryFinally,
  QueryRecover,
  QueryThen,
  ToSQLArgs,
} from "./binding"
import {
  compileToSQL,
  executeOnAwait,
  getQueryCatch,
  getQueryFinally,
  getQueryRecover,
} from "./binding"
import type { RecordQueryNode, SelectedNode } from "./node"
import { addSelection } from "./projections"
import type { MergeSelection, Selection, SelectionResult, SelectionUses } from "./selection"
import type { EmptyRecord, QueryState, queryState } from "./state"

/** State of a query of `$select` in types: one record `R`, whose nested queries select records of relations `U`. */
export interface RecordQueryState<
  R = unknown,
  U extends UsedRelation = UsedRelation,
> extends QueryState {
  readonly result: R
  readonly rows: "one"
  readonly value: false
  readonly uses: U
}

/** State of the query of `$select` of `Sel`: the record of the values of its expressions and of its fixed fields and the results of its queries. */
export type SelectionState<Sel extends Selection> = RecordQueryState<
  MergeSelection<EmptyRecord, SelectionResult<Sel>>,
  SelectionUses<Sel>
>

// Like `SelectQuery`, it is covariant in its state and its binding, so that a `Db` executes it whatever its record.
/**
 * Immutable query of `$select` of state `S`, unbound or bound to a `Db`: one record whose fields are the values of expressions and of fixed fields and the results of independent queries, selected in one statement.
 *
 * An unbound query is not thenable, so it can be returned from async functions; it is compiled with `toSQL` or executed by a `Db`.
 * A bound query executes on its `Db` when awaited.
 */
export class RecordQuery<
  out S extends RecordQueryState,
  out Binding extends QueryBinding = "unbound",
> {
  declare readonly [queryState]: S
  /** `Db` that executes the query when it is awaited; `undefined` for an unbound query. */
  readonly db: QueryDb<Binding>
  /** Executes a bound query on its `Db`; `undefined` for an unbound query, so that it is not thenable. */
  // oxlint-disable-next-line unicorn/no-thenable -- awaiting a bound query executes it; unbound queries are not thenable
  readonly then: QueryThen<S, Binding>

  constructor(
    readonly node: RecordQueryNode,
    db?: AnyDb,
  ) {
    this.db = db as QueryDb<Binding>
    // oxlint-disable-next-line unicorn/no-thenable -- only a bound query gets a function
    this.then = (db === undefined ? undefined : executeOnAwait) as QueryThen<S, Binding>
    Object.freeze(this)
  }

  /**
   * Starts the SQL of the statement of the query with `label` in a block comment, such as to find the statement in `pg_stat_activity` and in the log of PostgreSQL.
   *
   * A later call replaces the label, and `comment(null)` removes it.
   * It rejects a label that contains the start or the end of a block comment, or a NUL character.
   */
  comment<Q extends AnyRecordQuery>(this: Q, label: string | null): Q
  comment(label: string | null): unknown {
    return new RecordQuery(
      Object.freeze({ ...this.node, comment: createComment(label) }),
      this.db as AnyDb | undefined,
    )
  }

  /** Function that executes a bound query on its `Db`, as awaiting it does, and handles its rejection, as `catch` of a Promise does; `undefined` for an unbound query. */
  // An accessor of the class rather than a member that the constructor assigns, as it assigns `then`, so that deriving a query does not assign it.
  get catch(): QueryCatch<S, Binding> {
    return getQueryCatch(this)
  }

  /**
   * Function that executes a bound query on its `Db`, as awaiting it does, and resolves to the result of its callback when the statement fails with a `QueryError` that its check accepts; `undefined` for an unbound query.
   *
   * In a transaction, the statement runs in a nested transaction, so that the transaction continues after its error, and the check and the callback run after its rollback.
   * A lost connection, a serialization failure, a deadlock, and an error of the result reject without the check.
   */
  get recover(): QueryRecover<S, Binding> {
    return getQueryRecover(this)
  }

  /** Function that executes a bound query on its `Db`, as awaiting it does, and calls its callback once the query resolves or rejects, as `finally` of a Promise does; `undefined` for an unbound query. */
  get finally(): QueryFinally<S, Binding> {
    return getQueryFinally(this)
  }

  /**
   * Compiles the query into SQL text and parameters; `schemaName` qualifies the tables whose declarations name no PostgreSQL schema, and the enums whose names have none.
   *
   * A query bound to a `Db` compiles as the `Db` executes it, with the PostgreSQL schema of the `Db`, and rejects options.
   */
  toSQL(...args: ToSQLArgs<Binding>): SqlStatement
  toSQL(options?: CompileOptions): SqlStatement {
    return compileToSQL(this, options)
  }

  /** Rejects the query as an operand of an expression, which takes a query of one value of a table. */
  [operandNode](): never {
    throw new TypeError(
      "An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of $select",
    )
  }
}

/** Query of `$select` of any state and binding. */
// oxlint-disable-next-line typescript/no-explicit-any -- any query of `$select` regardless of its record
export type AnyRecordQuery = RecordQuery<any, QueryBinding>

/**
 * Starts the query of `$select` of `selection`, an object of expressions, queries, and fixed fields by key, bound to `db` when given.
 *
 * It reads the keys and values of `selection` when it is called.
 */
export function startRecordQuery<S extends RecordQueryState, Binding extends QueryBinding>(
  selection: Selection,
  db?: AnyDb,
): RecordQuery<S, Binding> {
  const projections: SelectedNode[] = []
  addSelection(projections, selection)
  return new RecordQuery(Object.freeze({ kind: "record", projections, comment: undefined }), db)
}
