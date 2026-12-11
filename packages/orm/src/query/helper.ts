import type { OneRow, ResultRows } from "kern-db"

import type { NoRelations, SchemaContext, UsableRelation, UsedRelation } from "../schema/relation"
import type { AnyRowSource } from "../table/table"

import type { SelectQueryKind } from "./kind"
import type { AnySelectQuery, ChangeState, SelectQuery, TableOrQuery } from "./select"
import { requireDerived } from "./select"
import type { FilteredStateRows, GroupedState } from "./select-method-state"
import type {
  AppliedFields,
  AppliedResult,
  ExtendedRow,
  ExtendingRow,
  GroupedRecord,
  HelperFields,
  MergeSelection,
  ReplacingRow,
  RowExtension,
  SelectedFieldTypes,
  SelectedFieldTypesOf,
} from "./selection"
import type { EmptyRecord, Grouped, HelperGuarantee, QueryStateOf, SelectQueryState } from "./state"

/**
 * State of the query that the callback of a helper of table `T` with schema context `C` receives: the fields of the query the helper is applied to, and all its rows.
 *
 * It is guaranteed, so that the state that the callback returns tells whether the callback ends the guarantee of the query the helper is applied to.
 */
interface HelperState<T extends AnyRowSource, C extends SchemaContext> extends QueryStateOf<T, C> {
  readonly result: HelperFields<never>
  readonly valueType: never
  readonly fieldTypes: EmptyRecord
  readonly rows: "many"
  readonly value: false
  readonly uses: never
  readonly guaranteed: true & HelperGuarantee
  readonly aggregate: false
}

/**
 * Effect of a helper: the fields it selects and the types of their values, or whether `map` converts its rows and what it gives, its rows mode on a query of many rows, `one` after `take` or `required` and `nullable` or `optional` after the method of the same name, the relations it selects records of, and whether it keeps the guarantee of the row of a query of a required relation.
 *
 * `reads` are the relations of the schema of the helper among them, which its callback may read from the references of the query it is applied to, and `key` is the key of its table there.
 */
export interface HelperEffect {
  /** Whether the helper guarantees that the query is grouped. */
  readonly grouped: boolean
  readonly fields: object
  /** Types of the values of the fields it selects, the `fieldTypes` part of the state that its callback returns, which `having` and the narrowing of grouped selections read. */
  readonly fieldTypes: unknown
  /** Whether `map` converts the rows, whose fields the result no longer tells, so that `fields` are empty. */
  readonly mapped: boolean
  /** What `map` gives in place of each row of a query the helper is applied to; `never` when it only extends the rows, and when `mapped` is `false`. */
  readonly output: unknown
  /** What `map` changes in each row of a query the helper is applied to, keeping its other fields; `never` when it only replaces the rows, and when `mapped` is `false`. */
  readonly extension: RowExtension
  readonly rows: ResultRows
  readonly uses: UsedRelation
  readonly reads: UsedRelation
  readonly key: string
  readonly guaranteed: boolean
}

// The effect holds the record of the selected fields without the marker, so that the record of a query does not get it.
/** Effect of a helper whose callback returns a query of state `S`, for each state of a union; `Branches` is the union of the states of all its branches. */
type ReadEffect<
  S extends SelectQueryState,
  Branches extends SelectQueryState = S,
> = S extends SelectQueryState
  ? {
      readonly grouped: S["aggregate"] extends Grouped ? true : false
      readonly fields: S["value"] extends "mapped"
        ? EmptyRecord
        : { [K in keyof S["result"] as K extends keyof HelperFields ? never : K]: S["result"][K] }
      readonly fieldTypes: S["value"] extends "mapped" ? EmptyRecord : S["fieldTypes"]
      readonly mapped: S["value"] extends "mapped" ? true : false
      readonly output: S["value"] extends "mapped" ? ReplacingRow<S["result"]> : never
      readonly extension: S["value"] extends "mapped"
        ? ExtendingRow<S["result"], S["fieldTypes"]>
        : never
      readonly rows: S["rows"]
      readonly uses: S["uses"]
      // Relations of the schema context that the uses match, so that uses widened to any relation require all of them.
      readonly reads: Extract<UsableRelation<S["schema"]["relations"]>, S["uses"]>
      readonly key: S["schema"]["key"]
      readonly guaranteed: EffectGuarantee<S, Branches>
    }
  : never

// A branch that ends with rows `optional` or `nullable` sets the rows mode itself, so its guarantee does not join those of the other branches.
// The first check spares comparing the states of most helpers, which keep the guarantee in every branch.
/** Whether a branch of state `S` of a callback whose branches return queries of states `Branches` keeps the guarantee: `boolean` when some of the branches that leave the rows mode to the query keep it and others end it, so that branches that differ only by a filter give one query rather than a union, which rejects the methods that change the state. */
type EffectGuarantee<
  S extends SelectQueryState,
  Branches extends SelectQueryState,
