// Mutations of a table: inserts, updates, and deletes, which return the number of the rows they change or the fields of those rows.

import type { SqlStatement, SynchronousResult } from "kern-db"
import type { OneValueRows, ResultRows, ValueRows } from "kern-db/builder"
import { createComment, toValueRows } from "kern-db/builder"

import type {
  AssignmentNode,
  ConflictActionNode,
  ConflictNode,
  ExpressionNode,
  InsertNode,
  TableSourceNode,
} from "../ast/nodes"
import { createNode } from "../ast/nodes"
import type { CompileOptions } from "../compiler/postgres/compile"
import type { AnyDb } from "../execution/db"
import { operandNode, toExpression, toValueNode } from "../expression/expression"
import type { OperandValue } from "../expression/operators/comparison"
import type { RowConversion } from "../result/result"
import type { SchemaContext, UsedRelation } from "../schema/relation"
import { getColumnName } from "../table/column"
import type {
  AnyRowSource,
  AnyTable,
  ReadableKey,
  ReadableRecord,
  Selectable,
} from "../table/table"
import { findKey, isScopedKey, requireColumn } from "../table/table"
import type { TypeOutput } from "../type/type"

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
import type { ColumnRefs, QueryContext, RelationRefs } from "./column-refs"
import { addMap, addTransform } from "./conversion"
import type { KeyCheck } from "./find"
import { toConflictTarget } from "./find"
import type { Helper, HelperEffect, HelperError, ReadsContext } from "./helper"
import type { MutationNode, QueryNode, SelectedNode } from "./node"
import { isTableQuery } from "./node"
import type { OperandUses, TypedOperand, UpdateUses } from "./operand"
import { mergeProjections, projectValue } from "./projections"
import type { QueryResult } from "./rows"
import { checkConflictScope } from "./scoped-key"
import type { AnySelectQuery } from "./select"
import { requireDerived } from "./select"
import type {
  AmbiguousSelection,
  AppliedResult,
  ExtendedRow,
  FieldsByName,
  ListedKeys,
  MergeSelection,
  RecordFromSelectionKeys,
  ScalarColumnType,
  Selection,
  SelectionKeys,
  SelectionResult,
  SelectionUses,
} from "./selection"
import type { EmptyRecord, QueryState, queryState } from "./state"
import { addTableScope } from "./table-scope"
import type { ConflictUpdateSet, UpdateValues } from "./values"
import { toAssignments, toInsertRows } from "./values"

/**
 * State in types of a query that inserts, updates, or deletes rows: its table and the relations of its schema, the rows mode of the rows it changes, and its result, which is their number until a selection returns their fields or `transform` converts it.
 *
 * Methods change only their own parts of the state.
 */
export interface MutationQueryState extends QueryState {
  readonly table: AnyTable
  readonly schema: SchemaContext
  /** Rows mode of the rows that the query changes, which `select`, `get`, and `pluck` return. */
  readonly changed: ResultRows
  /** Whether the query resolves to something other than the number of the rows it changes: their fields or what `transform` makes of that number. */
  readonly returning: boolean
}

/** State of a query that inserts, updates, or deletes rows of table `T` with schema context `C` in rows mode `Rows` and returns their number, whose values select records of relations `U`. */
export interface InitialMutationState<
  T extends AnyTable,
  C extends SchemaContext,
  Rows extends ResultRows,
  U extends UsedRelation = never,
> extends MutationQueryState {
  readonly table: T
  readonly schema: C
  readonly changed: Rows
  readonly returning: false
  readonly result: number
  readonly rows: "one"
  readonly value: true
  readonly uses: U
}

/** State of an insert of `insert` or `insertMany` of table `T` with schema context `C` in rows mode `Rows`, before any other method. */
export interface InitialInsertState<
  T extends AnyTable,
  C extends SchemaContext,
  Rows extends ResultRows,
> extends InitialMutationState<T, C, Rows> {
  readonly insert: true
}

/** State of an insert that no method has changed since `insert` or `insertMany`, which `onConflict` applies to. */
export interface InsertMutationState extends MutationQueryState {
  // Outside of `MutationQueryState`, so that every change of the state by `ChangeMutationState` drops it, and other mutations do not carry it.
  readonly insert: true
}

/** Rows mode of the rows that an insert of rows mode `Rows` changes when it skips the rows that conflict: a missing row of an insert of one record. */
type SkippedRows<Rows extends ResultRows> = Rows extends "one" ? "optional" : Rows

// Apart from `ChangeState` of `select.ts`, so that changes of a select query cost no more and its methods take a union of queries that differ by their fields.
/** State `S` of a mutation with the parts of `Changes` replaced. */
type ChangeMutationState<
  S extends MutationQueryState,
  Changes extends Partial<MutationQueryState>,
> = {
  readonly [K in keyof MutationQueryState]: K extends keyof Changes ? Changes[K] : S[K]
} & {}

/** State of a mutation that returns the number of the rows it changes or their records, which `select` applies to. */
type RecordMutationState = MutationQueryState &
  ({ readonly returning: false } | { readonly value: false })

/** State of a mutation that `map` and `transform` do not convert, which `pluck` applies to. */
type UnconvertedMutationState = MutationQueryState & { readonly value: boolean }

/** State of a mutation of one row that `map` and `transform` do not convert, which `get` applies to. */
type OneRowMutationState = UnconvertedMutationState & {
  readonly changed: "one" | "nullable" | "optional"
}

/** State of a mutation that returns the fields of the rows it changes, which `map` applies to unless `transform` converts it; the number of the rows has no rows to convert. */
type ReturningMutationState = MutationQueryState & {
  readonly returning: true
  readonly value: boolean | "mapped"
}

/** Constraint that rejects a helper whose effect a mutation cannot apply. */
interface NotMutationEffect {
  readonly returning: HelperError<"A helper of a mutation can only select fields and map them">
}

