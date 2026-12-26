import type { OneRow, ResultRows, ValueRows } from "kern-db/builder"

import type { NoRelations, SchemaContext, UsableRelation, UsedRelation } from "../schema/relation"
import type { AnyRowSource } from "../table/table"
import type { KeysOfEach } from "../utils/type-helpers"

import type { QueryBinding } from "./binding"
import type { AnySelectQuery, ChangeState, SelectQuery, TableOrQuery } from "./select"
import { requireDerived } from "./select"
import type { FilteredStateRows, GroupedState } from "./select-method-state"
import type {
  AppliedFields,
  AppliedResult,
  ExtendedRow,
  ExtendingRow,
  GroupedField,
  GroupedRecord,
  HelperFields,
  MergeSelection,
  ReplacingRow,
  RowExtension,
  SelectedFieldTypes,
  SelectedFieldTypesOf,
} from "./selection"
import type {
  EmptyRecord,
  Grouped,
  HelperGuarantee,
  QueryStateOf,
  SelectQueryState,
  StateOf,
} from "./state"

/**
 * State of the query that the callback of a helper of table `T` with schema context `C` receives: the fields of the query the helper is applied to, and all its rows.
 *
 * It is guaranteed, so that the state that the callback returns tells whether the callback ends the guarantee of the query the helper is applied to.
 */