> = false extends Branches["guaranteed"]
  ? UnmarkedGuarantee<
      S["rows"] extends "many" | "one"
        ? Extract<Branches, { readonly rows: "many" | "one" }>["guaranteed"]
        : S["guaranteed"]
    >
  : true

/** Guarantee `Guaranteed` without the mark of the callback of a helper, so that the declarations of a module exporting a helper never name it. */
type UnmarkedGuarantee<Guaranteed> = Guaranteed extends true ? true : false

/** Error of a helper that a query does not accept, or whose callback returns a query it does not accept. */
export interface HelperError<Message extends string> {
  readonly error: Message
}

// Clearing the selection would discard the marker, so the effect could not describe which input fields survive.
// `value` is checked as well, since the value of `get` or `pluck` of an expression of `any` passes for the marker.
// After `map`, `valueType` tells a query of records that it converts, whose fields `map` read, from a query of values.
/** `unknown` when every result state retains the input marker and returns records, or converts such records with `map`, or the error. */
type CheckResult<S extends SelectQueryState> = [S] extends [
  | { readonly result: HelperFields; readonly value: false }
  | { readonly value: "mapped"; readonly valueType: never },
]
  ? unknown
  : HelperError<"A helper can filter, select fields, map them, and take one row, but cannot clear the selection or use get, pluck, or aggregates">

// The checks constrain the state of the query rather than test it with a conditional type, which TypeScript defers for a generic state, such as of a function that applies a helper.
// A generic state passes them through its own constraint, such as `S extends QueryStateOf<T> & { readonly value: false }`.
/** State of a query over table `T` that accepts a helper of effect `E`. */
type HelperInput<T extends AnyRowSource, E extends HelperEffect> = QueryStateOf<
  T,
  ReadsContext<E>
> &
  ValueCheck<E> &
  (true extends E["grouped"] ? { readonly aggregate: false } : unknown)

// A query of values rejects even one branch that selects fields, maps them, or ends with a call of `nullable`, and so does a query that `map` converts, whose fields the callback of the helper could not read; the latter also rejects one branch that groups the rows.
/** Constraint of `value` of a query that accepts a helper of effect `E`. */
type ValueCheck<E extends HelperEffect> = [
  E extends HelperEffect ? keyof E["fields"] : never,
] extends [never]
  ? [Extract<E["rows"], "nullable">] extends [never]
    ? [E["mapped"]] extends [false]
      ? true extends E["grouped"]
        ? UnmappedRows
        : unknown
      : RecordRows<"A helper cannot apply map to a query made by get, pluck, an aggregate, or map">
    : RecordRows<"A helper cannot apply nullable to a query made by get, pluck, an aggregate, or map">
  : RecordRows<"A helper cannot select fields on a query made by get, pluck, an aggregate, or map">

// The error is a member of the union, so that the error of a query of values names it.
/** Constraint of a query whose rows are records, which a query of values fails with error `Message`. */
interface RecordRows<Message extends string> {
  readonly value: false | HelperError<Message>
}

/** Constraint of a query that `map` does not convert, which a helper that groups the rows accepts. */
interface UnmappedRows {
  readonly value: boolean | HelperError<"A helper cannot group the rows of a query made by map">
}

// The callback reads the relations of the query it is applied to by name, so the query must be of the table of the helper under the same key and have them.
// Relations of other schemas, such as of an independent query that the helper nests, stay in `uses` for the `Db`.
/** Schema context of a query that has the relations of its schema that a helper of effect `E` may read. */
export type ReadsContext<E extends HelperEffect> = [E["reads"]] extends [never]
  ? SchemaContext
  : SchemaContext<
      {
        readonly [K in E["reads"]["key"]]: {
          readonly [N in Extract<E["reads"], { readonly key: K }>["name"]]: Extract<
            E["reads"],
            { readonly key: K; readonly name: N }
          >["relation"]
        }
      },
      E["key"]
    >

/** State of a query of state `S` after a helper of effect `E`. */
type ApplyEffect<S extends SelectQueryState, E extends HelperEffect> = ApplySelectionEffect<
  E["grouped"] extends true ? GroupedState<S> : S,
  E
>