// `unknown` extends only the `joined` part of a helper that joins no source in some branch.
/** Constraint of a mutation that accepts a helper of table `T` of effect `E`, whose callback reads the relations of its schema context from the mutation. */
type HelperMutationInput<T extends AnyTable, E extends HelperEffect> = MutationQueryState & {
  readonly table: T
  readonly schema: ReadsContext<E>
} & ([E["guaranteed"], E["rows"], E["value"], unknown] extends [
    true,
    "many",
    false | "mapped",
    E["joined"],
  ]
    ? [E extends HelperEffect ? keyof E["fields"] : never, E["value"]] extends [never, false]
      ? unknown
      : RecordMutationState
    : NotMutationEffect)

/** State of a mutation of state `S` after a helper of effect `E`: the rows that `map` gives, or the records with the fields that it selects. */
type HelperMutationState<
  S extends MutationQueryState,
  E extends HelperEffect,
> = E["value"] extends "mapped"
  ? ChangeMutationState<
      S,
      {
        result:
          | AppliedResult<E["output"], ReturnedRecord<S>>
          | ExtendedRow<ReturnedRecord<S>, E["extension"]>
        rows: S["changed"]
        value: "mapped"
        returning: true
        uses: S["uses"] | E["uses"]
      }
    >
  : [keyof E["fields"]] extends [never]
    ? ChangeMutationState<S, { uses: S["uses"] | E["uses"] }>
    : RecordsState<S, E["fields"], E["uses"]>

/** Record that the returned fields of a mutation of state `S` add to: the fields selected earlier, or none. */
type ReturnedRecord<S extends MutationQueryState> = S["returning"] extends true
  ? S["result"]
  : EmptyRecord

/** State of a mutation of state `S` that returns records with `Fields`, which its nested queries select records of relations `U` for. */
type RecordsState<
  S extends MutationQueryState,
  Fields,
  U extends UsedRelation = never,
> = ChangeMutationState<
  S,
  {
    result: MergeSelection<ReturnedRecord<S>, Fields>
    rows: S["changed"]
    value: false
    returning: true
    uses: S["uses"] | U
  }
>

/** State of a mutation of state `S` that returns value `V` of each row it changes in rows mode `Rows`. */
type ValueState<S extends MutationQueryState, V, Rows extends ResultRows> = ChangeMutationState<
  S,
  { result: V; rows: Rows; value: true; returning: true }
>

/** State of a mutation of state `S` that returns the value of `E`, an expression or a query of one value that a callback returns, of each row it changes in rows mode `Rows`. */
type OperandState<
  S extends MutationQueryState,
  E extends TypedOperand,
  Rows extends ResultRows,
> = ChangeMutationState<
  S,
  {
    result: OperandValue<E>
    rows: Rows
    value: true
    returning: true
    uses: S["uses"] | OperandUses<E>
  }
>

/**
 * Immutable query of state `S` that inserts, updates, or deletes rows, unbound or bound to a `Db`.
 *
 * Without a selection, it resolves to the number of the rows it changes; `select`, `get`, and `pluck` return the fields of those rows instead, and `map` and `transform` convert them in code.
 * An unbound query is not thenable, so it can be returned from async functions; it is compiled with `toSQL` or executed by a `Db`.
 * A bound query executes on its `Db` when awaited.
 */
// Like `SelectQuery`, it is covariant in its state and its binding, so that a `Db` executes it whatever its state.
export class MutationQuery<
  out S extends MutationQueryState,
  out Binding extends QueryBinding = "unbound",
