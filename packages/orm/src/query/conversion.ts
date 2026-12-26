// Conversions of results: `map` and `transform` of a query, whose result code converts after decoding, with the SQL of that query.

import type { SqlStatement, SynchronousResult } from "kern-db"
import { createComment, rejectThenable } from "kern-db/builder"

import type { CompileOptions } from "../compiler/postgres/compile"
import type { AnyDb } from "../execution/db"
import { operandNode } from "../expression/expression"
import type { ResultConversion, RowConversion } from "../result/result"
import type { UsedRelation } from "../schema/relation"
import type { AnyRowSource } from "../table/table"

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
import type { QueryNode } from "./node"
import type { QueryResult } from "./rows"
import type { QueryState, queryState, SelectQueryState } from "./state"

/** State of a query of `transform` of a table in types: over table `T`, whose whole result is `R`, selecting records of relations `U`. */
export interface TransformedQueryState<
  T extends AnyRowSource = AnyRowSource,
  R = unknown,
  U extends UsedRelation = UsedRelation,
> extends QueryState {
  readonly table: T
  readonly result: R
  readonly rows: "one"
  readonly value: "transformed"
  readonly uses: U
}

/** Key that distinguishes a query of `transform` from a select query in types. */
declare const transformed: unique symbol

/**
 * Immutable query of a table of state `S` whose whole result `transform` converts after decoding, unbound or bound to a `Db`.
 *
 * It executes and nests in a selection as the query it comes from, with the same SQL, so it has only `transform`, which converts the result further, and `comment`, which leaves the result as it is: another method would change what the callback receives, and an expression does not take it, since SQL does not see the conversion.
 * An unbound query is not thenable, so it can be returned from async functions; it is compiled with `toSQL` or executed by a `Db`.
 * A bound query executes on its `Db` when awaited.
 */
// Like `SelectQuery`, it is covariant in its state and its binding, so that a `Db` executes it whatever its state.
export class TransformedQuery<
  out S extends TransformedQueryState,
  out Binding extends QueryBinding = "unbound",
> {
  declare readonly [queryState]: S
  /** Marks a query of `transform`, for types only, so that TypeScript rejects a query of a table as one by this member, without comparing their states. */
  declare readonly [transformed]: true
  /** `Db` that executes the query when it is awaited; `undefined` for an unbound query. */
  readonly db: QueryDb<Binding>
  /** Executes a bound query on its `Db`; `undefined` for an unbound query, so that it is not thenable. */
  // oxlint-disable-next-line unicorn/no-thenable -- awaiting a bound query executes it; unbound queries are not thenable
  readonly then: QueryThen<S, Binding>

  constructor(
    readonly node: QueryNode,
    db?: AnyDb,
  ) {
    this.db = db as QueryDb<Binding>
    // oxlint-disable-next-line unicorn/no-thenable -- only a bound query gets a function
    this.then = (db === undefined ? undefined : executeOnAwait) as QueryThen<S, Binding>
    Object.freeze(this)
  }

  /** Converts the whole result further, after the earlier conversions; see `transform` of a query of a table. */
  transform<S extends TransformedQueryState, Binding extends QueryBinding, R>(
    this: TransformedQuery<S, Binding>,
    callback: (result: QueryResult<S>) => R & SynchronousResult<R>,
  ): TransformedQueryOf<S, R, Binding>
  transform(callback: (result: unknown) => unknown): unknown {
    return transformQuery(this.node, this.db as AnyDb | undefined, callback)
  }

  /**
   * Starts the SQL of the statement of the query with `label` in a block comment, such as to find the statement in `pg_stat_activity` and in the log of PostgreSQL.
   *
   * It replaces an earlier comment of the query, and `null` removes it; the queries of `transform` derived from it keep it.
   * Only the query that runs the statement writes its comment: the query nested in a selection leaves its comment out.
   * It rejects a label that contains the start or the end of a block comment, or a NUL character.
   */
  comment<Q extends AnyTransformedQuery>(this: Q, label: string | null): Q
  comment(label: string | null): unknown {
    return new TransformedQuery(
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

  /** Rejects the query as an operand of an expression, whose value SQL reads without its conversion. */
  [operandNode](): never {
    throw new TypeError(
      "An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of transform",
    )
  }
}

/** Query that `transform` returns for a query of state `S` and binding `Binding`, with the result `R`. */
export type TransformedQueryOf<
  S extends SelectQueryState | TransformedQueryState,
  R,
  Binding extends QueryBinding = "unbound",
> = TransformedQuery<TransformedQueryState<S["table"], R, S["uses"]>, Binding>

/** Query of `transform` of a table of any state and binding. */
// oxlint-disable-next-line typescript/no-explicit-any -- any such query regardless of its result
export type AnyTransformedQuery = TransformedQuery<any, QueryBinding>

/** Creates the query of `transform` of `node`, a query of a table bound to `db` when given, whose whole result `callback` converts after the earlier conversions. */
export function transformQuery(
  node: QueryNode,
  db: AnyDb | undefined,
  callback: (result: unknown) => unknown,
): AnyTransformedQuery {
  return new TransformedQuery(
    Object.freeze({
      ...node,
      conversion: addTransform(node.conversion, callback),
      foundKey: undefined,
    }),
    db,
  )
}

/**
 * Appends `callback` of `map`, which converts each row, to `conversion` of a query.
 *
 * It rejects a conversion of `transform`, whose result has no rows to convert.
 */
export function addMap(
  conversion: ResultConversion | undefined,
  callback: RowConversion,
): ResultConversion {
  if (conversion?.transform !== undefined) {
    throw new Error("map cannot be used after transform; convert the rows in its callback instead")
  }
  checkCallback(callback, "map")
  const message = describeThenable("map")
  const map: RowConversion = (row, index, rows) => {
    const result = callback(row, index, rows)
    rejectThenable(result, message)
    return result
  }
  return Object.freeze({
    maps: Object.freeze(conversion?.maps === undefined ? [map] : [...conversion.maps, map]),
    transform: undefined,
  })
}

/** Appends `callback` of `transform`, which converts the whole result, to `conversion` of a query. */
export function addTransform(
  conversion: ResultConversion | undefined,
  callback: (result: unknown) => unknown,
): ResultConversion {
  checkCallback(callback, "transform")
  const message = describeThenable("transform")
  const previous = conversion?.transform
  return Object.freeze({
    attach: conversion?.attach,
    maps: conversion?.maps,
    transform: (value: unknown) => {
      const result = callback(previous === undefined ? value : previous(value))
      rejectThenable(result, message)
      return result
    },
  })
}

/** Rejects a `callback` of `method` that is not a function when `method` is called, since decoding calls it long after, where its error would read as a failure of a row. */
function checkCallback(callback: unknown, method: string): void {
  if (typeof callback !== "function") {
    throw new TypeError(`${method} takes a callback`)
  }
}

/** Returns the message that rejects a Promise or another thenable returned by the callback of `method`: `SynchronousResult` rejects it in types, and a callback may still return one through `any`. */
function describeThenable(method: string): string {
  return `The callback of ${method} must return its result synchronously, not a Promise or a query`
}
