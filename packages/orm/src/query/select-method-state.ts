// States of the methods of `SelectQuery` in types: the states of the queries that they apply to, and of those that they return.

import type { OneRow } from "kern-db/builder"

import type {
  ComputedOperandInput,
  ComputedOperandOutput,
  GroupValue,
} from "../expression/aggregates"
import type { TypedOperandInput, TypedOperandOperators } from "../expression/functions"
import type {
  OperandMapping,
  OperandValue,
  SqlOperandValue,
} from "../expression/operators/comparison"
import type { AnyRowSource, ReadableColumn, ReadableKey } from "../table/table"
import type { ComputedMapping } from "../type/computed-value"
import type {
  ColumnTypesOf,
  DecodedNull,
  DecodedValue,
  SqlValue,
  WithSqlNullability,
} from "../type/type"

import type { CountValueType } from "./aggregate"
import type { OperandUses, QueryMapping, TypedOperand } from "./operand"
import type { FilteredRows } from "./rows"
import type { ChangeState } from "./select"
import type { GroupedField, GroupedRecord, ScalarColumnType, SelectedFieldTypes } from "./selection"
import type { FoundKey, Grouped, HelperGuarantee, QueryValueType, SelectQueryState } from "./state"

// Non-distributive over the guarantee, so that a state that may be guaranteed relaxes its rows.
// The guarantee of the query of a helper callback records only whether the callback filters, so its rows stay.
/** Rows mode of a query of state `S` after a filter: `FilteredRows` of a query whose row is guaranteed, and the rows of other queries. */
export type FilteredStateRows<S extends SelectQueryState> = [S["guaranteed"]] extends [false]
  ? S["rows"]
  : Extract<S["guaranteed"], true> extends HelperGuarantee
    ? S["rows"]
    : FilteredRows<S["rows"], S["value"]>

/** State `S` after a filter, which ends the guarantee of its row. */
export type FilteredState<S extends SelectQueryState> = ChangeState<
  S,
  { rows: FilteredStateRows<S>; guaranteed: false }
>

// An interface of every part rather than `ChangeState` with `FoundKey`, whose intersection costs each `find` and `findBy` a third more instantiations.
/** State `S` after a filter followed by `take`, as `find` and `findBy` change it, with the columns `K` of their key for `upsert`. */
export interface FoundState<S extends SelectQueryState, K extends string>
  extends SelectQueryState, FoundKey<K> {
  readonly table: S["table"]
  readonly schema: S["schema"]
  readonly result: S["result"]
  readonly rows: OneRow<FilteredStateRows<S>>
  readonly value: S["value"]
  readonly valueType: S["valueType"]
  readonly fieldTypes: S["fieldTypes"]
  readonly uses: S["uses"]
  readonly guaranteed: false
  readonly aggregate: S["aggregate"]
}

/** State of a query of `find` or `findBy`, or of a singleton table, which `upsert` applies to. */
export type FoundQueryState = SelectQueryState & { readonly foundKey: string }

/** State of a query whose rows are records, which `select` and `clearSelect` change. */
export type RecordQueryState = SelectQueryState & { readonly value: false }

/** State of a query whose row no relation guarantees, which a filter keeps. */
export type UnguaranteedQueryState = SelectQueryState & { readonly guaranteed: false }

/** State of a query whose rows are values, made by `get`, `pluck`, an aggregate method, such as `count`, or `exists`. */
export type ValueQueryState = SelectQueryState & { readonly value: true }

/** State of a query converted by `map`, whose callback of `orderBy` reads no selected fields, which its result no longer tells. */
export type MappedQueryState = SelectQueryState & { readonly value: "mapped" }

/** State of a query of values with the values that the type of its value encodes, which `coalesce` takes; it narrows nothing else, so that a call compares no operators. */
export type CoalesceQueryState = ValueQueryState & {
  readonly valueType: { readonly input: unknown }
}

/** State of a query not made by an aggregate method or `exists`, which the aggregate methods, `exists`, and the methods of a row lock take. */
export type UnaggregatedQueryState = SelectQueryState & { readonly aggregate: false }