> {
  declare readonly [queryState]: S
  /** `Db` that executes the query when it is awaited; `undefined` for an unbound query. */
  readonly db: QueryDb<Binding>
  /** Executes a bound query on its `Db`; `undefined` for an unbound query, so that it is not thenable. */
  // oxlint-disable-next-line unicorn/no-thenable -- awaiting a bound mutation executes it; unbound mutations are not thenable
  readonly then: QueryThen<S, Binding>

  constructor(
    readonly table: S["table"],
    readonly node: MutationNode,
    // Relations of the table in the schema the query starts from, which its callbacks receive; not JSDoc, which would make the property a part of the contract.
    readonly context: QueryContext,
    db?: AnyDb,
  ) {
    this.db = db as QueryDb<Binding>
    // oxlint-disable-next-line unicorn/no-thenable -- only a bound mutation gets a function
    this.then = (db === undefined ? undefined : executeOnAwait) as QueryThen<S, Binding>
    Object.freeze(this)
  }

  /** Returns all columns of each changed row that the table has in the database, replacing fields under their keys, instead of the number of the rows. */
  select<S extends RecordMutationState, Binding extends QueryBinding>(
    this: MutationQuery<S, Binding>,
    all: "*",
  ): MutationQuery<RecordsState<S, Selectable<S["table"]>>, Binding>
  /** Returns the listed columns of each changed row, replacing fields under their keys, instead of the number of the rows. */
  select<
    S extends RecordMutationState,
    Binding extends QueryBinding,
    const Keys extends ListedKeys<S["table"]>,
  >(
    this: MutationQuery<S, Binding>,
    ...keys: Keys
  ): MutationQuery<RecordsState<S, FieldsByName<ReadableRecord<S["table"]>, Keys>>, Binding>
  /**
   * Returns the expressions and nested queries that `callback` returns for each changed row, replacing fields under their keys, instead of the number of the rows.
   *
   * `callback` receives the columns of the changed row, with their values after an insert or an update and those of the deleted row, and the queries of the relations of the table, as the callback of `select` of a select query does.
   * A nested query reads the database as it was before the change, apart from the changed row.
   */
  select<S extends RecordMutationState, Binding extends QueryBinding, Sel extends Selection>(
    this: MutationQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
  ): MutationQuery<RecordsState<S, SelectionResult<Sel>, SelectionUses<Sel>>, Binding>
  /**
   * Returns the listed columns of each changed row and the fields that `callback` returns for it, replacing fields under their keys, as calls of `select` with each argument one after another.
   *
   * `"*"` returns all columns that the table has in the database.
   */
  select<
    S extends RecordMutationState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
    Sel extends Selection,
  >(
    this: MutationQuery<S, Binding>,
    ...args: [
      ...keys: Keys,
      callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
    ]
  ): MutationQuery<
    RecordsState<
      RecordsState<S, RecordFromSelectionKeys<S["table"], Keys>>,
      SelectionResult<Sel>,
      SelectionUses<Sel>
    >,
    Binding
  >
  /**
   * Returns the listed columns of each changed row, such as computed ones, beside `"*"`, replacing fields under their keys.
   *
   * `"*"` returns all columns that the table has in the database.
   */
  select<
    S extends RecordMutationState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
  >(
    this: MutationQuery<S, Binding>,
    ...keys: Keys
  ): MutationQuery<RecordsState<S, RecordFromSelectionKeys<S["table"], Keys>>, Binding>
  // The last two overloads are for errors, as in `SelectQuery`.
  select<
    S extends RecordMutationState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
  >(
    this: MutationQuery<S, Binding>,
    ...args: [
      ...keys: Keys,
      callback:
        | "*"
        | (ReadableKey<S["table"]> & string)
        | (((columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Selection) &
            AmbiguousSelection),
    ]
  ): never
  select<S extends RecordMutationState, Binding extends QueryBinding, Sel extends Selection>(
    this: MutationQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
  ): MutationQuery<RecordsState<S, SelectionResult<Sel>, SelectionUses<Sel>>, Binding>
  select(...args: unknown[]): unknown {
    this.rejectConverted("select")
    const { node } = this
    const { returning } = node
    if (returning !== undefined && node.value) {
      throw new Error(
        "select cannot be used after get or pluck; call get or pluck to replace the value",
      )
    }
    return this.derive({
      returning: mergeProjections(returning ?? [], node.target, args, this.context),
      value: false,
    })
  }

  /**
   * Returns the value of a column of the changed row instead of the number of the rows, in a query that changes one row, such as of `insert` or `find`.
   *
   * A query of a nullable row resolves to `undefined` without the row.
   */
  get<
    S extends OneRowMutationState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(
    this: MutationQuery<S, Binding>,
    key: K,
  ): MutationQuery<
    ValueState<S, TypeOutput<ScalarColumnType<S["table"], K>>, OneValueRows<S["changed"]>>,
    Binding
  >
  /**
   * Returns the value of the expression that `callback` returns for the changed row instead of the number of the rows, in a query that changes one row, such as of `insert` or `find`.
   *
   * `callback` receives what the callback of `select` receives, and may return a query of one value, which gives `NULL` without its row.
   * A query of a nullable row resolves to `undefined` without the row.
   */
  get<S extends OneRowMutationState, Binding extends QueryBinding, E extends TypedOperand>(
    this: MutationQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): MutationQuery<OperandState<S, E, OneValueRows<S["changed"]>>, Binding>
  get(arg: unknown): unknown {
    if (this.node.rows === "many") {
      throw new Error(
        "get applies only to a query that changes one row, such as of insert or find; use pluck to return the values of several rows",
      )
    }
    return this.deriveValue(arg, "get")
  }

  /** Returns the value of a column of each changed row instead of the number of the rows, keeping whether the query returns an array or one value. */
  pluck<
    S extends UnconvertedMutationState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(
    this: MutationQuery<S, Binding>,
    key: K,
  ): MutationQuery<
    ValueState<S, TypeOutput<ScalarColumnType<S["table"], K>>, ValueRows<S["changed"]>>,
    Binding
  >
  /**
   * Returns the value of the expression that `callback` returns for each changed row instead of the number of the rows, keeping whether the query returns an array or one value.
   *
   * `callback` receives what the callback of `select` receives, and may return a query of one value, which gives `NULL` without its row.
   */
  pluck<S extends UnconvertedMutationState, Binding extends QueryBinding, E extends TypedOperand>(
    this: MutationQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): MutationQuery<OperandState<S, E, ValueRows<S["changed"]>>, Binding>
  pluck(arg: unknown): unknown {
    return this.deriveValue(arg, "pluck")
  }

  /**
   * Converts each record or value that the mutation returns in code, after decoding, such as to add a field that SQL cannot compute; select the fields before it, since the number of the rows has no rows to convert, which `transform` converts instead.
   *
   * Like a callback of `Array.map`, `callback` receives the record or value, its index, and the array of records or values.
   * A mutation of one row gives the index 0 and an array of only that row.
   * `callback` also receives what a `NULL` value decodes to, such as `null`.
   * It is not called for a missing row; it returns its result synchronously.
   * A failure of `callback` rejects with `ResultDecodeError`, after the mutation has changed its rows.
   */
  map<S extends ReturningMutationState, Binding extends QueryBinding, R>(
    this: MutationQuery<S, Binding>,
    callback: (row: S["result"], index: number, rows: S["result"][]) => R & SynchronousResult<R>,
  ): MutationQuery<ChangeMutationState<S, { result: R; value: "mapped" }>, Binding>
  map(callback: RowConversion): unknown {
    const { node } = this
    if (node.returning === undefined) {
      throw new Error(
        "map applies only to a mutation that returns the fields of its rows; select them before map, or call transform to convert the number of the rows",
      )
    }
    return this.derive({ conversion: addMap(node.conversion, callback) })
  }

  /**
   * Converts the whole result of the mutation in code, after decoding, such as the number of the rows it changes into whether it changed any.
   *
   * `callback` receives what the mutation resolves to, once, and returns its result synchronously; call `select`, `get`, `pluck`, and `map` before it.
   * A failure of `callback` rejects with `ResultDecodeError`, after the mutation has changed its rows.
   */
  transform<S extends MutationQueryState, Binding extends QueryBinding, R>(
    this: MutationQuery<S, Binding>,
    callback: (result: QueryResult<S>) => R & SynchronousResult<R>,
  ): MutationQuery<
    ChangeMutationState<S, { result: R; rows: "one"; value: "transformed"; returning: true }>,
    Binding
  >
  transform(callback: (result: unknown) => unknown): unknown {
    return this.derive({ conversion: addTransform(this.node.conversion, callback) })
  }

  // The result is constrained to a query with the same binding, ruling out a Promise or another value.
  // Before the overload of a helper, since TypeScript keeps the type that the first overload gives to the parameter of a callback, and a helper is no such callback, since it takes a query of a table.
  /**
   * Returns the mutation that `callback` builds from this mutation, such as one that selects the fields it returns.
   *
   * `callback` receives this mutation and `args` and returns this mutation or a mutation derived from it, which keeps the binding of this mutation.
   */
  use<
    Q,
    Binding extends QueryBinding,
    // oxlint-disable-next-line typescript/no-explicit-any -- a mutation of any state with this binding
    R extends MutationQuery<any, Binding>,
    A extends unknown[] = [],
  >(
    // oxlint-disable-next-line typescript/no-explicit-any -- the binding of a mutation of any state
    this: Q & MutationQuery<any, Binding>,
    callback: (query: Q, ...args: A) => R,
    ...args: A
  ): R
  // TypeScript infers the parameters of `Helper` from a helper by the interface, whereas a helper called with a mutation would need an overload of `Helper`, and `use` of a query of a table would infer a generic overloaded function from its last overload only.
  /**
   * Applies a helper of `defineHelper` that only selects fields and maps them to what the mutation returns, as `use` of a select query does.
   *
   * A helper that filters, joins, takes one row, or returns values is rejected in types.
   * A helper that joins only in some cases, or uses `groupBy`, `orderBy`, `reverseOrderBy`, `limit`, `offset`, `distinct`, `distinctOn`, or a row lock fails only at runtime.
   * A selection of no fields fails as well on a mutation that returns the number of its rows.
   */
  use<
    S extends HelperMutationInput<T, E>,
    Binding extends QueryBinding,
    T extends AnyTable,
    E extends HelperEffect,
    A extends unknown[],
  >(
    this: MutationQuery<S, Binding>,
    helper: Helper<T, E, A>,
    ...args: A
  ): E extends HelperEffect ? MutationQuery<HelperMutationState<S, E>, Binding> : never
  use(callback: (query: never, ...args: never[]) => unknown, ...args: never[]): unknown {
    const result = requireDerived(
      this,
      callback(this as never, ...args) as AnyMutationQuery,
      "The callback of use",
    )
    // The effect of a helper does not tell a selection of no fields from no selection, so types keep the number of the rows, whereas this selection returns empty records; a helper is a plain function here, so a callback is rejected too.
    if (this.node.returning === undefined && result.node.returning?.length === 0) {
      throw new Error(
        "The callback of use must select at least one field, or not call select to return the number of the rows",
      )
    }
    return result
  }

  // Rest columns take one key in any order, as the object of `findBy` does; each is checked, so that the error names the keys of the table.
  /**
   * Chooses the key, primary or unique, of `columns` on which a row of the insert may conflict with an existing record; without columns, `doNothing` skips a row that conflicts on any key, `doSelect` returns the row of a singleton table, and `merge` and `update` update it.
   *
   * A deleted record does not conflict on a key that is unique only among the records that are not deleted.
   * `onConflict` cannot use such a key after `includeDeleted`.
   * Call it right after `insert` or `insertMany`, choose the action on its result, such as `doNothing()`, and select the fields that the mutation returns after the action.
   */
  onConflict<
    S extends InsertMutationState,
    Binding extends QueryBinding,
    K extends keyof S["table"]["columns"] & string = never,
  >(
    this: MutationQuery<S, Binding>,
    ...columns: (K & KeyCheck<S["table"], K>)[]
  ): ConflictTarget<S, Binding, K>
  onConflict(...columns: string[]): unknown {
    const { node } = this
    if (node.kind !== "insert") {
      throw new Error("onConflict applies only to insert and insertMany")
    }
    if (
      node.returning !== undefined ||
      node.conversion !== undefined ||
      node.conflict !== undefined
    ) {
      throw new Error(
        "onConflict applies right after insert or insertMany, once; call select, get, pluck, map, and transform after its action",
      )
    }
    const target = toConflictTarget(this.table, columns)
    checkConflictScope(this.table, target, node.scope)
    return new ConflictTarget(this as AnyMutationQuery, target)
  }

  /**
   * Starts the SQL of the statement of the query with `label` in a block comment, such as to find the statement in `pg_stat_activity` and in the log of PostgreSQL.
   *
   * It replaces an earlier comment of the query, and `null` removes it; the mutations derived from it, such as of `select` and of the action of `onConflict`, keep it.
   * It rejects a label that contains the start or the end of a block comment, or a NUL character.
   */
  comment<Q extends AnyMutationQuery>(this: Q, label: string | null): Q
  comment(label: string | null): unknown {
    return this.derive({ comment: createComment(label) })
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
      "An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of insert, update, or delete",
    )
  }

  /** Applies the node changes in a mutation with the same binding. */
  private derive(changes: Partial<MutationNode>): AnyMutationQuery {
    return new MutationQuery(
      this.table,
      Object.freeze({ ...this.node, ...changes }) as MutationNode,
      this.context,
      this.db as AnyDb | undefined,
    )
  }

  /** Creates the mutation that returns the value of `arg` of `method`, a column key or a callback that receives the columns and the relations and returns an expression or a query of one value, of each changed row. */
  private deriveValue(arg: unknown, method: "get" | "pluck"): AnyMutationQuery {
    this.rejectConverted(method)
    const { node } = this
    return this.derive({
      returning: [projectValue(node.target, arg, method, this.context)],
      value: true,
      rows: toValueRows(node.rows),
    })
  }

  // The callbacks of `map` and `transform` read what the mutation returns, so a change of its fields would change what they receive.
  /** Rejects `method`, which changes the fields that the mutation returns, on a mutation that `map` or `transform` converts. */
  private rejectConverted(method: string): void {
    if (this.node.conversion !== undefined) {
      throw new Error(`${method} cannot be used after map or transform; call it before them`)
    }
  }
}