/** Applies the selected fields and row effects after the grouping guaranteed by the helper. */
type ApplySelectionEffect<S extends SelectQueryState, E extends HelperEffect> = ChangeState<
  S,
  {
    result: E["mapped"] extends true
      ? AppliedResult<E["output"], S["result"]> | ExtendedRow<S["result"], E["extension"]>
      : [keyof E["fields"]] extends [never]
        ? S["result"]
        : MergeSelection<
            S["result"],
            S["aggregate"] extends Grouped
              ? GroupedRecord<E["fields"], SelectedFieldTypesOf<E["fieldTypes"]>>
              : E["fields"]
          >
    fieldTypes: SelectedFieldTypes<S["fieldTypes"], SelectedFieldTypesOf<E["fieldTypes"]>>
    value: E["mapped"] extends true ? "mapped" : S["value"]
    // `required` also leaves `one`, which the effect cannot tell from `take`, so a query of one row keeps its mode in types while `required` changes it to `one`.
    rows: E["rows"] extends "many"
      ? EffectRows<S, E["guaranteed"]>
      : E["rows"] extends "one"
        ? OneRow<EffectRows<S, E["guaranteed"]>>
        : E["rows"]
    uses: S["uses"] | E["uses"]
    guaranteed: AppliedGuarantee<S, E["guaranteed"]>
  }
>

// The effect does not record whether the callback filters or calls `required`, which both end the guarantee, so `required` relaxes the rows in types while it makes them `one` at runtime.
/** Rows mode of a query of state `S` after a helper that keeps the rows, before `take`: relaxed as after a filter when the helper ends the guarantee, and either of them when `Guaranteed` is `boolean`. */
type EffectRows<S extends SelectQueryState, Guaranteed extends boolean> = Guaranteed extends true
  ? S["rows"]
  : FilteredStateRows<S>

/** Guarantee of a query of state `S` after a helper, which ends it when `Guaranteed` is `false` and may end it when it is `boolean`. */
type AppliedGuarantee<
  S extends SelectQueryState,
  Guaranteed extends boolean,
> = Guaranteed extends true ? S["guaranteed"] : false

/**
 * Helper of `defineHelper` for queries over table `T`: it applies effect `E` to the query it receives with arguments `A` and returns a query of the same kind.
 *
 * Selected fields replace earlier fields under the same keys; a query made by `get`, `pluck`, an aggregate method, or `map` does not accept a helper that selects fields or maps them.
 * `use` of a mutation also applies a helper that only selects fields and maps them.
 */
export type Helper<T extends AnyRowSource, E extends HelperEffect, A extends unknown[]> = <
  S extends HelperInput<T, E>,
  Kind extends SelectQueryKind,
>(
  query: SelectQuery<S, Kind>,
  ...args: A
) => E extends HelperEffect ? SelectQuery<ApplyEffect<S, E>, Kind> : never

/** Helper of any table, effect, and arguments. */
// oxlint-disable-next-line typescript/no-explicit-any -- a helper of any effect and arguments
export type AnyHelper = Helper<AnyRowSource, any, any>

/** Type of a record of the fields that a helper of effect `E` selects, or of what its `map` gives, for each effect of a union. */
export type HelperResult<E extends HelperEffect> = E extends HelperEffect
  ? E["mapped"] extends true
    ? AppliedResult<E["output"], EmptyRecord> | AppliedFields<E["extension"]["fields"], EmptyRecord>
    : E["fields"]
  : never

/**
 * Defines a reusable helper of a table that filters, selects fields, converts them with `map`, and applies `take`, `optional`, `nullable`, and `required`, used with `use` or called with a query.
 *
 * `helper` receives the query it is applied to and any further arguments, and returns the query with its clauses.
 * Defined with a query of a schema, such as `schema.form`, it can select the relations of the table in that schema, and applies to queries whose schema has them.
 * The helper returns a query of the same kind as the one it is applied to, bound to the same `Db` if any.
 * A helper that only selects fields and maps them also applies to an insert, an update, and a delete with their `use`, where it selects what they return; other methods fail there.
 */
export function defineHelper<
  T extends AnyRowSource,
  // oxlint-disable-next-line typescript/no-explicit-any -- a query of any state
  R extends SelectQuery<any, SelectQueryKind>,
  A extends unknown[],
  C extends SchemaContext = NoRelations,
>(
  table: TableOrQuery<T, C>,
  helper: (
    query: SelectQuery<HelperState<T, C>, SelectQueryKind>,
    ...args: A
  ) => R & CheckResult<R["types"]>,
): Helper<T, ReadEffect<R["types"]>, A>
export function defineHelper(
  _table: unknown,
  helper: (query: AnySelectQuery, ...args: unknown[]) => AnySelectQuery,
): unknown {
  return (query: AnySelectQuery, ...args: unknown[]) =>
    requireDerived(query, helper(query, ...args), "The callback of a helper")
}