/** State of a query not made by an aggregate method or `exists`, nor converted by `map`, which `get`, `pluck`, and `groupBy` take. */
export type UnconvertedQueryState = UnaggregatedQueryState & { readonly value: boolean }

/** State of a query of values not made by an aggregate method or `exists`, such as of `pluck`, whose callback of `groupBy` reads its value. */
export type UnaggregatedValueQueryState = ValueQueryState & UnaggregatedQueryState

// A type of literal members rather than parameters of input and operators: an alias instantiates its arguments with each new mapper, also where no call reads them, and the operators of a type are object types that TypeScript instantiates again each time.
/** Type of a field in a record of column values, before selection by name. */
export type ColumnValueType<T extends AnyRowSource, K extends ReadableKey<T>> = ColumnTypesOf<
  ReadableColumn<T, K>["type"]
>["valueType"]

/** Type of the value of a query of `E`, an expression or a query of one value that a callback returns. */
export type OperandValueType<E extends TypedOperand, Aggregate = false> = {
  readonly mapping: Aggregate extends true
    ? WithSqlNullability<OperandMapping<E>, unknown>
    : OperandMapping<E>
  readonly input: TypedOperandInput<E>
  readonly output: OperandValue<E>
  readonly operators: TypedOperandOperators<E>
}

/** State `S` after grouping, with the values of its directly selected aggregates in nonempty groups. */
export interface GroupedState<S extends SelectQueryState> extends SelectQueryState {
  readonly table: S["table"]
  readonly schema: S["schema"]
  readonly result: GroupedResult<S>
  readonly rows: S["rows"]
  readonly value: S["value"]
  readonly valueType: S["valueType"]
  readonly fieldTypes: S["fieldTypes"]
  readonly uses: S["uses"]
  readonly guaranteed: S["guaranteed"]
  readonly aggregate: false & Grouped
}

/** Selected result after grouping, retaining the records or scalar value of the query. */
type GroupedResult<S extends SelectQueryState> = S["value"] extends false
  ? S["fieldTypes"] extends SelectedFieldTypes<unknown, unknown>
    ? GroupedRecord<S["result"], S["fieldTypes"]["types"]>
    : S["result"]
  : S["value"] extends true
    ? GroupedField<S["result"], S["valueType"]>
    : S["result"]

// Without `out`, TypeScript takes the type of a filtered aggregate, which may have no value in a group, for that of one that always has a value.
/** Type of a selected operand, carrying its value in a group for a later call of `groupBy`. */
export interface SelectedOperandType<out E extends TypedOperand> extends QueryValueType {
  readonly mapping: OperandMapping<E>
  readonly input: TypedOperandInput<E>
  readonly operators: TypedOperandOperators<E>
  readonly group: E extends GroupValue<infer V> ? V : unknown
  readonly groupMapping: E extends GroupValue<unknown, infer M> ? M : unknown
}

/** State of a query of the value `V` of type `Type` of an aggregate or of `exists` over the rows of a query of state `S`, which always returns one row. */
export type AggregateState<
  S extends SelectQueryState,
  V,
  Type extends QueryValueType,
> = ChangeState<
  S,
  { result: V; valueType: Type; rows: "one"; value: true; guaranteed: false; aggregate: true }
>

// Apart from `AggregateState`: a parameter of `AggregateState` for the relations would make every aggregate and `exists` cost more, and `ChangeState` of its result would make this state cost more.
/** State of a query of the value `V` of type `Type` of an aggregate over the rows of a query of state `S`, whose argument is `E`, an expression or a query of one value that a callback returns. */
export type OperandAggregateState<
  S extends SelectQueryState,
  V,
  Type extends QueryValueType,
  E,
> = ChangeState<
  S,
  {
    result: V
    valueType: Type
    rows: "one"
    value: true
    guaranteed: false
    aggregate: true
    uses: S["uses"] | OperandUses<E>
  }
>

/** State of a query of the number of rows or of values among the rows of a query of state `S`. */
export type CountState<S extends SelectQueryState> = AggregateState<S, number, CountValueType>

/** State of a query of an aggregate of the values of column `K` of the rows of a query of state `S`, `NULL` without values other than `NULL`. */
export interface ColumnAggregateState<
  S extends SelectQueryState,
  K extends ReadableKey<S["table"]>,