/** Query of any state and binding that inserts, updates, or deletes rows. */
// oxlint-disable-next-line typescript/no-explicit-any -- any mutation regardless of its result
export type AnyMutationQuery = MutationQuery<any, QueryBinding>

/**
 * Conflict target of an insert of state `S` on the key of columns `K`, or without columns for `never`, with methods that choose the action and return the mutation: without columns, `doNothing` takes any key, and `doSelect`, `merge`, and `update` the row of a singleton table.
 *
 * It is no query: awaiting it is a type error and rejects, so that an insert without an action does not resolve without running.
 */
// Like `MutationQuery`, it is covariant in its state, its binding, and its columns.
export class ConflictTarget<
  out S extends InsertMutationState,
  out Binding extends QueryBinding = "unbound",
  out K extends string = string,
> {
  constructor(
    /** Insert whose rows conflict. */
    readonly insert: MutationQuery<S, Binding>,
    /** Columns of the key that the rows conflict on, in its order, or none, as `onConflict` without columns gives them. */
    readonly target: readonly K[],
  ) {
    Object.freeze(this)
  }

  /**
   * Skips each row that conflicts, as `ON CONFLICT DO NOTHING`, and returns the mutation.
   *
   * After `insert`, the mutation resolves to `0` when the row conflicts, and the fields selected after it to `undefined`.
   * After `insertMany`, it resolves to the number of the inserted rows, and the fields selected after it are those of the inserted rows.
   */
  doNothing<S extends InsertMutationState, Binding extends QueryBinding>(
    this: ConflictTarget<S, Binding>,
  ): MutationQuery<ChangeMutationState<S, { changed: SkippedRows<S["changed"]> }>, Binding>
  doNothing(): unknown {
    const { insert } = this
    const { rows } = insert.node
    return addConflict(
      insert as AnyMutationQuery,
      Object.freeze({ target: this.target, action: skipAction }),
      rows === "one" ? "optional" : rows,
    )
  }

  /**
   * Keeps the existing record of each row that conflicts unchanged, as `ON CONFLICT DO SELECT`, and returns the mutation of the inserted and the existing rows, such as to get a record or create it.
   *
   * It resolves to the number of the inserted and the existing rows, `1` after `insert`, and the fields selected after it are those of both.
   * It does not lock the existing record or fire its `UPDATE` triggers.
   * After `onConflict()` without columns, it returns the row of a singleton table.
   * Without `includeDeleted` before the insert, it does not return a deleted record of a table with soft delete: `insert` rejects with `NotFoundError`, and `insertMany` skips the row.
   * On PostgreSQL versions older than 19, it requires `postgresVersion` of `createDatabase`, applies only after `insert`, and takes only plain values for the key; a second statement reads the existing record.
   */
  doSelect<S extends InsertMutationState, Binding extends QueryBinding, K extends string>(
    this: ConflictTarget<S, Binding, K> & ConflictKeyCheck<S, K>,
  ): MutationQuery<ChangeMutationState<S, { changed: S["changed"] }>, Binding>
  doSelect(): unknown {
    const { insert } = this
    const { rows, scope } = this.insertNode()
    return addConflict(
      insert as AnyMutationQuery,
      Object.freeze({
        target: toExplicitTarget(insert.table, this.target, "doSelect"),
        action: scope === undefined ? keepAction : Object.freeze({ kind: "keep", where: scope }),
      }),
      rows,
    )
  }

  // The values come from the inserted rows, so a column that a record omits would take its default; it must be given by every record.
  /**
   * Updates the existing record of each row that conflicts with the values of `columns` of the row, as `DO UPDATE SET column = EXCLUDED.column`, or with every column that the insert gives, apart from the key, without columns, and returns the mutation of the inserted and the updated rows.
   *
   * Every record must give each column that it takes from the inserted row; a column with a default of updates that it does not take gets that default, unless it is a column of the key.
   * After `onConflict()` without columns, it updates the row of a singleton table.
   * Without `includeDeleted` before the insert, it leaves a deleted record of a table with soft delete unchanged: `insert` rejects with `NotFoundError`, and `insertMany` skips the row.
   */
  merge<
    S extends InsertMutationState,
    Binding extends QueryBinding,
    K extends string,
    C extends Exclude<keyof S["table"]["columns"] & string, K>,
  >(
    this: ConflictTarget<S, Binding, K> & ConflictKeyCheck<S, K>,
    ...columns: C[]
  ): MutationQuery<ChangeMutationState<S, { changed: S["changed"] }>, Binding>
  merge(...columns: string[]): unknown {
    const { insert } = this
    const target: readonly string[] = this.target
    const updateTarget = toExplicitTarget(insert.table, target, "merge")
    const node = this.insertNode()
    const hasRecords = node.values.length > 0
    if (!hasRecords && columns.length === 0) {
      // No record gives a column to set, which `DO UPDATE` requires, and no row conflicts.
      return this.doNothing()
    }
    const merged =
      columns.length === 0 ? node.columns.filter(key => !target.includes(key)) : columns
    if (merged.length === 0) {
      throw new Error(
        "merge has no column to set, since the insert gives no column apart from the key of onConflict; use doNothing",
      )
    }
    const excluded = createExcluded(insert.table)
    const set: AssignmentNode[] = []
    for (const key of merged) {
      requireColumn(insert.table, key)
      if (target.includes(key)) {
        throw new Error(`merge cannot set "${key}", a column of the key of onConflict`)
      }
      if (set.some(assignment => assignment.key === key)) {
        throw new Error(`merge takes each column once, not "${key}" twice`)
      }
      const index = node.columns.indexOf(key)
      if (hasRecords && (index === -1 || node.values.some(row => row[index] === undefined))) {
        throw new Error(
          `merge cannot set "${key}", which a record does not give, so that its default would replace the value of the record; give it in every record or leave it out of merge`,
        )
      }
      set.push(Object.freeze({ key, value: createNode({ kind: "column", source: excluded, key }) }))
    }
    return addConflict(
      insert as AnyMutationQuery,
      Object.freeze({
        target: updateTarget,
        action: Object.freeze({ kind: "update", set, excluded, where: node.scope }),
      }),
      node.rows,
    )
  }

  // Overloads as those of `update` of a select query, so that a callback records the relations of its values and a call that matches no overload reports the error of its own form.
  /**
   * Updates the existing record of each row that conflicts with the values that `callback` returns, as `DO UPDATE SET`, and returns the mutation of the inserted and the updated rows.
   *
   * `callback` receives the columns and the queries of the relations of the existing record, and the columns of the row proposed for insertion, `excluded`, such as to add its value to the existing one.
   * After `onConflict()` without columns, it updates the row of a singleton table.
   * Without `includeDeleted` before the insert, it leaves a deleted record of a table with soft delete unchanged: `insert` rejects with `NotFoundError`, and `insertMany` skips the row.
   */
  update<
    S extends InsertMutationState,
    Binding extends QueryBinding,
    K extends string,
    F extends (
      columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>,
      excluded: ColumnRefs<S["table"]>,
    ) => UpdateValues<S["table"]>,
  >(
    this: ConflictTarget<S, Binding, K> & ConflictKeyCheck<S, K>,
    callback: F,
  ): MutationQuery<ChangeMutationState<S, { uses: S["uses"] | UpdateUses<ReturnType<F>> }>, Binding>
  /**
   * Updates the existing record of each row that conflicts with the values of `set`, as `DO UPDATE SET`, and returns the mutation of the inserted and the updated rows.
   *
   * `set` gives the values of the columns to update, or is a callback that returns them from the existing record and the row proposed for insertion, `excluded`.
   * After `onConflict()` without columns, it updates the row of a singleton table.
   * Without `includeDeleted` before the insert, it leaves a deleted record of a table with soft delete unchanged: `insert` rejects with `NotFoundError`, and `insertMany` skips the row.
   */
  update<S extends InsertMutationState, Binding extends QueryBinding, K extends string>(
    this: ConflictTarget<S, Binding, K> & ConflictKeyCheck<S, K>,
    set: ConflictUpdateSet<S["table"], S["schema"]>,
  ): MutationQuery<ChangeMutationState<S, { changed: S["changed"] }>, Binding>
  update(set: unknown): unknown {
    const { insert } = this
    const target = toExplicitTarget(insert.table, this.target, "update")
    const node = this.insertNode()
    const excluded = createExcluded(insert.table)
    const assignments = toAssignments(node.target, set, insert.context, excluded)
    // PostgreSQL rejects `DO UPDATE SET` without assignments.
    if (assignments.length === 0) {
      throw new Error(
        `update of onConflict takes the value of at least one column of table "${insert.table.name}"; to skip the rows that conflict, use doNothing()`,
      )
    }
    return addConflict(
      insert as AnyMutationQuery,
      Object.freeze({
        target,
        action: Object.freeze({ kind: "update", set: assignments, excluded, where: node.scope }),
      }),
      node.rows,
    )
  }

  // TypeScript rejects awaiting an object whose `then` takes no callback, and `await` rejects with the error of its call.
  /** Rejects awaiting the conflict target, which needs an action, such as `doNothing()`. */
  // oxlint-disable-next-line unicorn/no-thenable -- a `then` that takes no callback makes awaiting it a type error
  then(_action: ConflictActionRequired): never {
    throw new Error("onConflict needs an action before the mutation runs, such as doNothing()")
  }

  /** Returns the node of the insert, which `onConflict` takes only of an insert. */
  private insertNode(): InsertNode<SelectedNode> {
    return this.insert.node as InsertNode<SelectedNode>
  }
}

