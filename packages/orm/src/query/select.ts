import type { SqlQuery, SqlStatement, SynchronousResult } from "kern-db"
import type { AnySqlQuery, OneRow, OneValueRows, ResultRows, ValueRows } from "kern-db/builder"
import { createComment, toValueRows } from "kern-db/builder"

import type { ExpressionNode, NestedQueryNode, QueryFilters, ScalarProjection } from "../ast/nodes"
import { createNode, falseNode } from "../ast/nodes"
import type { CompileOptions } from "../compiler/postgres/compile"
import type { AnyDb } from "../execution/db"
import type { AnyExpression, Expression, sqlValue } from "../expression/expression"
import { operandNode, toExpression } from "../expression/expression"
import type { TypedOperandInput } from "../expression/functions"
import type { Operand, OperandValue } from "../expression/operators/comparison"
import { valuesQueryNode } from "../expression/operators/equality"
import type { RowConversion } from "../result/result"
import type { NoRelations, SchemaContext } from "../schema/relation"
import type {
  AnyDeclaredSource,
  AnyRowSource,
  AnyTable,
  KeyColumns,
  ReadableKey,
  ReadableRecord,
  Selectable,
} from "../table/table"
import { isDeclaredRows, isDeclaredSource } from "../table/table"
import type { ColumnTypesOf, SqlValue, TypeOutput } from "../type/type"