interface HelperState<T extends AnyRowSource, C extends SchemaContext> extends QueryStateOf<T> {
  // The schema context survives `pluck` and `get`, which discard the marker of the input fields.
  // It leaves out `refs`, such as `$through`, since the effect does not require them of the queries that the helper is applied to.
  readonly schema: SchemaContext<C["relations"], C["key"]> & { readonly helper: true }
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
 * Effect of a helper on the selection, rows mode, relations, joined sources and guarantee of a row of a required relation.
 *
 * `reads` lists the relations of the helper's schema that its callback may read from the query it receives, and `key` identifies its table there.
 */
export interface HelperEffect {
  /** Whether the helper guarantees that the query is grouped. */
  readonly grouped: boolean
  readonly fields: object
  // Object types with and without an optional key, or a union with and without a member that has additional keys, are assignable to each other, so `fields` alone does not tell them apart.
  /** Keys of the fields that it selects or `map` adds, always or possibly, only to compare helpers. */
  readonly keys: PropertyKey
  /** Types of the values of the fields it selects, the `fieldTypes` part of the state that its callback returns, which `having` and the narrowing of grouped selections read. */
  readonly fieldTypes: unknown
  /** Whether the helper selects a value with `pluck` or `get`, converts records with `map`, or keeps records. */
  readonly value: SelectQueryState["value"]
  /** Type of the selected value, including its operators and the inputs it accepts. */
  readonly valueType: unknown
  /** The selected value or what `map` returns in place of a record, or `never` when the helper keeps or extends the records. */
  readonly output: unknown
  /** What `map` changes in each record while keeping its other fields, and `never` without such a conversion. */
  readonly extension: RowExtension
  readonly rows: ResultRows
  readonly uses: UsedRelation
  readonly reads: UsedRelation
  readonly key: string
  readonly guaranteed: boolean
  /** What the sources that the helper joins add to the schema context of the query: `refs`, a `JoinedRefs` of each source, or `unknown` when a branch joins none. */
  readonly joined: unknown
}

// The effect holds the record of the selected fields without the marker, so that the record of a query does not get it.
/** Effect of a helper whose callback returns a query of state `S`, for each state of a union; `Branches` is the union of the states of all its branches. */
type ReadEffect<
  S extends SelectQueryState,
  Branches extends SelectQueryState = S,
> = S extends SelectQueryState
  ? {
      readonly grouped: S["aggregate"] extends Grouped ? true : false
      readonly fields: S["value"] extends false
        ? { [K in keyof S["result"] as K extends keyof HelperFields ? never : K]: S["result"][K] }
        : EmptyRecord
      readonly keys: S["value"] extends false
        ? Exclude<KeysOfEach<S["result"]>, keyof HelperFields>
        : S["value"] extends "mapped"
          ? KeysOfEach<ExtendingRow<S["result"], S["fieldTypes"]>["fields"]>
          : never
      readonly fieldTypes: S["value"] extends false ? S["fieldTypes"] : EmptyRecord
      readonly value: S["value"]
      readonly valueType: S["valueType"]
      readonly output: S["value"] extends true
        ? S["result"]
        : S["value"] extends "mapped"
          ? ReplacingRow<S["result"]>
          : never
      readonly extension: S["value"] extends "mapped"
        ? ExtendingRow<S["result"], S["fieldTypes"]>
        : never
      readonly rows: S["rows"]
      readonly uses: S["uses"]
      // Relations of the schema context that the uses match, so that uses widened to any relation require all of them.
      readonly reads: Extract<UsableRelation<S["schema"]["relations"]>, S["uses"]>
      // Checks all branches, because any branch that reads a relation requires the key of the table; without one, the helper has the same effect whether it is defined with a table or a schema.
      readonly key: [
        Extract<UsableRelation<Branches["schema"]["relations"]>, Branches["uses"]>,
      ] extends [never]
        ? string
        : S["schema"]["key"]
      readonly guaranteed: EffectGuarantee<S, Branches>
      // The union of the references of all branches, so that branches that differ only by their joins give one query rather than a union, which rejects the methods that change the state.
      // Those of a branch that joins nothing are `unknown`, which absorbs the others, so types give only the sources that every branch joins.
      readonly joined: unknown extends Branches["schema"]["refs"]
        ? unknown
        : { readonly refs: Branches["schema"]["refs"] }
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

// Only records need the marker of the input fields, since a value replaces them all.
// After `map`, `valueType` tells a query of records that it converts, whose fields `map` read, from a query of values.
/** `unknown` if every branch returns records with the marker, a conversion of records by `map`, or a value of the input query, and `HelperError` otherwise. */
type CheckResult<S extends SelectQueryState> = [S] extends [
  | { readonly result: HelperFields; readonly value: false }
  | { readonly value: "mapped"; readonly valueType: never }
  | { readonly value: true; readonly aggregate: false; readonly schema: { readonly helper: true } },
]
  ? unknown
  : HelperError<"Return a query derived from the input. Call clearSelect, aggregate methods, and exists outside the helper. To map values, call map after the helper">

// The checks constrain the state of the query rather than test it with a conditional type, which TypeScript defers for a generic state, such as of a function that applies a helper.
// A generic state passes them through its own constraint, such as `S extends QueryStateOf<T> & { readonly value: false }`.
/** State of a query over table `T` that accepts a helper of effect `E`. */
type HelperInput<T extends AnyRowSource, E extends HelperEffect> = QueryStateOf<
  T,
  ReadsContext<E>
> &
  ValueCheck<E> &
  (true extends E["grouped"] ? { readonly aggregate: false } : unknown) &
  (unknown extends E["joined"] ? unknown : { readonly rows: "many" })

// A value may follow a selection or `nullable` that the effect cannot see, so even one such branch requires records.
/** Constraint of `value` of a query that accepts a helper of effect `E`. */
type ValueCheck<E extends HelperEffect> = true extends E["value"]
  ? RecordRows<"A helper that returns values requires a query of records">
  : "mapped" extends E["value"]
    ? RecordRows<"A helper cannot apply map to a query made by get, pluck, an aggregate, or map">
    : "nullable" extends E["rows"]
      ? RecordRows<"A helper cannot apply nullable to a query made by get, pluck, an aggregate, or map">
      : [E extends HelperEffect ? keyof E["fields"] : never] extends [never]
        ? true extends E["grouped"]
          ? UnmappedRows
          : unknown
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

// Choosing the changes inside one ChangeState costs fewer instantiations per helper than choosing between two states.
/** Applies the effects on the joined sources, the selection, and the rows after the grouping guaranteed by the helper. */
type ApplySelectionEffect<S extends SelectQueryState, E extends HelperEffect> = ChangeState<
  S,
  {
    // Without a condition on `E`, which keeps TypeScript 6 from giving one query for branches of different rows modes.
    schema: S["schema"] & E["joined"]
    result: E["value"] extends true
      ? S["aggregate"] extends Grouped
        ? GroupedField<E["output"], E["valueType"]>
        : E["output"]
      : AppliedRecord<S, E>
    fieldTypes: E["value"] extends true
      ? S["fieldTypes"]
      : SelectedFieldTypes<S["fieldTypes"], SelectedFieldTypesOf<E["fieldTypes"]>>
    value: E["value"] extends false ? S["value"] : E["value"]
    valueType: E["value"] extends true ? E["valueType"] : S["valueType"]
    rows: E["value"] extends true ? ValueRows<AppliedRows<S, E>> : AppliedRows<S, E>
    uses: S["uses"] | E["uses"]
    guaranteed: AppliedGuarantee<S, E["guaranteed"]>
  }
>

/** Result of a helper that maps records, selects fields, or leaves the input result alone. */
type AppliedRecord<S extends SelectQueryState, E extends HelperEffect> = E["value"] extends "mapped"
  ? AppliedResult<E["output"], S["result"]> | ExtendedRow<S["result"], E["extension"]>
  : [keyof E["fields"]] extends [never]
    ? S["result"]
    : MergeSelection<
        S["result"],
        S["aggregate"] extends Grouped
          ? GroupedRecord<E["fields"], SelectedFieldTypesOf<E["fieldTypes"]>>
          : E["fields"]
      >

// `required` also leaves `one`, which the effect cannot tell from `take`, so a query of one row keeps its mode in types while `required` changes it to `one`.
/** Rows after filtering and taking one row, before a value makes a missing row optional. */
type AppliedRows<S extends SelectQueryState, E extends HelperEffect> = E["rows"] extends "many"
  ? EffectRows<S, E["guaranteed"]>
  : E["rows"] extends "one"
    ? OneRow<EffectRows<S, E["guaranteed"]>>
    : E["rows"]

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

// `select("name")` and a callback that selects the same column give the types of the values in different forms.
/** Effect `E` as helpers compare it: without the types of the values that it selects. */
type ComparedEffect<E extends HelperEffect> = E extends HelperEffect
  ? Omit<E, "fieldTypes" | "valueType">
  : never

// The annotation is needed without `strictFunctionTypes`, where the function is bivariant, as for `ExactColumns`.
/** Invariant wrapper of what `ComparedEffect` gives; its property names the reason in errors. */
interface ExactEffect<in out Compared> {
  readonly "these helpers have different effects; choose between them inside the callback of use": (
    effect: Compared,
  ) => Compared
}

/** Key of the member of `Helper` that tells apart helpers of different effects. */
declare const helperEffect: unique symbol

/**
 * Helper of `defineHelper` for queries over table `T`: it applies effect `E` to the query it receives with arguments `A` and returns a query with the same binding.
 *
 * Selected fields replace earlier fields under the same keys, and `pluck` and `get` replace the whole selection.
 * A helper that selects fields or values or maps records requires a query of records.
 * `use` of a mutation also applies a helper that only selects fields and maps them.
 */
export interface Helper<T extends AnyRowSource, E extends HelperEffect, A extends unknown[]> {
  <S extends HelperInput<T, E>, Binding extends QueryBinding>(
    query: SelectQuery<S, Binding>,
    ...args: A
  ): E extends HelperEffect ? SelectQuery<ApplyEffect<S, E>, Binding> : never
  // TypeScript does not tell apart the calls of most helpers of different effects: contributing/decisions/queries/choice-between-helpers.md.
  /** Effect of the helper, only in types. */
  readonly [helperEffect]?: ExactEffect<ComparedEffect<E>>
}

/** Helper of any table, effect, and arguments. */
// oxlint-disable-next-line typescript/no-explicit-any -- a helper of any effect and arguments
export type AnyHelper = Helper<AnyRowSource, any, any>

/** The selected fields, the result of `map`, or one selected value for each branch of helper effect `E`. */
export type HelperResult<E extends HelperEffect> = E extends HelperEffect
  ? E["value"] extends true
    ? E["output"]
    : E["value"] extends "mapped"
      ? | AppliedResult<E["output"], EmptyRecord>
        | AppliedFields<E["extension"]["fields"], EmptyRecord>
      : E["fields"]
  : never

/**
 * Defines reusable clauses of a table, applied with `use` or by calling the helper with a query.
 *
 * `helper` receives the query it is applied to and any further arguments, and returns the query with its clauses.
 * Defined with a query of a schema, such as `schema.form`, it can select the relations of the table in that schema, and applies to queries whose schema has them.
 * The helper returns a query with the same binding as its input.
 * To map values selected by `pluck` or `get`, call `map` after the helper.
 * Call `clearSelect`, aggregate methods, `exists`, and `transform` outside the helper.
 * A helper that only selects fields and maps them also applies to an insert, an update, and a delete with their `use`, where it selects what they return.
 */
export function defineHelper<
  T extends AnyRowSource,
  // oxlint-disable-next-line typescript/no-explicit-any -- a query of any state
  R extends SelectQuery<any, QueryBinding>,
  A extends unknown[],
  C extends SchemaContext = NoRelations,
>(
  table: TableOrQuery<T, C>,
  helper: (
    query: SelectQuery<HelperState<T, C>, QueryBinding>,
    ...args: A
  ) => R & CheckResult<StateOf<R>>,
): Helper<T, ReadEffect<StateOf<R>>, A>
export function defineHelper(
  _table: unknown,
  helper: (query: AnySelectQuery, ...args: unknown[]) => AnySelectQuery,
): unknown {
  return (query: AnySelectQuery, ...args: unknown[]) =>
    requireDerived(query, helper(query, ...args), "The callback of a helper")
}