/** Adds `conflict` to an insert without returned fields, preserving its binding and using `rows` as the rows mode of the result. */
function addConflict(
  insert: AnyMutationQuery,
  conflict: ConflictNode,
  rows: ResultRows,
): AnyMutationQuery {
  const node = insert.node as InsertNode<SelectedNode>
  return new MutationQuery(
    insert.table,
    Object.freeze({
      kind: "insert",
      target: node.target,
      columns: node.columns,
      values: node.values,
      conflict,
      returning: undefined,
      rows,
      value: false,
      comment: insert.node.comment,
    }),
    insert.context,
    insert.db as AnyDb | undefined,
  )
}

/** Type of the parameter of `then` of a conflict target, which makes awaiting the target before an action a type error. */
export interface ConflictActionRequired {
  readonly "onConflict needs an action, such as doNothing()": never
}

// The state rather than its table, which only a target of no columns reads.
/** Check of the columns `K` of a conflict target of an insert of state `S` that rejects `doSelect`, `merge`, and `update` of a conflict on any key, for which PostgreSQL gives no existing row, unless the table is a singleton table, whose row they take. */
type ConflictKeyCheck<S extends InsertMutationState, K extends string> = [K] extends [never]
  ? S["table"]["singleton"] extends true
    ? unknown
    : ConflictKeyRequired
  : unknown