import type { AggregateMethod, CountValueType } from "./aggregate"
import { countProjection, isAggregateQuery } from "./aggregate"
import type {
  AnyQuery,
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
import { noContext } from "./column-refs"
import type { TransformedQueryOf } from "./conversion"
import { addMap, transformQuery } from "./conversion"
import type {
  AnyCommonTableExpression,
  CteBinding,
  CteColumns,
  ExactColumns,
  exactColumns,
} from "./cte"
import { CommonTableExpression } from "./cte"
import type { ExistsValueType } from "./exists"
import { getExistsProjection, isExistsQuery } from "./exists"
import type { QueryWhereFilter, WhereDefinedValues, WhereFilter } from "./filters"
import { addUserCondition, addUserFilter, omitUndefinedValues } from "./filters"
import type { KeyCheck, KeyValue, PrimaryKeyColumn, PrimaryKeyValues } from "./find"
import { toKeyValues, toPrimaryKeyValues } from "./find"
import type { GroupTerms, QueryHavingFilter } from "./group"
import { addGroupKeys, addHaving } from "./group"
import type { AnyHelper, Helper, HelperResult } from "./helper"
import type {
  AnyJoinCondition,
  AnyJoinSource,
  InnerRefs,
  JoinedState,
  JoinedTables,
  JoinedUses,
  JoinSource,
  JoinSourceCheck,
  LateralSourceCheck,
  LeftRefs,
  ObjectNeedsCondition,
  QueryJoinCondition,
} from "./join"
import { createJoin } from "./join"
import type { SortKeyValues } from "./keyset"
import { createKeysetFilter } from "./keyset"
import type { RowLockOptions } from "./lock"
import { createRowLock } from "./lock"
import type {
  AnyMutationQuery,
  DeleteOptions,
  InitialInsertState,
  InitialMutationState,
} from "./mutation"
import { createDelete, createInsert, createUpdate, createUpsert, MutationQuery } from "./mutation"
import type { QueryNode } from "./node"
import { createQueryNode, isTableQuery } from "./node"
import type {
  ExpressionQueryState,
  OperandUses,
  QueryMapping,
  ScalarMapping,
  ScalarOperand,
  ScalarQueryValue,
  ScalarValue,
  scalarValue,
  TypedOperand,
  UpdateUses,
} from "./operand"
import type { OrderColumnKey, OrderFields, OrderKey, OrderTerms, SelectedRefs } from "./order"
import { addOrder } from "./order"
import { createPageCount } from "./pagination"
import { coalesceValue, mergeProjections, projectValue } from "./projections"
import type { QueryRows, ReadTable, SourceColumns, SourceQueryCheck } from "./query-source"
import { createSingleQueryRows } from "./query-source"
import type { QueryResult } from "./rows"
import { limitToOne, toFilteredRows } from "./rows"
import { findScopedKey } from "./scoped-key"
import type {
  AggregateState,
  CoalescedState,
  CoalesceQueryState,
  ColumnAggregateState,
  ComputedColumnAggregateState,
  ComputedOperandAggregateState,
  CountState,
  FilteredState,
  FoundQueryState,
  FoundState,
  GroupedState,
  ManyRowsQueryState,
  MappedQueryState,
  OneRecordQueryState,
  OneRowQueryState,
  OperandAggregateState,
  OperandValueAggregateState,
  RecordQueryState,
  SelectedOperandType,
  UnaggregatedQueryState,
  UnaggregatedValueQueryState,
  UnconvertedQueryState,
  UnguaranteedQueryState,
  ValueQueryState,
} from "./select-method-state"
import type {
  AmbiguousSelection,
  ColumnFieldTypes,
  FieldsByName,
  FieldTypesAfterSelectionKeys,
  GroupOperandValue,
  GroupSelectionResult,
  ListedKeys,
  MappedFieldTypes,
  MergeSelection,
  ReadableFieldTypes,
  RecordFromSelectionKeys,
  ScalarColumnType,
  SelectedFieldTypes,
  SelectedFieldTypesOf,
  Selection,
  SelectionFieldTypes,
  SelectionKeys,
  SelectionResult,
  SelectionUses,
} from "./selection"
import type {
  EmptyRecord,
  Grouped,
  InitialQueryState,
  queryState,
  QueryStateOf,
  SelectQueryState,
  SingletonQueryState,
  StateOf,
} from "./state"
import type { InsertValues, UpdateSet, UpdateValues, UpsertValues } from "./values"

// Declared in the module of `SelectQuery`: declared in another module, it keeps TypeScript 6 and `bun check` from reducing a union of queries that differ by their fields, such as `cond ? query.select("id", "title") : query.select("id")`, to one query, so that methods that change the state reject the union.
/** State `S` with the parts of `Changes` replaced. */
export type ChangeState<S extends SelectQueryState, Changes extends Partial<SelectQueryState>> = {
  readonly [K in keyof SelectQueryState]: K extends keyof Changes ? Changes[K] : S[K]
} & {}

/** Query of state `S`, bound or unbound. */
export type QueryOf<S extends SelectQueryState> = SelectQuery<S, QueryBinding>

/** Changes of the node of a query, which a method collects before it derives a query from them. */
type NodeChanges = { -readonly [K in keyof QueryNode]?: QueryNode[K] }

/**
 * Immutable select query of state `S`, unbound or bound to a `Db`.
 *
 * Every method returns a query with the same binding and leaves this query unchanged.
 * An unbound query is not thenable, so it can be returned from async functions; it is compiled with `toSQL` or executed by a `Db`.
 * A bound query executes on its `Db` when awaited.
 */
// The classes of queries repeat these members rather than share a base class, which would add to the instantiations of nearly every query and to the time of deriving it.
// Methods take the query they are called on from `this` rather than from the parameters of the class, so that the parameters reach only members that keep the query covariant in them, as `out` declares and TypeScript checks.
// So a query of a narrower state or binding is a query of a wider one, and comparing two queries of different states compares their states rather than their methods.
// - The methods that keep the state in types, such as `orderBy`, `where` of a query whose row is not guaranteed, and `use`, which returns the query of its callback, take the whole query as `Q`, so that they also apply to a union of queries.
// - A method that changes the state takes the state and the binding of the query as its own `S` and `Binding`; TypeScript infers one state from a union of queries of different states, which the other queries do not fit.
// Even a method with one call signature, such as `limit`, uses an overload to return `Q` without a cast when `derive` returns only `AnySelectQuery`.
// Only the implementation signature returns `unknown`, so TypeScript does not check that the body preserves `Q`.
export class SelectQuery<
  out S extends SelectQueryState,
  out Binding extends QueryBinding = "unbound",
> {
  declare readonly [queryState]: S
  /** Value of the query in an expression, for types only. */
  declare readonly [scalarValue]: ScalarValue<S>
  declare readonly [sqlValue]: SqlValue<ScalarMapping<S>, ScalarValue<S>>
  /** `Db` that executes the query when it is awaited; `undefined` for an unbound query. */
  readonly db: QueryDb<Binding>
  /** Executes a bound query on its `Db`; `undefined` for an unbound query, so that it is not thenable. */
  // oxlint-disable-next-line unicorn/no-thenable -- awaiting a bound query executes it; unbound queries are not thenable
  readonly then: QueryThen<S, Binding>

  constructor(
    readonly table: S["table"],
    readonly node: QueryNode,
    // Relations of the table in the schema the query starts from, which its callbacks receive; not JSDoc, which would make the property a part of the contract.
    readonly context: QueryContext,
    db?: AnyDb,
  ) {
    this.db = db as QueryDb<Binding>
    // oxlint-disable-next-line unicorn/no-thenable -- only a bound query gets a function
    this.then = (db === undefined ? undefined : executeOnAwait) as QueryThen<S, Binding>
    Object.freeze(this)
  }

  /**
   * Joins the rows of a query that can read the current row, as `JOIN LATERAL`, and leaves out the rows without a match.
   *
   * The callback of `source` receives the columns, the relations, and the joined sources of the query so far, and returns an object of the rows of a query under their name, such as `{ field: from(form.fields.orderBy("position").limit(3).select("label")) }`.
   * Match the rows inside the callback; a condition of `on`, if any, applies to the rows that the query gives, such as after its limit.
   * A result of `cte` in the object, such as `{ totals }`, is read by its name, without `LATERAL`, so its rows cannot depend on the current one.
   */
  // Before the other signature, so that the callback gets the types of its parameters, and an error of a call without a callback tells the reason of that signature.
  join<S extends ManyRowsQueryState, Binding extends QueryBinding, const J extends JoinSource<J>>(
    this: SelectQuery<S, Binding>,
    // The check comes first in the intersection, so that an error tells its reason before the members that a query lacks.
    source:
      | ((columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => LateralSourceCheck<J> & J)
      | ObjectNeedsCondition,
    on?: QueryJoinCondition<JoinedState<S, InnerRefs<JoinedTables<J>>>>,
  ): SelectQuery<JoinedState<S, InnerRefs<JoinedTables<J>>, JoinedUses<J>>, Binding>
  /**
   * Joins the rows of another table or query that match the condition of `on`, and leaves out the rows without a match, as `JOIN`; a row with several matches comes once with each of them.
   *
   * `source` is an object of one table without conditions, such as `{ form: db.form }`, of the rows of a query, such as `{ form: from(query) }`, or of a result of `cte`, whose key names it, so that a query can join a table twice.
   * The callback of `on`, and those of the later methods that receive the columns of the query, such as `where`, `select`, and `orderBy`, receive the columns of the source as `$joined.form`.
   * Column keys still name the columns of the table of the query, and object conditions of `where` and `having` its columns and relations, also a relation of the name of a source; match several columns of the source by `matches(field.$joined.form, { published: true })`.
   * The join applies before the limit, the offset, and `distinctOn`, also when it is called after them.
   */
  join<S extends ManyRowsQueryState, Binding extends QueryBinding, const J extends JoinSource<J>>(
    this: SelectQuery<S, Binding>,
    source: J & JoinSourceCheck<J>,
    on: QueryJoinCondition<JoinedState<S, InnerRefs<JoinedTables<J>>>>,
  ): SelectQuery<JoinedState<S, InnerRefs<JoinedTables<J>>, JoinedUses<J>>, Binding>
  join(source: AnyJoinSource, on?: AnyJoinCondition): unknown {
    return this.addJoin("join", source, on)
  }

  /**
   * Joins the rows of a query that can read the current row, as `join` of a callback does, but keeps a row without a match, as `LEFT JOIN LATERAL`: every column of the source is `NULL` for it.
   * A result of `cte` is read by its name, without `LATERAL`, so its rows cannot depend on the current one.
   */
  leftJoin<
    S extends ManyRowsQueryState,
    Binding extends QueryBinding,
    const J extends JoinSource<J>,
  >(
    this: SelectQuery<S, Binding>,
    source:
      | ((columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => LateralSourceCheck<J> & J)
      | ObjectNeedsCondition,
    on?: QueryJoinCondition<JoinedState<S, InnerRefs<JoinedTables<J>>>>,
  ): SelectQuery<JoinedState<S, LeftRefs<JoinedTables<J>>, JoinedUses<J>>, Binding>
  /**
   * Joins the rows of another table or query that match the condition of `on`, as `join` does, but keeps a row without a match, as `LEFT JOIN`: every column of the source in the database is `NULL` for it, and its computed columns are computed from these.
   *
   * A condition on the source in `on` chooses its matches, whereas `where` after the join chooses the rows of the query, also those without a match.
   */
  leftJoin<
    S extends ManyRowsQueryState,
    Binding extends QueryBinding,
    const J extends JoinSource<J>,
  >(
    this: SelectQuery<S, Binding>,
    source: J & JoinSourceCheck<J>,
    on: QueryJoinCondition<JoinedState<S, InnerRefs<JoinedTables<J>>>>,
  ): SelectQuery<JoinedState<S, LeftRefs<JoinedTables<J>>, JoinedUses<J>>, Binding>
  leftJoin(source: AnyJoinSource, on?: AnyJoinCondition): unknown {
    return this.addJoin("leftJoin", source, on)
  }

  // A query whose row no relation guarantees keeps its state, so that a union of such queries takes `where`.
  /** Adds a filter combined with `AND` with the previous ones; a callback receives the columns and the queries of the relations of the table. */
  where<Q extends QueryOf<UnguaranteedQueryState>>(this: Q, filter: QueryWhereFilter<StateOf<Q>>): Q
  /**
   * Adds a filter combined with `AND` with the previous ones; a callback receives the columns and the queries of the relations of the table.
   *
   * A query of the record of a required relation, such as `field.form`, resolves to `null` without a record that passes the filter, or to `undefined` after `get` or `pluck`.
   */
  where<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    filter: QueryWhereFilter<S>,
  ): SelectQuery<FilteredState<S>, Binding>
  where(filter: WhereFilter<AnyRowSource>): unknown {
    return derive(this, this.addFilter(filter))
  }

  /**
   * Adds a filter by the values of the columns that are not `undefined`, combined with `AND` with the previous ones, such as by the optional parameters of a search; without them, it filters out no row.
   *
   * Pass a value that the query must always filter by to `where`, so that it is never left out.
   */
  whereDefined<Q extends QueryOf<UnguaranteedQueryState>>(
    this: Q,
    values: WhereDefinedValues<StateOf<Q>["table"]>,
  ): Q
  /**
   * Adds a filter by the values of the columns that are not `undefined`, combined with `AND` with the previous ones, such as by the optional parameters of a search; without them, it filters out no row.
   *
   * Pass a value that the query must always filter by to `where`, so that it is never left out.
   * A query of the record of a required relation, such as `field.form`, resolves to `null` without a record that passes the filter, or to `undefined` after `get` or `pluck`.
   */
  whereDefined<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    values: WhereDefinedValues<S["table"]>,
  ): SelectQuery<FilteredState<S>, Binding>
  whereDefined(values: unknown): unknown {
    // Without relations, whose objects would raise the question of what `undefined` in them leaves out.
    return derive(this, this.addFilter(omitUndefinedValues(this.table, values), noContext))
  }

  /**
   * Makes the query choose no row, such as in a branch that knows that no record matches: an executed query of rows, and an update or a delete of its rows, resolve as without rows, without querying the database.
   *
   * Its SQL, such as of `toSQL` or of the query nested in another, filters by `FALSE`, and `where` after it chooses no row either.
   * A statement that may return a row without matching records runs, such as of an aggregate, `exists`, or a field of an aggregate function or a SQL fragment.
   * Nested in another query, it does not keep the statement of that query from running.
   * A query of the record of a required relation, such as `field.form`, resolves to `null`, or to `undefined` after `get` or `pluck`.
   */
  none<Q extends QueryOf<UnguaranteedQueryState>>(this: Q): Q
  none<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<FilteredState<S>, Binding>
  none(): unknown {
    // `FALSE` absorbs the conditions of `where` before and after it.
    return derive(this, this.toFilteredChanges(addUserCondition(this.node.filters, falseNode)))
  }

  /** Selects all columns that the table has in the database, replacing fields under their keys; a query over `unionAll` rejects it, so name its columns instead. */
  select<S extends RecordQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    all: "*",
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: MergeSelection<S["result"], Selectable<S["table"]>>
        fieldTypes: SelectedFieldTypes<
          S["fieldTypes"],
          ColumnFieldTypes<S["table"], keyof S["table"]["columns"]>
        >
      }
    >,
    Binding
  >
  /** Selects the listed columns, replacing fields under their keys. */
  select<
    S extends RecordQueryState,
    Binding extends QueryBinding,
    const Keys extends ListedKeys<S["table"]>,
  >(
    this: SelectQuery<S, Binding>,
    ...keys: Keys
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: MergeSelection<S["result"], FieldsByName<ReadableRecord<S["table"]>, Keys>>
        fieldTypes: SelectedFieldTypes<
          S["fieldTypes"],
          FieldsByName<ReadableFieldTypes<S["table"]>, Keys>
        >
      }
    >,
    Binding
  >
  /**
   * Selects the expressions and nested queries returned by `callback`, replacing fields under their keys.
   *
   * `callback` receives the columns and the queries of the relations of the table.
   * Each expression is decoded with its type, so it must have one: a column, an operator result, or a fragment of `sql(type)`.
   * A nested query is unbound, such as a query of a relation, or bound to the `Db` that runs the query; its rows become the value of its field as they become the result of an executed query.
   */
  select<S extends RecordQueryState, Binding extends QueryBinding, Sel extends Selection>(
    this: SelectQuery<S, Binding>,
    // An intersection rather than one alias of both, so that queries of one table compare the same column references.
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: MergeSelection<
          S["result"],
          S["aggregate"] extends Grouped ? GroupSelectionResult<Sel> : SelectionResult<Sel>
        >
        uses: S["uses"] | SelectionUses<Sel>
        fieldTypes: SelectedFieldTypes<S["fieldTypes"], SelectionFieldTypes<Sel>>
      }
    >,
    Binding
  >
  /**
   * Selects the listed columns and the fields returned by `callback`, replacing fields under their keys, as calls of `select` with each argument one after another.
   *
   * `"*"` selects all columns that the table has in the database; a query over `unionAll` rejects it.
   */
  select<
    S extends RecordQueryState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
    Sel extends Selection,
  >(
    this: SelectQuery<S, Binding>,
    ...args: [
      ...keys: Keys,
      callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
    ]
  ): SelectQuery<
    ChangeState<
      S,
      {
        // Written out rather than as two changes of the state, which would cost more instantiations.
        result: MergeSelection<
          MergeSelection<S["result"], RecordFromSelectionKeys<S["table"], Keys>>,
          S["aggregate"] extends Grouped ? GroupSelectionResult<Sel> : SelectionResult<Sel>
        >
        uses: S["uses"] | SelectionUses<Sel>
        fieldTypes: SelectedFieldTypes<
          FieldTypesAfterSelectionKeys<S["fieldTypes"], S["table"], Keys>,
          SelectionFieldTypes<Sel>
        >
      }
    >,
    Binding
  >
  /**
   * Selects the listed columns, such as computed ones, beside `"*"`, replacing fields under their keys.
   *
   * `"*"` selects all columns that the table has in the database; a query over `unionAll` rejects it.
   */
  select<
    S extends RecordQueryState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
  >(
    this: SelectQuery<S, Binding>,
    ...keys: Keys
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: MergeSelection<S["result"], RecordFromSelectionKeys<S["table"], Keys>>
        fieldTypes: FieldTypesAfterSelectionKeys<S["fieldTypes"], S["table"], Keys>
      }
    >,
    Binding
  >
  // The reasons for the overloads and their order are in contributing/decisions/queries/keys-before-a-callback-of-select.md.
  // The last two are for errors: TypeScript reports the error of the last overload that takes as many arguments.
  // The first of them lists the columns in the error of an unknown last key, which the overload of keys and a callback would report as not a callback.
  select<
    S extends RecordQueryState,
    Binding extends QueryBinding,
    const Keys extends SelectionKeys<S["table"]>,
  >(
    this: SelectQuery<S, Binding>,
    ...args: [
      ...keys: Keys,
      callback:
        // In place, since the error would show the name of an alias instead of the keys.
        | "*"
        | (ReadableKey<S["table"]> & string)
        | (((columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Selection) &
            AmbiguousSelection),
    ]
  ): never
  // The overload of a callback alone is repeated for the error to point at a wrong field of the callback.
  select<S extends RecordQueryState, Binding extends QueryBinding, Sel extends Selection>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => Sel,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: MergeSelection<
          S["result"],
          S["aggregate"] extends Grouped ? GroupSelectionResult<Sel> : SelectionResult<Sel>
        >
        uses: S["uses"] | SelectionUses<Sel>
        fieldTypes: SelectedFieldTypes<S["fieldTypes"], SelectionFieldTypes<Sel>>
      }
    >,
    Binding
  >
  select(...args: unknown[]): unknown {
    this.rejectValue("select")
    return derive(this, {
      projections: mergeProjections(this.node.projections, this.node.from, args, this.context),
    })
  }

  /** Removes all selected fields and keeps the other clauses. */
  clearSelect<S extends RecordQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<ChangeState<S, { result: EmptyRecord; fieldTypes: EmptyRecord }>, Binding>
  clearSelect(): unknown {
    this.rejectValue("clearSelect")
    return derive(this, { projections: [] })
  }

  /**
   * Limits the query to one row and returns the row instead of an array; without a row, it rejects with `NotFoundError` unless `optional` or `nullable` makes the query resolve to `undefined` or `null`.
   * When a required relation still guarantees the row, such as of `field.form`, it rejects with `RequiredRelationError` instead.
   *
   * A query of one row stays as it is.
   */
  take<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<ChangeState<S, { rows: OneRow<S["rows"]> }>, Binding>
  take(): unknown {
    return this.deriveTaken({})
  }

  /**
   * Filters the query by the values of the primary key of the table, in the order of its columns, and returns the row instead of an array, as `where` followed by `take`, but without a limit, except in a query with joins, whose first row it takes.
   *
   * An ordinary key requires a defined value that encodes to a value other than SQL NULL. A custom equality operator takes its own non-null operand.
   * Without a row, it rejects with `NotFoundError` unless `optional` or `nullable` makes the query resolve to `undefined` or `null`; `exists` after it resolves to `false` instead.
   * To insert the record of the key or update the existing one, call `upsert` right after it, on a query of a table without other clauses.
   */
  find<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    ...values: PrimaryKeyValues<S["table"]>
  ): SelectQuery<FoundState<S, PrimaryKeyColumn<S["table"]>>, Binding>
  find(...values: readonly unknown[]): unknown {
    return this.takeWhere(toPrimaryKeyValues(this.table, values))
  }

  /**
   * Filters the query by the values of the columns of one key of the table, primary or unique, and returns the row instead of an array, as `where` followed by `take`, but without a limit, except in a query with joins, whose first row it takes.
   *
   * It cannot use a key that is unique only among the records that are not deleted with `includeDeleted` or `onlyDeleted`; filter with `where` instead.
   * An ordinary key requires a defined value that encodes to a value other than SQL NULL. A custom equality operator takes its own non-null operand.
   * Without a row, it rejects with `NotFoundError` unless `optional` or `nullable` makes the query resolve to `undefined` or `null`; `exists` after it resolves to `false` instead.
   * To insert the record of the key or update the existing one, call `upsert` right after it, on a query of a table without other clauses.
   */
  findBy<
    S extends SelectQueryState,
    Binding extends QueryBinding,
    K extends keyof S["table"]["columns"] & string,
  >(
    this: SelectQuery<S, Binding>,
    // A mapped type rather than an alias, so that errors show the columns and their values rather than the table.
    values: { readonly [C in K]: KeyValue<S["table"], C> } & KeyCheck<S["table"], K>,
  ): SelectQuery<FoundState<S, K>, Binding>
  findBy(values: unknown): unknown {
    const key = toKeyValues(this.table, values)
    return this.takeWhere(key, findScopedKey(this.node, key))
  }

  /**
   * Replaces the selected fields with a column, limits the query to one row, and returns the value of the column instead of a record.
   *
   * Without a row, it rejects with `NotFoundError`, or with `RequiredRelationError` when a required relation still guarantees the row, such as of `field.form`.
   * An optional or nullable query resolves to `undefined` without a row instead.
   * A `NULL` value is `null`, or the value that the type of the value decodes `NULL` to.
   */
  get<
    S extends UnconvertedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(
    this: SelectQuery<S, Binding>,
    key: K,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: TypeOutput<ScalarColumnType<S["table"], K>>
        valueType: ColumnTypesOf<ScalarColumnType<S["table"], K>>["valueType"]
        rows: OneValueRows<S["rows"]>
        value: true
      }
    >,
    Binding
  >
  /**
   * Replaces the selected fields with the expression returned by `callback`, limits the query to one row, and returns the value of the expression instead of a record.
   *
   * `callback` receives the columns and the queries of the relations of the table.
   * It may return a query of one value, such as of an aggregate of related records, which gives `NULL` without its row.
   * Without a row, it rejects with `NotFoundError`, or with `RequiredRelationError` when a required relation still guarantees the row, such as of `field.form`.
   * An optional or nullable query resolves to `undefined` without a row instead.
   * A `NULL` value is `null`, or the value that the type of the value decodes `NULL` to.
   */
  get<S extends UnconvertedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: S["aggregate"] extends Grouped ? GroupOperandValue<E> : OperandValue<E>
        valueType: SelectedOperandType<E>
        rows: OneValueRows<S["rows"]>
        value: true
        uses: S["uses"] | OperandUses<E>
      }
    >,
    Binding
  >
  get(arg: unknown): unknown {
    this.rejectMapped("get")
    this.rejectAggregate("get")
    // The changes of `pluck` followed by `take`.
    return this.deriveTaken({
      projections: [projectValue(this.node.from, arg, "get", this.context)],
      value: true,
      rows: toValueRows(this.node.rows),
    })
  }

  /**
   * Replaces the selected fields with a column and returns the value of the column of each row instead of a record.
   *
   * It keeps whether the query returns an array or one value, such as after `take`, and how it handles a missing row, except that a nullable query resolves to `undefined` without a row.
   */
  pluck<
    S extends UnconvertedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(
    this: SelectQuery<S, Binding>,
    key: K,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: TypeOutput<ScalarColumnType<S["table"], K>>
        valueType: ColumnTypesOf<ScalarColumnType<S["table"], K>>["valueType"]
        rows: ValueRows<S["rows"]>
        value: true
      }
    >,
    Binding
  >
  /**
   * Replaces the selected fields with the expression returned by `callback` and returns the value of the expression for each row instead of a record.
   *
   * `callback` receives the columns and the queries of the relations of the table.
   * It may return a query of one value, such as of an aggregate of related records, which gives `NULL` without its row.
   * It keeps whether the query returns an array or one value, such as after `take`, and how it handles a missing row, except that a nullable query resolves to `undefined` without a row.
   */
  pluck<S extends UnconvertedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: S["aggregate"] extends Grouped ? GroupOperandValue<E> : OperandValue<E>
        valueType: SelectedOperandType<E>
        rows: ValueRows<S["rows"]>
        value: true
        uses: S["uses"] | OperandUses<E>
      }
    >,
    Binding
  >
  pluck(arg: unknown): unknown {
    this.rejectMapped("pluck")
    this.rejectAggregate("pluck")
    return derive(this, {
      projections: [projectValue(this.node.from, arg, "pluck", this.context)],
      value: true,
      rows: toValueRows(this.node.rows),
    })
  }

  // An aggregate query always has its row, so no relation needs to guarantee it, and a filter keeps its rows mode.
  /**
   * Replaces the selected fields with the number of rows of the query and returns the number instead of the rows.
   *
   * It keeps the filters and ignores the order; with `limit` or `offset`, it counts the rows of that page, after `groupBy`, the groups, after `distinct`, the distinct rows of the selected fields, and after `distinctOn`, the first rows.
   */
  count<S extends UnaggregatedQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<CountState<S>, Binding>
  /** Replaces the selected fields with the number of the values of the column other than `NULL` among the rows of the query and returns it instead of the rows. */
  count<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<CountState<S>, Binding>
  /**
   * Replaces the selected fields with the number of the values other than `NULL` of the expression returned by `callback` among the rows of the query and returns it instead of the rows.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  count<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends ScalarOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandAggregateState<S, number, CountValueType, E>, Binding>
  count(arg?: unknown): unknown {
    if (arg !== undefined) {
      return this.aggregateBy("count", arg)
    }
    this.rejectAggregation("count")
    return this.deriveAggregate(countProjection)
  }

  /** Replaces the selected fields with the number of the distinct values of the column other than `NULL` among the rows of the query and returns it instead of the rows. */
  countDistinct<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<CountState<S>, Binding>
  /**
   * Replaces the selected fields with the number of the distinct values other than `NULL` of the expression returned by `callback` among the rows of the query and returns it instead of the rows.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  countDistinct<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    E extends ScalarOperand,
  >(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandAggregateState<S, number, CountValueType, E>, Binding>
  countDistinct(arg: unknown): unknown {
    return this.aggregateBy("countDistinct", arg)
  }

  /**
   * Replaces the selected fields with the smallest value of the column among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  min<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with the smallest value of the expression returned by `callback` among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  min<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandValueAggregateState<S, E>, Binding>
  min(arg: unknown): unknown {
    return this.aggregateBy("min", arg)
  }

  /**
   * Replaces the selected fields with the largest value of the column among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  max<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with the largest value of the expression returned by `callback` among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  max<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandValueAggregateState<S, E>, Binding>
  max(arg: unknown): unknown {
    return this.aggregateBy("max", arg)
  }

  /**
   * Replaces the selected fields with the sum of the values of the column among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  sum<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ComputedColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with the sum of the values of the expression returned by `callback` among the rows of the query and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  sum<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<ComputedOperandAggregateState<S, E>, Binding>
  sum(arg: unknown): unknown {
    return this.aggregateBy("sum", arg)
  }

  /**
   * Replaces the selected fields with the average of the values of the column among the rows of the query and returns it instead of the rows; for `bigint` values, average an expression of a type that can represent fractional values.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  avg<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ComputedColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with the average of the values of the expression returned by `callback` among the rows of the query and returns it instead of the rows; for `bigint` values, average an expression of a type that can represent fractional values.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  avg<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<ComputedOperandAggregateState<S, E>, Binding>
  avg(arg: unknown): unknown {
    return this.aggregateBy("avg", arg)
  }

  /**
   * Replaces the selected fields with whether every value of the Boolean column other than `NULL` among the rows of the query is true and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  every<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with whether every value other than `NULL` of the Boolean expression returned by `callback` among the rows of the query is true and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  every<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandValueAggregateState<S, E>, Binding>
  every(arg: unknown): unknown {
    return this.aggregateBy("every", arg)
  }

  /**
   * Replaces the selected fields with whether any value of the Boolean column among the rows of the query is true and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  some<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(this: SelectQuery<S, Binding>, key: K): SelectQuery<ColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with whether any value of the Boolean expression returned by `callback` among the rows of the query is true and returns it instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  some<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
  ): SelectQuery<OperandValueAggregateState<S, E>, Binding>
  some(arg: unknown): unknown {
    return this.aggregateBy("some", arg)
  }

  /**
   * Replaces the selected fields with the values of the text column other than `NULL` among the rows of the query, joined with `delimiter` in the order of the query, and returns them instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   */
  stringAgg<
    S extends UnaggregatedQueryState,
    Binding extends QueryBinding,
    K extends ReadableKey<S["table"]> & string,
  >(
    this: SelectQuery<S, Binding>,
    key: K,
    delimiter: string,
  ): SelectQuery<ComputedColumnAggregateState<S, K>, Binding>
  /**
   * Replaces the selected fields with the values other than `NULL` of the text expression returned by `callback` among the rows of the query, joined with `delimiter` in the order of the query, and returns them instead of the rows.
   * Without values other than `NULL`, it returns what its type decodes `NULL` to.
   *
   * `callback` receives the columns and the queries of the relations of the table and returns an expression or a query of one value.
   */
  stringAgg<S extends UnaggregatedQueryState, Binding extends QueryBinding, E extends TypedOperand>(
    this: SelectQuery<S, Binding>,
    callback: (columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>) => E,
    delimiter: string,
  ): SelectQuery<ComputedOperandAggregateState<S, E>, Binding>
  stringAgg(arg: unknown, delimiter: string): unknown {
    return this.aggregateBy("stringAgg", arg, delimiter)
  }

  // Like an aggregate query, it always has its row, so no relation needs to guarantee it, and a filter keeps its rows mode.
  /**
   * Replaces the selected fields with whether the query has a row and returns it instead of the rows, such as to filter by related records in `where`.
   *
   * It keeps the filters, the limit, and the offset, and ignores the order; after `groupBy`, it tells whether the query has a group, and after `distinct` and `distinctOn`, it checks the distinct rows and the first rows.
   * After a method of one row, such as `find` or `take`, it resolves to `false` without the row rather than rejecting with `NotFoundError`.
   */
  exists<S extends UnaggregatedQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<AggregateState<S, boolean, ExistsValueType>, Binding>
  exists(): unknown {
    this.rejectAggregation("exists")
    return this.deriveAggregate(getExistsProjection())
  }

  /**
   * Replaces a `NULL` value of a query of values, such as one made by `get`, `pluck`, or an aggregate, with `fallback`, such as `0` for a sum without rows.
   *
   * `fallback` is a value that the type of the value accepts, an expression of its values, such as a column of the row of a parent query, or a query of one such value.
   * A missing row stays missing: an optional query still resolves to `undefined` without a row.
   */
  coalesce<
    S extends CoalesceQueryState,
    Binding extends QueryBinding,
    const F extends Operand<S["result"], S["valueType"]["input"], QueryMapping<S>>,
  >(this: SelectQuery<S, Binding>, fallback: F): SelectQuery<CoalescedState<S, F>, Binding>
  coalesce(fallback: unknown): unknown {
    this.rejectMapped("coalesce")
    const { node } = this
    if (!node.value) {
      throw new Error(
        "coalesce applies only to a query of values, such as one made by get, pluck, or an aggregate",
      )
    }
    return derive(this, {
      projections: [coalesceValue(node.projections[0] as ScalarProjection, fallback)],
    })
  }

  /**
   * Returns an expression of the value of a query of one value, such as of `get` or of an aggregate, with the operators of its type, such as `form.fields.count().expr().gt(3)`.
   *
   * Without a row, the expression is `NULL`, and the query does not reject.
   */
  expr<Q extends QueryOf<ExpressionQueryState>>(
    this: Q,
  ): Expression<
    ScalarQueryValue<Q>,
    StateOf<Q>["valueType"]["operators"],
    TypedOperandInput<Q>,
    ScalarMapping<StateOf<Q>>
  >
  expr(): unknown {
    // The method of `operandNode` rejects a query other than of one value, whose only projection has the type of the value.
    const value = this[operandNode]()
    return toExpression(value, (this.node.projections[0] as ScalarProjection).type)
  }

  // Grouping changes the values of aggregates selected before it as well as those selected afterwards.
  /** Groups the rows by the listed columns, after the keys of earlier calls, so that the query gives one row of each group, whose fields are its keys and the aggregates of its rows, such as `sum(field.position)`. */
  groupBy<S extends UnconvertedQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    ...keys: (ReadableKey<S["table"]> & string)[]
  ): SelectQuery<GroupedState<S>, Binding>
  /**
   * Groups the rows by the keys returned by `callback`, after the keys of earlier calls, so that the query gives one row of each group, whose fields are its keys and the aggregates of its rows, such as `sum(field.position)`.
   *
   * `callback` receives the columns with the queries of the relations of the table, and the fields selected so far, and returns an expression or a query of one value, or an array of them.
   * A selected field groups by the value of the field; a field of nested rows or a fixed field cannot be grouped by.
   * Methods that choose rows and read values, such as `limit`, `take`, and `pluck`, apply to the groups, and an aggregate method aggregates them, such as `count` for the number of the groups.
   * The query cannot take a row lock, `update`, or `delete`.
   */
  groupBy<S extends RecordQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    callback: (
      // An intersection rather than one alias of both, as for the callback of `select`.
      columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>,
      selected: SelectedRefs<S["result"]>,
    ) => GroupTerms,
  ): SelectQuery<GroupedState<S>, Binding>
  /**
   * Groups the rows of a query made by `get` or `pluck` by the keys returned by `callback`, after the keys of earlier calls.
   *
   * `callback` receives the columns with the queries of the relations of the table, and the expression of the value, and returns what `groupBy` of a query of records takes.
   */
  groupBy<S extends UnaggregatedValueQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    callback: (
      columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>,
      value: AnyExpression<S["result"]>,
    ) => GroupTerms,
  ): SelectQuery<GroupedState<S>, Binding>
  groupBy(...args: unknown[]): unknown {
    this.rejectMapped("groupBy")
    this.rejectAggregate("groupBy")
    if (this.node.lock !== undefined) {
      throw new Error(
        "groupBy cannot be used after a row lock, since a group comes from several rows of the table",
      )
    }
    return derive(this, { groupBy: addGroupKeys("groupBy", this.node, this.context, args) })
  }

  // A query whose row no relation guarantees keeps its state, as for `where`.
  /**
   * Filters the groups of a query of `groupBy` by what `where` takes, such as an aggregate of a group, combined with `AND` with the previous conditions of the groups; `where` keeps filtering the rows of the groups.
   *
   * A callback also receives the fields selected so far, such as `having((submission, selected) => selected.submissions.gt(1))`, or the value of a query made by `get` or `pluck`.
   */
  having<Q extends QueryOf<UnguaranteedQueryState>>(
    this: Q,
    filter: QueryHavingFilter<StateOf<Q>>,
  ): Q
  /**
   * Filters the groups of a query of `groupBy` by what `where` takes, such as an aggregate of a group, combined with `AND` with the previous conditions of the groups; `where` keeps filtering the rows of the groups.
   *
   * A callback also receives the fields selected so far, or the value of a query made by `get` or `pluck`.
   * A query of the record of a required relation, such as `field.form`, resolves to `null` without a group that passes the filter, or to `undefined` after `get` or `pluck`.
   */
  having<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    filter: QueryHavingFilter<S>,
  ): SelectQuery<FilteredState<S>, Binding>
  having(filter: WhereFilter<AnyRowSource>): unknown {
    return derive(this, {
      having: addHaving(this.node, filter, this.context),
      rows: this.getFilteredRows(),
      guaranteed: false,
    })
  }

  // Calls that name only columns skip the check of the keys of selected fields (contributing/decisions/queries/mixed-sort-keys.md).
  /**
   * Sorts rows by column keys, in ascending order, and objects of columns with directions, such as `{ createdAt: "desc" }`, in argument order, after the sort keys of earlier calls.
   *
   * If a column and a selected field have the same key, it names the column; a query over the rows of `from(query)` or `unionAll` rejects a key under which each query that it reads selects a value and another field is selected in its place.
   */
  orderBy<Q extends AnySelectQuery>(this: Q, ...args: OrderColumnKey<StateOf<Q>["table"]>[]): Q
  // Separate overloads for single callbacks cost more when a second orderBy call adds a column.
  /**
   * Sorts rows by keys of columns and of the fields selected so far, objects mapping keys to sort directions, and callbacks in argument order, after the sort keys of earlier calls.
   *
   * If a column and a selected field have the same key, it names the column; a query over the rows of `from(query)` or `unionAll` rejects a key under which each query that it reads selects a value and another field is selected in its place.
   * Each callback receives the columns and relations of the table and the fields selected so far.
   * It returns an expression or a query of one value, sorted in ascending order, a sort key made with `asc`, `desc`, or `orderBy`, or an array of these.
   * A selected field sorts by the value of the field, also when it changes from row to row, such as `random()`; a field of nested rows cannot be sorted by.
   */
  orderBy<Q extends QueryOf<RecordQueryState>>(
    this: Q,
    ...args: (
      | OrderKey<StateOf<Q>["table"], OrderFields<StateOf<Q>["result"]>>
      | ((
          // An intersection rather than one alias of both, as for the callback of `select`.
          columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
          selected: SelectedRefs<StateOf<Q>["result"]>,
        ) => OrderTerms)
    )[]
  ): Q
  /**
   * Sorts values by column keys, objects of columns with directions, and callbacks in argument order, after the sort keys of earlier calls.
   *
   * Each callback receives the columns and relations of the table and the expression of the value.
   * It returns an expression or a query of one value, sorted in ascending order, a sort key made with `asc`, `desc`, or `orderBy`, or an array of these.
   */
  orderBy<Q extends QueryOf<ValueQueryState>>(
    this: Q,
    ...args: (
      | OrderKey<StateOf<Q>["table"]>
      | ((
          columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
          value: AnyExpression<StateOf<Q>["result"]>,
        ) => OrderTerms)
    )[]
  ): Q
  // Keep callbacks in the last overload so a misspelled column after one does not leave its parameter untyped.
  /**
   * Sorts rows by column keys, objects of columns with directions, and callbacks in argument order, after the sort keys of earlier calls.
   *
   * Each callback can use the columns and relations of the table, even after `map`.
   * It returns an expression or a query of one value, sorted in ascending order, a sort key made with `asc`, `desc`, or `orderBy`, or an array of these.
   */
  orderBy<Q extends AnySelectQuery>(
    this: Q,
    ...args: (
      | OrderKey<StateOf<Q>["table"]>
      | ((
          columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
        ) => OrderTerms)
    )[]
  ): Q
  orderBy(...args: unknown[]): unknown {
    return derive(this, { orderBy: addOrder(this.node, this.context, args) })
  }

  /** Returns at most `count` rows of a query of many rows, replacing an earlier limit. */
  limit<Q extends QueryOf<ManyRowsQueryState>>(this: Q, count: number): Q
  limit(count: number): unknown {
    return derive(this, { limit: createPageCount(this.node, "limit", count) })
  }

  /** Skips the first `count` rows of a query of many rows, replacing an earlier offset. */
  offset<Q extends QueryOf<ManyRowsQueryState>>(this: Q, count: number): Q
  offset(count: number): unknown {
    return derive(this, { offset: createPageCount(this.node, "offset", count) })
  }

  // A query whose row no relation guarantees keeps its state, as for `where`.
  /**
   * Keeps the rows that come after `values` in the order of the query, such as the records of a list after the last one of its previous page: a filter by the values that the query sorts by when it is called, combined with `AND` with the previous ones.
   *
   * `values` holds them under the keys of the columns and the selected fields, among other properties, such as a record of the query or the columns of the row of a parent query.
   * For a column of the table, it can have the key of the column or of its selected field; for another value, such as a joined column, only that of the selected field.
   * A query over the rows of `from(query)` or `unionAll` cannot compare a value under a key that its `orderBy` rejects, except an expression for the column that it sorts by.
   * A value is what `where` compares the column or the field with; the value that a nullable column passes as `NULL`, such as `null`, stands for its rows of `NULL`.
   * It leaves out the rows whose values are equal to `values`, so sort by columns that tell every row apart.
   * The order, the limit, and the offset apply to the rows that it keeps, and sort keys added after it do not change it.
   * The query must sort only by columns of its table and selected fields without aggregates and queries, optionally with `isNull()`, `isNotNull()`, or their negations right before the value, such as `[row.score.isNull(), row.score, row.id]` for an index of both, and cannot use `distinctOn`.
   */
  after<Q extends QueryOf<UnguaranteedQueryState>>(
    this: Q,
    values: SortKeyValues<StateOf<Q>["table"], SelectedFieldTypesOf<StateOf<Q>["fieldTypes"]>>,
  ): Q
  /**
   * Keeps the rows that come after `values` in the order of the query, such as the records of a list after the last one of its previous page: a filter by the values that the query sorts by when it is called, combined with `AND` with the previous ones.
   *
   * `values` holds them under the keys of the columns and the selected fields, among other properties, such as a record of the query or the columns of the row of a parent query.
   * For a column of the table, it can have the key of the column or of its selected field; for another value, such as a joined column, only that of the selected field.
   * A query over the rows of `from(query)` or `unionAll` cannot compare a value under a key that its `orderBy` rejects, except an expression for the column that it sorts by.
   * A value is what `where` compares the column or the field with; the value that a nullable column passes as `NULL`, such as `null`, stands for its rows of `NULL`.
   * It leaves out the rows whose values are equal to `values`, so sort by columns that tell every row apart.
   * The order, the limit, and the offset apply to the rows that it keeps, and sort keys added after it do not change it.
   * The query must sort only by columns of its table and selected fields without aggregates and queries, optionally with `isNull()`, `isNotNull()`, or their negations right before the value, such as `[row.score.isNull(), row.score, row.id]` for an index of both, and cannot use `distinctOn`.
   * A query of the record of a required relation, such as `field.form`, resolves to `null` without a record that passes the filter, or to `undefined` after `get` or `pluck`.
   */
  after<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    values: SortKeyValues<S["table"], SelectedFieldTypesOf<S["fieldTypes"]>>,
  ): SelectQuery<FilteredState<S>, Binding>
  after(values: unknown): unknown {
    return this.filterByKeyset("after", values)
  }

  /**
   * Keeps the rows that come before `values` in the order of the query, as `after` keeps those after them, without reversing the order.
   *
   * To get the previous record, call `reverseOrderBy(query).after(values).take().optional()`.
   */
  before<Q extends QueryOf<UnguaranteedQueryState>>(
    this: Q,
    values: SortKeyValues<StateOf<Q>["table"], SelectedFieldTypesOf<StateOf<Q>["fieldTypes"]>>,
  ): Q
  /**
   * Keeps the rows that come before `values` in the order of the query, as `after` keeps those after them, without reversing the order.
   *
   * To get the previous record, call `reverseOrderBy(query).after(values).take().optional()`.
   * A query of the record of a required relation, such as `field.form`, resolves to `null` without a record that passes the filter, or to `undefined` after `get` or `pluck`.
   */
  before<S extends SelectQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    values: SortKeyValues<S["table"], SelectedFieldTypesOf<S["fieldTypes"]>>,
  ): SelectQuery<FilteredState<S>, Binding>
  before(values: unknown): unknown {
    return this.filterByKeyset("before", values)
  }

  // It keeps the state, as `orderBy` and `limit` do, so that a conditional call can assign the query back to its variable and gives no union of states that `select` rejects.
  /**
   * Removes the duplicate rows of a query of many rows, such as of `pluck` for `in`, comparing the fields that the query selects, also those selected after it.
   *
   * Sort the query only by its selected fields.
   * The query cannot select nested rows, which `distinct` cannot compare.
   * The aggregate methods and `exists` after it read the distinct rows of the fields selected before them, and an aggregate method takes only a selected column or expression.
   */
  distinct<Q extends QueryOf<ManyRowsQueryState>>(this: Q): Q
  distinct(): unknown {
    // Rows `one` must find a second row to reject it, which `distinct` could hide, as a limit would.
    if (this.node.rows !== "many") {
      throw new Error("distinct applies only to a query of many rows")
    }
    if (this.node.distinctOn.length > 0) {
      throw new Error("distinct cannot be used after distinctOn, which compares only its keys")
    }
    if (this.node.lock !== undefined) {
      throw new Error(
        "distinct cannot be used after a row lock, since a row without duplicates comes from several rows of the table",
      )
    }
    return derive(this, { distinct: true })
  }

  // It keeps the state, as `distinct` and `groupBy` do, so that a conditional call can assign the query back to its variable.
  /**
   * Keeps the first row of each group of the rows of a query of many rows with equal values of the keys returned by `callback`, after the keys of earlier calls, such as the latest submission of each user.
   *
   * `callback` receives the columns with the queries of the relations of the table, and the fields selected so far, and returns an expression or a query of one value, or an array of them; a field of nested rows or a fixed field cannot be a key.
   * Sort the query by the keys first, then by the order that chooses the first row of each group; the rows keep that order.
   * To sort by a key of an expression, select it and take it from the second parameter of the callbacks of `distinctOn` and `orderBy`.
   * The aggregate methods and `exists` after it read the first rows, such as `count` for the number of the groups.
   */
  distinctOn<Q extends QueryOf<RecordQueryState & ManyRowsQueryState>>(
    this: Q,
    callback: (
      // An intersection rather than one alias of both, as for the callback of `select`.
      columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
      selected: SelectedRefs<StateOf<Q>["result"]>,
    ) => GroupTerms,
  ): Q
  /**
   * Keeps the first value of each group of the values of a query made by `pluck` with equal values of the keys returned by `callback`, after the keys of earlier calls.
   *
   * `callback` receives the columns with the queries of the relations of the table, and the expression of the value, and returns what `distinctOn` of a query of records takes.
   */
  distinctOn<Q extends QueryOf<ValueQueryState & ManyRowsQueryState>>(
    this: Q,
    callback: (
      columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
      value: AnyExpression<StateOf<Q>["result"]>,
    ) => GroupTerms,
  ): Q
  /**
   * Keeps the first row of each group of the rows of a query that `map` converts with equal values of the keys returned by `callback`, after the keys of earlier calls.
   *
   * `callback` receives the columns with the queries of the relations of the table, and returns what `distinctOn` of a query of records takes.
   */
  distinctOn<Q extends QueryOf<MappedQueryState & ManyRowsQueryState>>(
    this: Q,
    callback: (
      columns: ColumnRefs<StateOf<Q>["table"]> & RelationRefs<StateOf<Q>["schema"]>,
    ) => GroupTerms,
  ): Q
  /**
   * Keeps the first row of each group of the rows of a query of many rows with equal values of the listed columns, after the keys of earlier calls, such as the latest submission of each user.
   *
   * Sort the query by the keys first, then by the order that chooses the first row of each group; the rows keep that order.
   */
  distinctOn<Q extends QueryOf<ManyRowsQueryState>>(
    this: Q,
    ...keys: (ReadableKey<StateOf<Q>["table"]> & string)[]
  ): Q
  distinctOn(...args: unknown[]): unknown {
    const { node } = this
    // Rows `one` must find a second row to reject it, which `distinctOn` could hide, as `distinct` could.
    if (node.rows !== "many") {
      throw new Error("distinctOn applies only to a query of many rows")
    }
    if (node.distinct) {
      throw new Error(
        "distinctOn cannot be used after distinct, which compares every selected field",
      )
    }
    if (node.lock !== undefined) {
      throw new Error(
        "distinctOn cannot be used after a row lock; PostgreSQL does not allow row locks with DISTINCT ON",
      )
    }
    if (node.keyset) {
      throw new Error(
        "distinctOn cannot be used with after or before, which filter the rows before distinctOn chooses the first row of each group",
      )
    }
    return derive(this, { distinctOn: addGroupKeys("distinctOn", node, this.context, args) })
  }

  // They keep the state, as `distinct` does, so that a conditional call can assign the query back to its variable.
  /**
   * Locks the rows of the query until its transaction ends, so that code can read a row and then update it based on the values it read: another transaction waits to change or lock them.
   *
   * It replaces an earlier lock of the query, and reaches no other query: lock the records of a nested query by calling it there.
   * Without `options`, the query waits for the rows that another transaction has locked.
   *
   * It requires a transaction, unless the query is part of a mutation, such as of its filter.
   * The query cannot use `distinct`, `distinctOn`, or `groupBy`, and the aggregate methods and `exists` reject it after the lock.
   */
  forUpdate<Q extends QueryOf<UnaggregatedQueryState>>(this: Q, options?: RowLockOptions): Q
  forUpdate(options?: RowLockOptions): unknown {
    return derive(this, { lock: createRowLock(this.node, "forUpdate", "UPDATE", options) })
  }

  /**
   * Locks the rows of the query as `forUpdate` does, but lets other transactions insert records that refer to them.
   *
   * Use it when the transaction only updates columns outside the keys of the rows.
   */
  forNoKeyUpdate<Q extends QueryOf<UnaggregatedQueryState>>(this: Q, options?: RowLockOptions): Q
  forNoKeyUpdate(options?: RowLockOptions): unknown {
    return derive(this, {
      lock: createRowLock(this.node, "forNoKeyUpdate", "NO KEY UPDATE", options),
    })
  }

  /** Keeps the rows of the query from changing until its transaction ends, as `forUpdate` does, while other transactions read and share-lock them too. */
  forShare<Q extends QueryOf<UnaggregatedQueryState>>(this: Q, options?: RowLockOptions): Q
  forShare(options?: RowLockOptions): unknown {
    return derive(this, { lock: createRowLock(this.node, "forShare", "SHARE", options) })
  }

  /** Keeps the rows of the query from being deleted or changing their keys until its transaction ends, as `forUpdate` does, while other transactions change their other columns, including that of soft delete. */
  forKeyShare<Q extends QueryOf<UnaggregatedQueryState>>(this: Q, options?: RowLockOptions): Q
  forKeyShare(options?: RowLockOptions): unknown {
    return derive(this, { lock: createRowLock(this.node, "forKeyShare", "KEY SHARE", options) })
  }

  /** Makes a query of one row, such as one of `take` or `get`, resolve to `undefined` without a row. */
  optional<S extends OneRowQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<ChangeState<S, { rows: "optional"; guaranteed: false }>, Binding>
  optional(): unknown {
    return this.changeOneRow("optional", "optional")
  }

  /**
   * Makes a query of one record, such as one of `take`, resolve to `null` without a row.
   *
   * A value of `get` or `pluck` is never `null` for a missing row, which would read as a `NULL` value, so a query of values does not accept it, unless `map` converts them, and after `get` or `pluck` the query resolves to `undefined` without a row.
   */
  nullable<S extends OneRecordQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<ChangeState<S, { rows: "nullable"; guaranteed: false }>, Binding>
  nullable(): unknown {
    // The result of `map` is no value of a column, so `null` does not read as `NULL`.
    if (this.node.value && this.node.conversion === undefined) {
      throw new Error(
        "nullable applies only to a query of records; use optional after get, pluck, or an aggregate",
      )
    }
    return this.changeOneRow("nullable", "nullable")
  }

  /** Makes a query of one row, such as one of `optional` or `nullable`, reject without a row. */
  required<S extends OneRowQueryState, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
  ): SelectQuery<ChangeState<S, { rows: "one"; guaranteed: false }>, Binding>
  required(): unknown {
    return this.changeOneRow("required", "one")
  }

  /**
   * Inserts a record into the table of a query without clauses, such as a table of a `Db`, and resolves to the number of the inserted rows, `1`.
   *
   * A column omitted or given as `undefined` gets its default, so only columns with a default, of `hasDefault` or `default`, and nullable columns may be omitted.
   * A value is what the type of its column takes, `null` for `NULL`, an expression, such as a `sql` fragment, or a query of one value, which gives `NULL` without its row.
   * A column that is not nullable takes a query that requires its row, such as one of `get` without `optional`, and whose value is never `NULL`.
   * Select the fields that it returns after it, such as `insert(values).get("id")`.
   * To handle a conflict of the record with an existing one on a key, call `onConflict` right after `insert`.
   */
  insert<S extends QueryStateOf<AnyTable>, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    values: InsertValues<S["table"]>,
  ): MutationQuery<InitialInsertState<S["table"], S["schema"], "one">, Binding>
  insert(values: unknown): unknown {
    return createInsert(this, [values], "one", "insert")
  }

  /**
   * Inserts records into the table of a query without clauses, such as a table of a `Db`, in one statement, and resolves to the number of the inserted rows.
   *
   * A record takes the values that `insert` takes, and a column that a record omits gets its default.
   * Without records, it resolves as an insert of no rows, and a `Db` runs no statement.
   * Select the fields that it returns for the inserted rows after it, such as `insertMany(records).select("id", "email")`, and match them to the records by a key rather than by their order, which PostgreSQL does not guarantee.
   * To handle a conflict of a record with an existing one on a key, call `onConflict` right after `insertMany`.
   * A singleton table, which holds one row, takes `insert` or `upsert` instead.
   */
  insertMany<S extends QueryStateOf<AnyTable>, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    records: readonly InsertValues<S["table"]>[] & InsertManyCheck<S["table"]>,
  ): MutationQuery<InitialInsertState<S["table"], S["schema"], "many">, Binding>
  insertMany(records: readonly unknown[]): unknown {
    if (!Array.isArray(records)) {
      throw new TypeError("insertMany takes an array of records")
    }
    return createInsert(this, records, "many", "insertMany")
  }

  /**
   * Inserts the record of the key of `find` or `findBy` with `values`, or updates `values` of the existing record of the key, in one statement, and resolves to the number of the rows, `1`.
   *
   * `values` takes what `insert` takes, apart from the columns of the key; a column omitted or given as `undefined` gets its default when the record is inserted, and keeps its value when the record is updated, unless it has a default of updates.
   * Without a value other than `undefined`, it leaves the existing record unchanged, without locking it; on PostgreSQL versions older than 19, this requires `postgresVersion` of `createDatabase`, and a second statement reads the existing record.
   * Call it right after `find` or `findBy` of a query of a table without other clauses, such as filters, or on a query of a singleton table without clauses, such as `db.settings.upsert(values)`, to insert or update its row.
   * For a nullable column of the key, it takes a value that is not stored as `NULL`, also by `param`, rather than a query or another expression, which may be `NULL`, since `NULL` matches no existing record.
   * It rejects with `NotFoundError` for a deleted record of a table with soft delete, unless `includeDeleted` is applied before it.
   * By a key that is unique only among the records that are not deleted, it inserts a new record beside a deleted one instead, unless another unique index prevents it.
   * With such a key, `values` takes only `NULL` for the column of `softDelete`.
   * Select the fields that it returns after it, such as `upsert(values).get("id")`.
   * To update the existing record with other values than the inserted ones, such as to increment a counter, call `onConflict` after `insert` instead.
   */
  upsert<S extends FoundQueryState & QueryStateOf<AnyTable>, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    values: UpsertValues<S["table"], S["foundKey"]>,
  ): MutationQuery<InitialMutationState<S["table"], S["schema"], "one">, Binding>
  upsert(values: unknown): unknown {
    return createUpsert(this, values)
  }

  // Overloads rather than one signature that infers the values of a callback, which costs more for a callback.
  // The last overload takes a callback too, so that a call that matches no overload reports the error of its own form, and a value of `UpdateSet` applies.
  // It records no relations, as an object of values does not.
  // The first overload infers the callback rather than its values: the constraint of the callback types its body by the columns of the table, whereas a type parameter of the values would widen a literal of a column, such as of an enum, to `string` for every overload.
  // It costs less than a conditional type of a callback that infers its values, as `QueryWhereFilter` is for `where`.
  /**
   * Updates the rows that the filters of the query choose with the values that `callback` returns, and resolves to the number of the updated rows.
   *
   * `callback` receives the columns and the queries of the relations of the changed rows, such as to set a column from another one or from related records, and returns the values of the columns to update; a column omitted or given as `undefined` keeps its value, unless it has a default of updates and the update sets other columns.
   * A value is what `insert` takes as a value, such as a query of an aggregate of related records.
   * A query of `find` or `findBy` rejects with `NotFoundError` without its row, unless `optional` or `nullable` allows it.
   * A query without a filter must call `all` to update every row, unless it is a query of a singleton table, which updates its row.
   *
   * Values without a column to set change no row and lock none: the query reads the rows that it chooses instead, and resolves to their number or the fields selected after it.
   * Select the fields that it returns after it, with their values after the update, such as `update(callback).select("id")`.
   */
  update<
    S extends QueryStateOf<AnyTable>,
    Binding extends QueryBinding,
    F extends (
      columns: ColumnRefs<S["table"]> & RelationRefs<S["schema"]>,
    ) => UpdateValues<S["table"]>,
  >(
    this: SelectQuery<S, Binding>,
    callback: F,
  ): MutationQuery<
    InitialMutationState<S["table"], S["schema"], S["rows"], UpdateUses<ReturnType<F>>>,
    Binding
  >
  /**
   * Updates the rows that the filters of the query choose with the values of `set`, and resolves to the number of the updated rows.
   *
   * `set` gives the values of the columns to update, or is a callback that returns them; a column omitted or given as `undefined` keeps its value, unless it has a default of updates and the update sets other columns.
   * A value is what `insert` takes as a value.
   * A query of `find` or `findBy` rejects with `NotFoundError` without its row, unless `optional` or `nullable` allows it.
   * A query without a filter must call `all` to update every row, unless it is a query of a singleton table, which updates its row.
   *
   * Values without a column to set change no row and lock none: the query reads the rows that it chooses instead, and resolves to their number or the fields selected after it.
   * Select the fields that it returns after it, with their values after the update, such as `update(set).select("id")`.
   */
  update<S extends QueryStateOf<AnyTable>, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    set: UpdateSet<S["table"], S["schema"]>,
  ): MutationQuery<InitialMutationState<S["table"], S["schema"], S["rows"]>, Binding>
  update(set: unknown): unknown {
    return createUpdate(this, set)
  }

  /**
   * Deletes the rows that the filters of the query choose, and resolves to the number of the deleted rows.
   *
   * On a table with soft delete, it sets the column of `softDelete` to `now()` instead, with the defaults of updates, for the records that are not deleted, also after `includeDeleted` or `onlyDeleted`; `{ hard: true }` deletes the rows that the query chooses.
   * A query of `find` or `findBy` rejects with `NotFoundError` without its row, unless `optional` or `nullable` allows it.
   * A query without a filter must call `all` to delete every row, unless it is a query of a singleton table, which deletes its row.
   * Select the fields that it returns after it, such as `delete().pluck("id")`.
   */
  delete<S extends QueryStateOf<AnyTable>, Binding extends QueryBinding>(
    this: SelectQuery<S, Binding>,
    options?: DeleteOptions,
  ): MutationQuery<InitialMutationState<S["table"], S["schema"], S["rows"]>, Binding>
  delete(options?: DeleteOptions): unknown {
    return createDelete(this, options)
  }

  /** Allows `update` and `delete` of a query without a filter; it adds no records that the query leaves out, such as the deleted ones of a table with soft delete. */
  all<Q extends QueryOf<ManyRowsQueryState>>(this: Q): Q
  all(): unknown {
    if (this.node.rows !== "many") {
      throw new Error("all applies only to a query of many rows")
    }
    return derive(this, { all: true })
  }

  /**
   * Converts each record or value of the result in code, after decoding, executed or nested, such as to add a field that SQL cannot compute.
   *
   * Like a callback of `Array.map`, `callback` receives the record or value, its index, and the array of records or values.
   * A query of one row gives the index 0 and an array of only that row.
   * `callback` also receives what a `NULL` value decodes to, such as `null`.
   * It is not called for a missing row, so an optional query still resolves to `undefined` without a row; it returns its result synchronously.
   * The SQL stays as it is, so the methods that read the fields, such as `select` and `get`, and expressions reject the query after it, whereas `where`, `orderBy`, `limit`, `take`, and further `map` apply.
   * The aggregate methods, such as `count`, and `exists` apply too, without `callback`, since they return no rows to convert.
   * A failure of `callback` rejects with `ResultDecodeError`, whose cause is the error.
   */
  map<S extends SelectQueryState, Binding extends QueryBinding, R>(
    this: SelectQuery<S, Binding>,
    callback: (row: S["result"], index: number, rows: S["result"][]) => R & SynchronousResult<R>,
  ): SelectQuery<
    ChangeState<
      S,
      {
        result: R
        fieldTypes: MappedFieldTypes<S["fieldTypes"], S["result"], R>
        value: "mapped"
      }
    >,
    Binding
  >
  map(callback: RowConversion): unknown {
    return derive(this, { conversion: addMap(this.node.conversion, callback) })
  }

  /**
   * Converts the whole result in code, after decoding, executed or nested, such as to group rows or to compute a value from them.
   *
   * `callback` receives what the query resolves to, once: the array of rows, one row, or `null` or `undefined` of a missing row of a nullable or optional query; it returns its result synchronously.
   * The SQL stays as it is, so call it after the methods that choose the rows and the fields: the returned query only executes, nests in a selection, and takes further `transform` and `comment`.
   * A failure of `callback` rejects with `ResultDecodeError`, whose cause is the error.
   */
  transform<S extends SelectQueryState, Binding extends QueryBinding, R>(
    this: SelectQuery<S, Binding>,
    callback: (result: QueryResult<S>) => R & SynchronousResult<R>,
  ): TransformedQueryOf<S, R, Binding>
  transform(callback: (result: unknown) => unknown): unknown {
    return transformQuery(this.node, this.db as AnyDb | undefined, callback)
  }

  // The result is constrained to a query with the same binding, ruling out a Promise or another value.
  // A state of `any` spares comparing the state of every result with `SelectQueryState` member by member.
  /**
   * Returns the query that `callback` builds from this query, such as one with a conditional clause, or that a helper of `defineHelper` builds with `args`.
   *
   * `callback` receives this query and `args` and returns this query or a query derived from it, which keeps the binding of this query.
   */
  use<
    Q,
    Binding extends QueryBinding,
    // oxlint-disable-next-line typescript/no-explicit-any -- a query of any state with this binding
    R extends SelectQuery<any, Binding>,
    A extends unknown[] = [],
  >(
    // The whole query, so that the callback receives a union of queries as it is, and its binding.
    // oxlint-disable-next-line typescript/no-explicit-any -- the binding of a query of any state
    this: Q & SelectQuery<any, Binding>,
    callback: (query: Q, ...args: A) => R,
    ...args: A
  ): R
  use(
    callback: (query: AnySelectQuery, ...args: unknown[]) => unknown,
    ...args: unknown[]
  ): unknown {
    return requireDerived(this, callback(this, ...args), "The callback of use")
  }

  /**
   * Starts the SQL of the statement of the query with `label` in a block comment, such as to find the statement in `pg_stat_activity` and in the log of PostgreSQL.
   *
   * It replaces an earlier comment of the query, and `null` removes it; the queries derived from it, such as its insert, update, delete, and upsert, keep it.
   * Only the query that runs the statement writes its comment: a query nested in another one, such as in a selection or a condition, leaves its comment out.
   * It rejects a label that contains the start or the end of a block comment, or a NUL character.
   */
  comment<Q extends AnySelectQuery>(this: Q, label: string | null): Q
  comment(label: string | null): unknown {
    // The key of `find` stays, so that `upsert` applies after the comment.
    return derive(this, { comment: createComment(label), foundKey: this.node.foundKey })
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

  /**
   * Returns the node of the query as an operand of an expression, which lowering replaces with a scalar subquery of its value, or with `EXISTS` of its rows for a query of `exists`.
   *
   * It rejects a query of records or of rows `many`, which `ScalarQuery` rejects in types.
   */
  [operandNode](): ExpressionNode {
    const { node } = this
    if (!node.value || node.rows === "many") {
      throw new TypeError(
        "An expression takes a query of one value, such as of get, an aggregate, or exists, not a query of records or of an array",
      )
    }
    // SQL reads the value without its conversion.
    if (node.conversion !== undefined) {
      throw new TypeError(
        "An expression takes a query of one value, such as of get, an aggregate, or exists, not a query of map",
      )
    }
    return createNode({ kind: "nestedQuery", query: node, db: this.db as AnyDb | undefined })
  }

  /**
   * Returns the node of the query as the values of `in`, which lowering replaces with its statement.
   *
   * It rejects a query of records, which `ValuesQuery` rejects in types.
   */
  [valuesQueryNode](): NestedQueryNode {
    const { node } = this
    if (!node.value) {
      throw new TypeError("in takes a query of values, such as of pluck, not a query of records")
    }
    if (node.conversion !== undefined) {
      throw new TypeError("in takes a query of values, such as of pluck, not a query of map")
    }
    return createNode({ kind: "nestedQuery", query: node, db: this.db as AnyDb | undefined })
  }

  /** Derives a query with the join that `method` adds and the references to its columns. */
  private addJoin(
    method: "join" | "leftJoin",
    source: AnyJoinSource,
    on: AnyJoinCondition | undefined,
  ): AnySelectQuery {
    const { join, context } = createJoin(method, this.node, this.context, source, on)
    return derive(this, { joins: [...this.node.joins, join] }, context)
  }

  /**
   * Applies the node changes and then those of `take` in one derived query with the same binding.
   *
   * It adds the changes of `take` to `changes`, which must leave the limit as it is.
   */
  private deriveTaken(changes: NodeChanges): AnySelectQuery {
    if ((changes.rows ?? this.node.rows) === "many") {
      changes.limit = limitToOne(this.node.limit)
      changes.rows = "one"
    }
    return derive(this, changes)
  }

  /**
   * Creates the query of the value of `projection`, of an aggregate or of `exists` over the rows of this query, which always returns one row.
   *
   * It drops the conversion of `map`, whose callback reads the rows that the value replaces.
   * It keeps the fields that `projection` replaces: `distinct` compares them, and the keys, the order, and the argument of an aggregate read a selected field through its projection.
   */
  private deriveAggregate(projection: ScalarProjection): AnySelectQuery {
    return derive(this, {
      projections: [projection],
      rows: "one",
      value: true,
      guaranteed: false,
      conversion: undefined,
      replacedFields: this.node.projections,
    })
  }

  /** Creates the query of the aggregate of `method` over `arg`, a column key or a callback that receives the columns and the relations and returns an expression or a query of one value; `delimiter` is the delimiter of `stringAgg`. */
  private aggregateBy(method: AggregateMethod, arg: unknown, delimiter?: string): AnySelectQuery {
    this.rejectAggregation(method)
    return this.deriveAggregate(projectValue(this.node.from, arg, method, this.context, delimiter))
  }

  /** Returns the changes of the node that add `filter` over the relations of `context` with `AND`, ending the guarantee of the row as `FilteredState` does in types. */
  private addFilter(
    filter: WhereFilter<AnyRowSource>,
    context: QueryContext = this.context,
  ): NodeChanges {
    const { node } = this
    return this.toFilteredChanges(addUserFilter(node.filters, filter, node.from, context))
  }

  /**
   * Creates the query of `after` or `before`, named by `method`.
   *
   * It adds the condition of `values` of the sort keys to this query, as `where` adds a filter.
   */
  private filterByKeyset(method: "after" | "before", values: unknown): AnySelectQuery {
    const { node } = this
    const changes = this.toFilteredChanges(
      addUserCondition(node.filters, createKeysetFilter(node, method, values)),
    )
    changes.keyset = true
    return derive(this, changes)
  }

  /** Returns the changes of the node that replace its filters with `filters` and end the guarantee of the row, as `FilteredState` does in types. */
  private toFilteredChanges(filters: QueryFilters): NodeChanges {
    return { filters, rows: this.getFilteredRows(), guaranteed: false }
  }

  /** Returns the rows mode of this query after a filter, as `FilteredStateRows` gives it in types. */
  private getFilteredRows(): ResultRows {
    const { node } = this
    // The result of `map` is no value of a column, so a query of values that it converts turns `one` into `nullable`.
    return toFilteredRows(node.rows, node.value && node.conversion === undefined, node.guaranteed)
  }

  // The values of a key match at most one row, except in a query with joins, such as of a relation through a table, so a query of many rows becomes a query of rows `one` without a limit, which rejects several rows, such as where the database lacks the key or a value depends on the row, as a relation `one` does.
  // Without a limit, a mutation tells a query of `find` from one of `take`, whose rows it cannot limit.
  /**
   * Creates the query of `find` and `findBy`: `where` of `values`, an object of the values of the columns of a key, returning one row like `take`.
   *
   * On a query of a table without clauses, it keeps `values` as the key that `upsert` inserts.
   * `scopedKey` is the key when it holds only among the records that are not deleted.
   */
  private takeWhere(values: Record<string, unknown>, scopedKey?: KeyColumns): AnySelectQuery {
    const changes = this.addFilter(values)
    if (scopedKey !== undefined) {
      changes.scopedKey = scopedKey
    }
    if (changes.rows === "many") {
      changes.rows = "one"
      // Several rows of a joined source can repeat the record of a key; no mutation takes such a query, so it can have a limit.
      if (this.node.joins.length > 0) {
        changes.limit = limitToOne(this.node.limit)
      }
    }
    if (isTableQuery(this.node)) {
      changes.foundKey = Object.freeze(values)
    }
    return derive(this, changes)
  }

  /** Creates the query of one row with rows mode `rows` that `method` returns, rejecting a query of many rows. */
  private changeOneRow(method: string, rows: ResultRows): AnySelectQuery {
    if (this.node.rows === "many") {
      throw new Error(`${method} applies only to a query of one row, such as one made by take`)
    }
    return derive(this, { rows, guaranteed: false })
  }

  // The callback of `map` reads the fields of the query, so a change of them would change what it receives, and a field or a value in their place would silently drop the callback.
  /** Rejects `method`, which reads, changes, or replaces the fields of the query, on a query that `map` converts. */
  private rejectMapped(method: string): void {
    if (this.node.conversion !== undefined) {
      throw new Error(`${method} cannot be used after map; call it before map`)
    }
  }

  /** Rejects a change of the selection by `method` of a query made by `get`, `pluck`, or an aggregate method. */
  private rejectValue(method: string): void {
    this.rejectMapped(method)
    if (!this.node.value) {
      return
    }
    this.rejectAggregate(method)
    throw new Error(
      `${method} cannot be used after get or pluck; call get or pluck to replace the value`,
    )
  }

  // An aggregate query has rows `one` over the aggregated rows without a limit, so a value of a row would decode several rows as one, and another aggregate would aggregate those rows rather than the row of the aggregate; so does a query of `exists`.
  /** Rejects `method`, which replaces the value or the selection, on a query made by an aggregate method or `exists`. */
  private rejectAggregate(method: string): void {
    const { node } = this
    if (isAggregateQuery(node)) {
      throw new Error(`${method} cannot be used after an aggregate`)
    }
    if (isExistsQuery(node)) {
      throw new Error(`${method} cannot be used after exists`)
    }
  }

  // PostgreSQL rejects a lock beside an aggregate, and `EXISTS` would lock only the first row that it finds.
  /** Rejects `method`, an aggregate method or `exists`, on a query made by one of them or with a row lock. */
  private rejectAggregation(method: string): void {
    this.rejectAggregate(method)
    if (this.node.lock !== undefined) {
      throw new Error(
        `${method} cannot be used after a row lock, since it returns no rows of the table to lock`,
      )
    }
  }
}