> extends SelectQueryState {
  readonly table: S["table"]
  readonly schema: S["schema"]
  readonly result: ColumnTypesOf<ScalarColumnType<S["table"], K>>["aggregate"]["output"]
  readonly rows: "one"
  readonly value: true
  readonly valueType: ColumnTypesOf<ScalarColumnType<S["table"], K>>["aggregate"]
  readonly fieldTypes: S["fieldTypes"]
  readonly uses: S["uses"]
  readonly guaranteed: false
  readonly aggregate: true
}

/** State of a query of an aggregate of the values of `E`, an expression or a query of one value that a callback returns, over the rows of a query of state `S`, `NULL` without values other than `NULL`. */
export type OperandValueAggregateState<
  S extends SelectQueryState,
  E extends TypedOperand,
> = OperandAggregateState<
  S,
  OperandValue<E> | DecodedNull<OperandMapping<E>>,
  OperandValueType<E, true>,
  E
>

/** State of a query of an aggregate, such as `sum`, that computes a value from column `K` of the rows of a query of state `S`, `NULL` without values other than `NULL`. */
export interface ComputedColumnAggregateState<
  S extends SelectQueryState,
  K extends ReadableKey<S["table"]>,
> extends SelectQueryState {
  readonly table: S["table"]
  readonly schema: S["schema"]
  readonly result: ColumnTypesOf<ScalarColumnType<S["table"], K>>["computed"]["output"]
  readonly rows: "one"
  readonly value: true
  readonly valueType: ColumnTypesOf<ScalarColumnType<S["table"], K>>["computed"]
  readonly fieldTypes: S["fieldTypes"]
  readonly uses: S["uses"]
  readonly guaranteed: false
  readonly aggregate: true
}

/** State of a query of an aggregate, such as `sum`, that computes a value from `E`, an expression or a query of one value that a callback returns, over the rows of a query of state `S`, `NULL` without values other than `NULL`. */
export type ComputedOperandAggregateState<
  S extends SelectQueryState,
  E extends TypedOperand,
> = OperandAggregateState<
  S,
  ComputedOperandOutput<E, null>,
  {
    readonly mapping: ComputedMapping<OperandMapping<E>, null>
    readonly input: ComputedOperandInput<E>
    readonly operators: TypedOperandOperators<E>
  },
  E
>

/** Decoded result of a scalar query after replacing its SQL NULL with fallback F. */
export type CoalescedValue<V, F, M = undefined> = DecodedValue<
  M,
  V,
  SqlValue<M, V> & SqlOperandValue<F, M>
>

/** Query state after replacing SQL NULL with the fallback F. */
export interface CoalescedState<S extends CoalesceQueryState, F> extends SelectQueryState {
  readonly table: S["table"]
  readonly schema: S["schema"]
  readonly result: CoalescedValue<S["result"], F, QueryMapping<S>>
  readonly rows: S["rows"]
  readonly value: S["value"]
  readonly valueType: {
    readonly input: S["valueType"]["input"]
    readonly operators: S["valueType"] extends { operators: infer O } ? O : never
    readonly mapping: WithSqlNullability<
      QueryMapping<S>,
      | {}
      | (null extends SqlValue<QueryMapping<S>, S["result"]> & SqlOperandValue<F, QueryMapping<S>>
          ? null
          : never)
    >
  }
  readonly fieldTypes: S["fieldTypes"]
  readonly uses: S["uses"]
  readonly guaranteed: S["guaranteed"]
  readonly aggregate: S["aggregate"]
}

/** State of a query of many rows, which `limit` and `offset` apply to. */
export type ManyRowsQueryState = SelectQueryState & { readonly rows: "many" }

/** State of a query of one row, which `optional` and `required` apply to. */
export type OneRowQueryState = SelectQueryState & { readonly rows: "one" | "nullable" | "optional" }

// The result of `map` is no value of a column, so `null` of its missing row does not read as `NULL`.
/** State of a query of one row whose rows are records or what `map` gives, which `nullable` applies to. */
export type OneRecordQueryState = OneRowQueryState & { readonly value: false | "mapped" }