/** Type that a conflict target on any key is checked against by `doSelect`, `merge`, and `update`, naming the reason. */
export interface ConflictKeyRequired {
  readonly "doSelect, merge, and update need the columns of a key in onConflict": never
}

/** Action of `doNothing`. */
const skipAction: ConflictActionNode = /* @__PURE__ */ Object.freeze({ kind: "skip" })

/** Action of `doSelect` that keeps any existing row. */
const keepAction: ConflictActionNode = /* @__PURE__ */ Object.freeze({ kind: "keep" })

/**
 * Returns the target of `method`, which updates or keeps the existing record, of a conflict on the columns `target` of a key of `table`: the columns, or without them the unique index of `(true)` of a singleton table.
 *
 * PostgreSQL requires an explicit conflict target for both `DO UPDATE` and `DO SELECT`, so only a singleton table takes a target without columns.
 */
function toExplicitTarget(
  table: AnyTable,
  target: readonly string[],
  method: string,
): readonly string[] | "singleton" {
  if (target.length > 0) {
    return target
  }
  if (table.singleton) {
    return "singleton"
  }
  throw new Error(
    `${method} needs the columns of a key in onConflict, since PostgreSQL returns or updates the existing record only on a conflict of a named key`,
  )
}

/** Creates the occurrence of `table` that stands for the row proposed for insertion in `DO UPDATE`, `EXCLUDED` of PostgreSQL. */
function createExcluded(table: AnyTable): TableSourceNode {
  return Object.freeze({ kind: "table", table })
}