/** Check of the records of `insertMany` into table `T` that rejects them for a singleton table, which holds one row. */
type InsertManyCheck<T extends AnyRowSource> = T["singleton"] extends true
  ? SingletonInsertMany
  : unknown

/** Type that the records of `insertMany` into a singleton table are checked against, naming the reason. */
export interface SingletonInsertMany {
  readonly "insertMany cannot insert into a singleton table, which holds one row; use insert or upsert": never
}

/** Select query bound to a `Db`, executed by awaiting it; every method returns a query bound to the same `Db`. */
export type BoundSelectQuery<S extends SelectQueryState> = SelectQuery<S, "bound">

/**
 * Returns `result`, which a callback named by `subject` returned for `query`, a query of a table or a mutation, after checking that it is `query` or a query of the same class derived from it.
 *
 * An ancestor of `query` also passes, since only the source occurrence is compared.
 */
export function requireDerived<R>(
  query: AnySelectQuery | AnyMutationQuery,
  result: R,
  subject: string,
): R {
  // A query derived from `query` keeps its source occurrence and its `Db`.
  const derived =
    query instanceof SelectQuery
      ? result instanceof SelectQuery && result.node.from === query.node.from
      : result instanceof MutationQuery && result.node.target === query.node.target
  if (!derived) {
    throw new Error(`${subject} must return the query it receives or one derived from it`)
  }
  return result
}

/** Select query of any state and binding. */
// oxlint-disable-next-line typescript/no-explicit-any -- any select query regardless of its result
export type AnySelectQuery = SelectQuery<any, QueryBinding>

/** Binding of query `Q`. */
export type BindingOf<Q extends AnySelectQuery> =
  Q extends SelectQuery<SelectQueryState, infer B> ? B : never

/** Rejects a mutation passed through a helper or a query from a different copy of kern-orm; the error names `expected`, what `name` takes. */
export function checkSelectQuery(
  query: AnySelectQuery,
  name: string,
  expected = "a select query",
): void {
  if (!(query instanceof SelectQuery)) {
    throw new TypeError(`${name} requires ${expected} from the same copy of kern-orm`)
  }
}

/**
 * Type of a record of a query result, also of a query of SQL text, or of its value for a query made by `get`, `pluck`, or an aggregate method.
 *
 * Of a helper of `defineHelper`, it is the type of one record of its selected fields, one value of `pluck` or `get`, or what its `map` gives.
 */
export type ResultOf<Q extends AnyQuery | AnySqlQuery | AnyHelper> = Q extends AnyQuery
  ? StateOf<Q>["result"]
  : Q extends SqlQuery<infer S>
    ? S["result"]
    : Q extends Helper<AnyRowSource, infer E, never>
      ? HelperResult<E>
      : never