/**
 * Creates the insert of `records` into the table of `query`, which must have no clauses, in rows mode `rows`: `one` for `insert` and `many` for `insertMany`, named by `method`.
 *
 * It returns the number of the inserted rows, until a selection returns their fields.
 * It rejects an insert of rows `many` into a singleton table, which holds one row.
 */
export function createInsert(
  query: AnySelectQuery,
  records: readonly unknown[],
  rows: "one" | "many",
  method: string,
): AnyMutationQuery {
  requireWritableTable(query.table, method)
  if (!isTableQuery(query.node)) {
    throw new Error(
      `${method} applies only to a query of a table without clauses, such as filters or selected fields; select the fields that it returns after it`,
    )
  }
  const { table } = query
  if (rows === "many" && table.singleton) {
    throw new Error(
      `${method} cannot insert into singleton table "${table.name}", which holds one row; use insert or upsert`,
    )
  }
  return createInsertInto(query, records, rows, method)
}

// One statement of `ON CONFLICT`, rather than an update followed by an insert without its row, so that concurrent upserts of a missing record do not reject with a unique violation.
/**
 * Creates the upsert of `values` by `query`, a query of `find` or `findBy` of a table without other clauses, or of a singleton table without clauses.
 *
 * It inserts the values of the key of `query` with `values`, and on a conflict on that key, or on the row of a singleton table, sets the columns of `values` of the existing record, as `merge` of `onConflict` does, or leaves the record unchanged when `values` has no value other than `undefined`.
 * It rejects another query, a value of a nullable column of the key that may be `NULL`, values that are not an object, and a value of a column of the key.
 */
export function createUpsert(query: AnySelectQuery, values: unknown): AnyMutationQuery {
  const { table } = query
  requireWritableTable(table, "upsert")
  const { foundKey } = query.node
  if (foundKey === undefined) {
    throw new Error(
      "upsert applies only to a query of a singleton table or right after find or findBy of a query of a table, without clauses such as filters, optional, or selected fields; select the fields that it returns after it",
    )
  }
  if (typeof values !== "object" || values === null) {
    throw new TypeError(`upsert takes the values of the columns of table "${table.name}"`)
  }
  const key = Object.keys(foundKey)
  const record: Record<string, unknown> = {}
  for (const column of key) {
    record[column] = toUpsertKeyValue(table, column, foundKey[column])
  }
  let hasValues = false
  for (const column of Object.keys(values)) {
    const value = (values as Record<string, unknown>)[column]
    if (value === undefined) {
      continue
    }
    if (Object.hasOwn(foundKey, column)) {
      throw new Error(
        `upsert takes the values of the columns other than the key of find or findBy, not of "${column}"`,
      )
    }
    record[column] = value
    hasValues = true
  }
  const insert = createInsertInto(query, [record], "one", "upsert")
  // `find` and `findBy` take only the values of the columns of a key, and the query of a singleton table has none, whose conflict is on its row.
  const target = key.length === 0 ? key : findKey(table, key)!
  if (isScopedKey(table, target)) {
    rejectDeletedRecord(table, insert.node as InsertNode)
  }
  const conflict = new ConflictTarget(insert, target)
  // Without a column to set, the existing row stays untouched, also by `UPDATE` triggers and defaults of updates, as by an update without values.
  return hasValues ? conflict.merge() : conflict.doSelect()
}

// Each upsert of a deleted record would insert another one: contributing/decisions/mutations/nullable-keys-of-upsert.md
/** Rejects the record of `node`, the insert of an upsert by a key that holds only among the records that are not deleted, when it gives the column of `softDelete`, under any key, a value that may be other than `NULL`. */
function rejectDeletedRecord(table: AnyRowSource, { columns, values }: InsertNode): void {
  const { softDelete } = table
  const columnName = getColumnName(requireColumn(table, softDelete!), softDelete!)
  for (let index = 0; index < columns.length; index++) {
    const column = columns[index]!
    if (getColumnName(requireColumn(table, column), column) !== columnName) {
      continue
    }
    const value = values[0]![index]
    const operand = value?.kind === "cast" ? value.operand : value
    if (operand?.kind !== "param" || operand.value !== null) {
      throw new Error(
        `upsert by a key of table "${table.name}" that is unique only among the records that are not deleted takes only NULL for "${column}", since a deleted record would be inserted each time; to mark the record as deleted, use delete`,
      )
    }
  }
}

// `ON CONFLICT` finds no conflict of `NULL`, so each upsert of it would insert another record.
/** Returns `value` of column `column` of the key of an upsert into `table`, as its parameter for a nullable column, where it rejects `NULL`, and a query or an expression, which may be `NULL`. */
function toUpsertKeyValue(table: AnyRowSource, column: string, value: unknown): unknown {
  const { type } = requireColumn(table, column)
  if (!type.isNullable) {
    return value
  }
  const node = toValueNode(value, type)
  // `param` of a type casts its value.
  const operand = node.kind === "cast" ? node.operand : node
  if (operand.kind === "param" && operand.value !== null) {
    // The insert takes this parameter, so that the conversions of the type run once.
    return toExpression(node, type)
  }
  throw new TypeError(
    `upsert takes a value other than NULL for nullable column "${column}" of the key, not a query or an expression, since NULL would insert another record each time; for an expression that is never NULL, use insert(...).onConflict(...).merge()`,
  )
}