/** Applies the node changes, and the context of a join, in a query with the same binding, dropping the key of `find` and `findBy` unless the changes give it. */
export function derive(
  query: AnySelectQuery,
  changes: Partial<QueryNode>,
  context: QueryContext = query.context,
): AnySelectQuery {
  return new SelectQuery(
    query.table,
    Object.freeze({ ...query.node, foundKey: undefined, ...changes }),
    context,
    query.db as AnyDb | undefined,
  )
}

/** Binds a query to `db`, so that awaiting it executes it there. */
export function bindQuery<S extends SelectQueryState>(
  query: SelectQuery<S>,
  db: AnyDb,
): BoundSelectQuery<S> {
  return new SelectQuery<S, "bound">(query.table, query.node, query.context, db)
}

/** Table of a definition such as `defineExpression`: the table itself or a query over it with schema context `C`, such as `schema.form`. */
export type TableOrQuery<T extends AnyRowSource, C extends SchemaContext = SchemaContext> =
  | T
  | QueryOf<QueryStateOf<T, C>>

// Overloads rather than `TableQueryState`, a conditional type, which TypeScript defers for a table of a generic type, such as `T extends typeof form`, so that the table of the state of the query would not be `T`, and `insert` would reject values of `InsertValues<T>`.
/** Starts a query over a new occurrence of the table. */
export function from<T extends AnyDeclaredSource<false>>(
  table: T,
): SelectQuery<InitialQueryState<T>>
/** Starts a query of the one row of a singleton table over a new occurrence of the table. */
export function from<T extends AnyDeclaredSource<true>>(
  table: T,
): SelectQuery<SingletonQueryState<T>>
/** Starts a query over a new occurrence of a table whose type does not tell whether it is a singleton table, of all its rows or of its one row. */
export function from<T extends AnyDeclaredSource>(
  table: T,
): SelectQuery<InitialQueryState<T> | SingletonQueryState<T>>
/**
 * Starts a query over the rows of `rows`, a result of `cte`, with a column for each field of its query.
 *
 * Each call reads the rows anew, also inside a query over the same rows, and all the reads in one query share the definition in `WITH`.
 */
export function from<C extends AnyCommonTableExpression>(
  rows: C & { readonly [exactColumns]: ExactColumns<C["table"]["columns"]> },
): SelectQuery<
  InitialQueryState<
    QueryRows<CteColumns<C>, ReadTable<C["table"]>>,
    NoRelations,
    StateOf<C>["uses"]
  >,
  CteBinding<C>
>
/**
 * Starts a query over the rows of `query`, with a column for each field that `query` selects, such as to filter groups or to aggregate the rows of a page.
 *
 * `query` returns records whose fields are values of SQL, selected explicitly, such as by `select("*")`; the started query has no relations, and its rows cannot be locked or changed.
 * `query` gives its rows as SQL returns them, so that a missing row of `take` or `find` is no row.
 * Call `orderBy` on the started query to order its rows.
 * Pass the started query to `join` and `leftJoin` to join the rows.
 */
// A join takes a query of selected fields only from here, since a type annotation could hide the selected fields of a query passed to it directly: contributing/decisions/queries/queries-as-sources.md.
// An alias of the whole input state here would retain it even after `SourceColumns` resolves.
export function from<Q extends AnySelectQuery>(
  query: Q & SourceQueryCheck<StateOf<Q>>,
): SelectQuery<
  InitialQueryState<
    QueryRows<SourceColumns<StateOf<Q>>, ReadTable<StateOf<Q>["table"]>>,
    NoRelations,
    StateOf<Q>["uses"]
  >,
  BindingOf<Q>