/** Creates the insert of `records` into the occurrence of the table of `query`, in rows mode `rows` of the method named by `method`, keeping the default scope for the action of `ON CONFLICT` on an existing row. */
function createInsertInto(
  query: AnySelectQuery,
  records: readonly unknown[],
  rows: "one" | "many",
  method: string,
): AnyMutationQuery {
  const { node } = query
  const { columns, values } = toInsertRows(node.from.table, records, method)
  return new MutationQuery(
    query.table,
    Object.freeze({
      kind: "insert",
      target: node.from,
      columns,
      values,
      scope: node.filters.scope,
      returning: undefined,
      rows,
      value: false,
      comment: node.comment,
    }),
    query.context,
    query.db,
  )
}

/** Creates the update of the rows of `query` that `set` gives, as `update` takes it, in the rows mode of the query. */
export function createUpdate(query: AnySelectQuery, set: unknown): AnyMutationQuery {
  const { node } = query
  checkChangedRows(node, "update")
  return new MutationQuery(
    query.table,
    Object.freeze({
      kind: "update",
      target: node.from,
      set: toAssignments(node.from, set, query.context),
      filters: node.filters,
      returning: undefined,
      rows: node.rows,
      value: false,
      comment: node.comment,
    }),
    query.context,
    query.db,
  )
}

/** Options of `delete`. */
export interface DeleteOptions {
  /** Whether to delete the rows of a table with soft delete rather than to mark its records as deleted; it changes nothing for another table. */
  readonly hard?: boolean
}

/** Time of a deletion: the start of the current transaction, so that the records deleted in one transaction have one time. */
const nowNode = /* @__PURE__ */ createNode<ExpressionNode>({
  kind: "raw",
  fragments: ["now()"],
  values: [],
})

/**
 * Creates the delete of the rows of `query`, in the rows mode of the query.
 *
 * Without `hard` of `options`, it is an update of a table with soft delete, which marks the records of `query` that are not deleted, whether or not `query` leaves the deleted ones out.
 */
export function createDelete(query: AnySelectQuery, options: DeleteOptions = {}): AnyMutationQuery {
  const { node } = query
  const { hard } = options
  if (hard !== undefined && typeof hard !== "boolean") {
    throw new TypeError("The hard option of delete must be a boolean")
  }
  checkChangedRows(node, "delete")
  const { softDelete } = query.table
  if (softDelete !== undefined && !hard) {
    return new MutationQuery(
      query.table,
      Object.freeze({
        kind: "update",
        target: node.from,
        set: [Object.freeze({ key: softDelete, value: nowNode })],
        // A record that is already deleted keeps the time of its deletion: contributing/decisions/mutations/soft-delete.md
        filters: addTableScope(node.filters, node.from),
        returning: undefined,
        rows: node.rows,
        value: false,
        comment: node.comment,
      }),
      query.context,
      query.db,
    )
  }
  return new MutationQuery(
    query.table,
    Object.freeze({
      kind: "delete",
      target: node.from,
      filters: node.filters,
      returning: undefined,
      rows: node.rows,
      value: false,
      comment: node.comment,
    }),
    query.context,
    query.db,
  )
}

/** Rejects writes to views, including views PostgreSQL allows updating, and to the rows of a query. */
function requireWritableTable(table: AnyRowSource, method: string): asserts table is AnyTable {
  switch (table.kind) {
    case "table":
      return
    case "view":
      throw new Error(`${method} cannot write to view "${table.name}"`)
    case "query":
      throw new Error(`${method} cannot write to the rows of another query`)
    default:
      table.kind satisfies never
  }
}

// PostgreSQL has no limit or order of the rows of `UPDATE` and `DELETE`, so a query of `take` would change every row it filters; `find` and `findBy` of a query without joins add no limit, since the values of a key match at most one row.
/**
 * Rejects a query whose rows `method`, `update` or `delete`, cannot change: one of a view or a relation, with joins, with selected fields, which a mutation selects after it, with a conversion of `map`, which a mutation takes after it too, with keys of groups, whose rows SQL does not give, with an order, a limit, an offset, `distinct`, or `distinctOn`, with a row lock, which a mutation takes on its rows itself, or without a filter that restricts its rows unless `all` allows it or the table is a singleton table.
 *
 * A filter simplified to `TRUE`, such as `where({})`, restricts no row, and neither does the default scope of the table, which the query does not state.
 */
function checkChangedRows(node: QueryNode, method: string): void {
  requireWritableTable(node.from.table, method)
  if (node.relation !== undefined) {
    throw new Error(`${method} applies only to a query of a table, not of a relation`)
  }
  if (node.joins.length > 0) {
    throw new Error(
      `${method} cannot change the rows of a query with joins; choose them with a query in where, such as of exists, instead of join or leftJoin`,
    )
  }
  if (node.projections.length > 0) {
    throw new Error(
      `${method} returns the fields selected after it, not before; call select, get, or pluck after ${method}`,
    )
  }
  if (node.conversion !== undefined) {
    throw new Error(
      `${method} returns what map converts after it, not before; call map after ${method}`,
    )
  }
  if (node.groupBy.length > 0) {
    throw new Error(
      `${method} changes rows rather than groups; choose them with where, find, or findBy instead of groupBy`,
    )
  }
  if (
    node.orderBy.length > 0 ||
    node.limit !== undefined ||
    node.offset !== undefined ||
    node.distinct ||
    node.distinctOn.length > 0
  ) {
    throw new Error(
      `${method} cannot sort or limit the rows it changes; choose them with where, find, or findBy instead of take, limit, offset, orderBy, distinct, or distinctOn`,
    )
  }
  if (node.lock !== undefined) {
    throw new Error(`${method} locks the rows it changes itself, so its query takes no row lock`)
  }
  // A singleton table holds one row at most, so a query of it changes that row without a filter, as a query of `find` changes the row of its key.
  if (node.all || node.from.table.singleton) {
    return
  }
  // The query has no relation filter, and the default scope of the table is not a restriction that the query states.
  const { user } = node.filters
  if (user === undefined || (user.kind === "boolean" && user.value)) {
    throw new Error(
      `${method} requires a filter that restricts the rows, such as of where or find; call all() to ${method} every row`,
    )
  }
}