>
export function from(
  source: AnyDeclaredSource | AnySelectQuery | AnyCommonTableExpression,
): AnySelectQuery {
  if (source instanceof SelectQuery) {
    return startRowsQuery(
      createSingleQueryRows("from", source.node),
      source.db as AnyDb | undefined,
    )
  }
  if (source instanceof CommonTableExpression) {
    return startRowsQuery(source.table, source.db)
  }
  if (!isDeclaredSource(source)) {
    throw new TypeError(
      isDeclaredRows(source)
        ? "from takes a table, a view, a query, or a result of cte, not rows of declareRows: SQL text names them with rowsOf"
        : "from takes the declaration of a table or view, a query of selected fields, or a result of cte",
    )
  }
  return startQuery(source, noContext)
}

/** Starts a query over a new occurrence of `rows`, the rows of queries of `db`, bound to it unless it is `undefined`. */
function startRowsQuery(rows: AnyRowSource, db: AnyDb | undefined): AnySelectQuery {
  const query = startQuery<InitialQueryState<AnyRowSource>>(rows, noContext)
  return db === undefined ? query : bindQuery(query, db)
}

/** Starts a query over a new occurrence of the table with the relations of `context`, such as a query of a table of a schema. */
export function startQuery<S extends SelectQueryState>(
  table: S["table"],
  context: QueryContext,
): SelectQuery<S> {
  return new SelectQuery(table, createQueryNode(Object.freeze({ kind: "table", table })), context)
}
