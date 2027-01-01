import type { GuaranteedColumnKeys, IsIndexKey, PickSelectedColumns } from "kern-db/builder"

import type { GroupValue } from "../expression/aggregates"
import type { AnyExpression, TypedExpression } from "../expression/expression"
import type { OperandValue } from "../expression/operators/comparison"
import type {
  AnyRowSource,
  ColumnShape,
  ReadableColumns,
  ReadableKey,
  ReadableRecord,
  Selectable,
} from "../table/table"
import type { ArgumentOfEach, IsAny, Simplify } from "../utils/type-helpers"

import type { QueryBinding } from "./binding"
import type { TransformedQuery, TransformedQueryState } from "./conversion"
import type { Fixed } from "./fixed"
import type { TypedOperand } from "./operand"
import type { QueryResult } from "./rows"
import type { QueryOf } from "./select"
import type { ColumnValueType, OperandValueType } from "./select-method-state"
import type { EmptyRecord, SelectQueryState, StateOf } from "./state"

/** Expressions, nested queries, and fixed fields selected under the keys of the result fields; a record has no symbol keys. */
export interface Selection {
  readonly [key: string]: TypedExpression | NestedQuery | Fixed<unknown>
  readonly [key: symbol]: never
}

/** Query whose rows a selection nests as the value of a field: a query of any state and binding, such as a query of a relation, also converted by `map` or `transform`. */
export type NestedQuery =
  | QueryOf<SelectQueryState>
  | TransformedQuery<TransformedQueryState, QueryBinding>

/** Arguments of `select` of a query over table `T` without the callback: keys of columns and computed columns, and `"*"` for all columns of the database. */
export type SelectionKeys<T extends AnyRowSource> = readonly ("*" | (ReadableKey<T> & string))[]

// If the keys include "*" (even through `string`), let the overload of SelectionKeys handle every nonempty list.
// See contributing/decisions/queries/keys-before-a-callback-of-select.md.
/** Keys for the overload that selects each column by name, without checking for `"*"` in the result. */
export type ListedKeys<T extends AnyRowSource> = readonly ("*" extends ReadableKey<T>
  ? never
  : ReadableKey<T> & string)[]

/** Record that `select` of `Keys`, which may include `"*"`, returns from table `T`. */
export type RecordFromSelectionKeys<
  T extends AnyRowSource,
  Keys extends SelectionKeys<T>,
> = Keys extends readonly ["*"]
  ? Selectable<T>
  : "*" extends KeysToCheckForAll<Keys>
    ? RecordWithAll<
        T,
        FieldsOfAll<Selectable<T>, Keys>,
        FieldsBesideAll<ReadableRecord<T>, T, Keys>
      >
    : FieldsByName<ReadableRecord<T>, AsColumnKeys<T, Keys>>

/** `fieldTypes` part of the state after `select` of `Keys`, which may include `"*"`, from table `T`; `F` is this part before it. */
export type FieldTypesAfterSelectionKeys<
  F,
  T extends AnyRowSource,
  Keys extends SelectionKeys<T>,
> = Keys extends readonly ["*"]
  ? SelectedFieldTypes<F, ColumnFieldTypes<T, keyof T["columns"]>>
  : "*" extends KeysToCheckForAll<Keys>
    ? SelectedFieldTypes<
        SelectedFieldTypes<F, FieldsOfAll<ColumnFieldTypes<T, keyof T["columns"]>, Keys>>,
        FieldsBesideAll<ReadableFieldTypes<T>, T, Keys>
      >
    : SelectedFieldTypes<F, FieldsByName<ReadableFieldTypes<T>, AsColumnKeys<T, Keys>>>

/** Operators and inputs of the fields of `ReadableRecord<T>`, including named fields covered by an index signature. */
export type ReadableFieldTypes<T extends AnyRowSource> = {
  -readonly [K in keyof ReadableColumns<T>]: ColumnValueType<T, K>
}

/** Keys that can select all columns, counting `"*"` beside a key of type `string` only when a position in the list guarantees it. */
type KeysToCheckForAll<Keys extends readonly PropertyKey[]> = string extends Keys[number]
  ? GuaranteedColumnKeys<Keys>
  : Keys[number]

// Narrow only the list, so that TypeScript can still read a known field and its operators when T is a type parameter.
/** The tuple of column names after ruling out `"*"` in `Keys`. */
type AsColumnKeys<T extends AnyRowSource, Keys> = Keys extends infer List extends
  readonly ReadableKey<T>[]
  ? List
  : never

// Distribute over the lists first, so that a selection by a generic list keeps earlier fields readable.
// Inspect only the selected keys, since the table may have many more columns.
// See contributing/decisions/queries/keys-before-a-callback-of-select.md.
/** Fields of `Row` selected by the column names in `Keys`, required where the list guarantees them. */
export type FieldsByName<Row, Keys extends readonly (keyof Row)[]> = Keys extends unknown
  ? true extends NeedsColumnLookup<Keys[number]>
    ? ColumnFields<Row, PickSelectedColumns<Row, Keys>>
    : PickSelectedColumns<Row, Keys>
  : never

/** Whether a member of `K` can pick an inherited property or miss a named field under an index signature. */
// oxlint-disable-next-line typescript/no-wrapper-object-types -- Unlike `Object`, `object` has no keys.
type NeedsColumnLookup<K extends PropertyKey> = K extends keyof Object ? true : IsIndexKey<K>

/** Type of the column that `get`, `pluck`, or an aggregate reads by key `K`. */
export type ScalarColumnType<T extends AnyRowSource, K extends ReadableKey<T>> = ScalarColumns<
  ReadableColumns<T>,
  K
>[K]["type"]

// A condition on K itself hides the operators of a generic key in having.
// Map only K, since mapping every column would give a literal such as "name" the values of the whole string index.
/** Columns that `K` can name in each member of a union, with the type of each key kept separately. */
type ScalarColumns<Columns extends ColumnShape, K extends keyof Columns> = Columns extends unknown
  ? { [P in K]: ColumnField<Columns, P, Columns[P]> }
  : never

// When the same column appears on both sides, the required field wins over the optional one.
// An index signature can also cover other fields, so it needs the full merge.
/** Record of the columns selected by `"*"` and the keys beside it in one call. */
type RecordWithAll<T extends AnyRowSource, Stored, Extra> =
  keyof T["columns"] extends NamedKeys<T["columns"]>
    ? Stored & Extra
    : MergeSelection<Stored, Extra>

/** Fields `Stored` of the columns of the database, which `"*"` selects, optional when `Keys` may lack `"*"`. */
type FieldsOfAll<Stored, Keys extends readonly PropertyKey[]> =
  "*" extends GuaranteedColumnKeys<Keys> ? Stored : Partial<Stored>

// A key chosen at runtime would make the field of a column that `"*"` guarantees optional.
/** Fields of `Row` that the keys beside `"*"` select, without the columns of table `T` that `"*"` guarantees. */
type FieldsBesideAll<
  Row,
  T extends AnyRowSource,
  Keys extends readonly ("*" | keyof Row)[],
> = ColumnFields<
  Row,
  PickSelectedColumns<Row & { "*": unknown }, Keys>,
  "*" | ("*" extends GuaranteedColumnKeys<Keys> ? NamedKeys<T["columns"]> : never)
>

/** Fields picked from `Row` except for `Omitted`, with the values that a lookup by each key can return. */
type ColumnFields<Row, Picked, Omitted = never> = {
  [K in keyof Picked as K extends Omitted ? never : K]: ColumnField<Row, K, Picked[K]>
}

/** Value picked by `K`, including named fields that the index signature alone would miss. */
// oxlint-disable-next-line typescript/no-wrapper-object-types -- Unlike `Object`, `object` has no keys.
type ColumnField<Row, K extends PropertyKey, Value> = K extends keyof Object
  ? // Give `toString` and the other members of Object an own property before looking them up under a string index.
    // Keeping Row in the lookup preserves the operators of a known column in code generic over the table.
    (Row & Record<K, OwnField<Row, K>>)[K]
  : IsIndexKey<K> extends true
    ? Value | Row[NamedKeys<Row> & K]
    : Value

/** Keys declared individually in `Row`, including those covered by an index signature. */
type NamedKeys<Row> = keyof {
  [K in keyof Row as IsIndexKey<K> extends true ? never : K]: true
}

/** Type that no callback of `select` has, naming the reason to reject arguments with alternatives, such as a key or a callback: their type does not tell which fields they select together. */
export interface AmbiguousSelection {
  readonly "select takes one list of columns and one callback, without alternatives": never
}

/** Record of the values of the expressions, of the nested rows, and of the fixed fields of a selection. */
export type SelectionResult<S extends Selection> = {
  [K in keyof S]: FieldValue<S[K]>
}

/** Record of a selection in a query of groups. */
export type GroupSelectionResult<S extends Selection> = {
  [K in keyof S]: GroupFieldValue<S[K]>
}

/** Value of a field selected in a group, leaving nested queries and fixed fields unchanged. */
type GroupFieldValue<V> = V extends GroupValue<infer T> ? T : FieldValue<V>

/** Value of an operand in a query of groups. */
export type GroupOperandValue<E> = E extends GroupValue<infer T> ? T : OperandValue<E>

/** Value of a selected field: of an expression, of the nested rows of a query as the result of executing it, or of a fixed field, for each member of a union of them. */
type FieldValue<V> = V extends NestedQuery
  ? QueryResult<StateOf<V>>
  : V extends Fixed<infer T>
    ? T
    : ExpressionValue<V>

// Distributes over a union of selections first, since the keys of the union are only those that every branch has.
/** Relations whose records the nested queries of a selection select, for every branch of a union of selections. */
export type SelectionUses<S extends Selection> = S extends unknown
  ? S[keyof S] extends infer V
    ? V extends NestedQuery
      ? StateOf<V>["uses"]
      : never
    : never
  : never

/** Value of a selected expression. */
export type ExpressionValue<E> = E extends AnyExpression<infer T> ? T : never

/** Values that the type of an expression encodes, such as in place of its value; of a union, those that the type of every expression encodes. */
export type ExpressionInput<E> = ArgumentOfEach<EncodedBy<E>>

/** Function of the values that the type of expression `E` encodes, one for each expression of a union. */
type EncodedBy<E> = E extends AnyExpression<unknown, infer I> ? (value: I) => void : never

/** Marker of the input fields of a helper, carrying the keys of the fields that its callback has selected, also through another helper, and of those that the `map` of that helper removes. */
export interface HelperFields<Keys extends PropertyKey = PropertyKey> {
  // A well-known symbol, which declarations name without an import, so that a module exports a helper whose `map` nests the record inside its result.
  // No record of a query has the key, and neither does the type of any built-in object.
  // An object, so that a conversion of every field of a record, such as to strings, changes the marker too.
  readonly [Symbol.isConcatSpreadable]: HelperFieldKeys<Keys>
}

/** Keys of the marker of the input fields of a helper. */
export interface HelperFieldKeys<Keys> {
  readonly keys: Keys
}

/** Record `R` without the marker of the input fields of a helper, if any; `any` stays `any`. */
type WithoutHelperFields<R> =
  IsAny<R> extends true
    ? R
    : R extends unknown
      ? keyof HelperFields extends keyof R
        ? { [K in keyof R as K extends keyof HelperFields ? never : K]: R[K] }
        : R
      : never

// In the `fieldTypes` part rather than in the result, so that `map` gives the result of its callback as it is, also in generic code.
/** `fieldTypes` part of the state of a query after `map` gives `R` for a row `Row`, which follows part `F`: in a helper, it adds the keys of the fields of `R`, which a later `map` may remove. */
export type MappedFieldTypes<F, Row, R> = R extends HelperFields
  ? MappedFields<F, IsMarkerOfRow<R[keyof HelperFields], Row>, keyof RecordFields<R>>
  : F

/** Keys of the fields that the calls of `map` give in a helper. */
interface MappedKeys {
  // They also keep the state of a branch of a helper that gives extra fields from being reduced to one that gives fewer, as the keys of the marker do for `select`.
  /** Keys that a result of the last call gives. */
  readonly last: PropertyKey
  /** Keys that a result of an earlier call gives, so that a result without one of them has removed its field; every key when the marker of a result of the last call is not that of its row. */
  readonly earlier: PropertyKey
}

/** `fieldTypes` part of the state after `map` in a helper, which follows part `F` and gives the fields `Keys`, for each member of its result; `OfRow` tells whether the marker of the result is that of its row. */
interface MappedFields<F, OfRow extends boolean, Keys extends PropertyKey> extends MappedKeys {
  readonly last: Keys
  // Another marker comes from a record inside the row, such as one that an earlier `map` wrapped, whose fields the keys do not tell, or from a record of another query, which lacks the fields selected before the helper.
  readonly earlier: OfRow extends true ? LastMappedKeys<F>["last" | "earlier"] : string
}

// A marker tells its keys rather than its query, so a record of another query with the same keys passes for the row.
/** Whether marker `Marker` of a result of `map` is that of a record of the row `Row`, each member of which has a marker or is no object. */
type IsMarkerOfRow<Marker, Row> = [Row] extends [HelperFields | Primitive]
  ? true extends MatchesMarker<Marker, Row>
    ? true
    : false
  : false

// An alias of its own, since a conditional type does not distribute over a parameter that the one around it narrows, as `IsMarkerOfRow` narrows `Row`.
/** Whether marker `Marker` lists the same keys as that of `Row`, for each member of `Row`. */
type MatchesMarker<Marker, Row> = Row extends HelperFields
  ? [Marker, Row[keyof HelperFields]] extends [Row[keyof HelperFields], Marker]
    ? true
    : false
  : false

/** Value that is not an object, so that it holds no record. */
type Primitive = string | number | bigint | boolean | symbol | null | undefined

/** `MappedKeys` of the `fieldTypes` part `F` of a state, also before a helper that only filters; `never` without `map` in a helper. */
type LastMappedKeys<F> = F extends MappedKeys
  ? F
  : F extends SelectedFieldTypes<infer P, unknown>
    ? LastMappedKeys<P>
    : never

/** What `map` of a helper gives in place of a record, for the members of its result `R` without the marker; `any` stays `any`. */
export type ReplacingRow<R> = R extends HelperFields ? never : WithoutHelperFields<R>

/** Fields that `map` of a helper adds to a record or replaces, and the keys of those that it removes from the record, always or possibly. */
export interface RowExtension {
  readonly fields: object
  readonly removed: PropertyKey
  readonly maybeRemoved: PropertyKey
}

// TypeScript copies the marker through a spread and through the rest of a destructured row, which lacks the fields taken from it: the keys that the helper has selected or an earlier `map` has given tell such a field from those of `R`.
/** What `map` of a helper changes in a record, for the members of its result `R` with the marker, where `F` is the `fieldTypes` part of its state. */
export type ExtendingRow<R, F> =
  IsAny<R> extends true
    ? never
    : R extends HelperFields<infer Keys>
      ? RowExtensionOf<RecordFields<R>, Keys | LastMappedKeys<F>["earlier"]>
      : never

/** `RowExtension` of a record `R` of a helper that knows the fields `Known`: those that it has selected and those that an earlier `map` has given. */
type RowExtensionOf<R, Known extends PropertyKey> = {
  readonly fields: WithoutHelperFields<R>
  readonly removed: Exclude<Known, keyof R>
  // An optional field of `R` may be one that `map` removes and adds back only sometimes.
  // Its key is taken from those of `R`, since `Known` may hold a key of any string instead, such as after a selection under one.
  readonly maybeRemoved: Extract<OptionalKeys<R>, Known>
}

/** Keys of the optional fields of record `R`. */
type OptionalKeys<R> =
  R extends Required<R> ? never : { [K in keyof R]-?: {} extends Pick<R, K> ? K : never }[keyof R]

/** Record `Previous` after `map` of a helper that extends it by `E`, for each member of a union of extensions. */
export type ExtendedRow<Previous, E extends RowExtension> = E extends RowExtension
  ? MergeSelection<
      RemainingFields<Previous, E["removed"], E["maybeRemoved"]>,
      AppliedFields<E["fields"], Previous>
    >
  : never

/** Levels of a value, from the value itself, in which types look for the records that `map` of a helper nests in its result. */
type NestingDepth = 0 | 1 | 2 | 3 | 4 | 5

/** `NestingDepth` of what a value holds, under that of the value. */
type DeeperLevel = readonly [0, 0, 1, 2, 3, 4]

// Types of other kinds, such as classes, interfaces, and functions, have no implicit index signature, so they do not match that of an object literal.
/** Records with the marker of a helper in value `V` of `map`, in `Depth` levels of object literals, arrays, and tuples; `never` without them. */
type MarkedRecordIn<V, Depth extends NestingDepth> = V extends Primitive
  ? never
  : IsAny<V> extends true
    ? never
    : Depth extends 0
      ? never
      : keyof HelperFields extends keyof V
        ? V
        : V extends readonly unknown[]
          ? // Each element of a tuple apart, since one of type unknown hides the others in a union.
            { [K in keyof V]-?: MarkedRecordIn<V[K], DeeperLevel[Depth]> }[number]
          : V extends { readonly [key: string]: unknown }
            ? { [K in keyof V]-?: MarkedRecordIn<V[K], DeeperLevel[Depth]> }[keyof V]
            : never

// Field by field, so that a field of a type parameter leaves the types of the others, and the declarations of the merged record, as they are.
/** `AppliedResult` of each of fields `Fields`. */
export type AppliedFields<Fields, Previous> = {
  [K in keyof Fields]: AppliedResult<Fields[K], Previous>
}

/** Value `V` that `map` of a helper gives where the helper is applied to a query of records `Previous`: without the marker in the records nested in it, unless those of the query have it. */
export type AppliedResult<V, Previous> = V extends unknown ? AppliedMember<V, Previous> : never

// A type without a marked record stays as it is: a mapped type would copy it, and does not end for some recursive types.
/** `AppliedResult` of a member `V` of a union. */
export type AppliedMember<V, Previous> = [MarkedRecordIn<V, 5>] extends [never]
  ? V
  : UnmarkedResult<V, Previous>

// Records `Previous` with the marker are those of the callback of another helper, whose later `map` may take a nested record out, so it keeps the marker.
/** `AppliedMember` with a marked record. */
export type UnmarkedResult<V, Previous> = Previous extends unknown
  ? // Distributing over Previous keeps this alias in inferred generic declarations instead of expanding the mapped types.
    UnmarkedValue<V, Previous, 5>
  : never

/** Each member of value `V` without the marker in the records that `MarkedRecordIn` finds in `Depth` levels of it, unless records `Previous` have it, and with the types of the fields of `Previous` in those that `V` may lack. */
export type UnmarkedValue<V, Previous, Depth extends NestingDepth> = V extends unknown
  ? [MarkedRecordIn<V, Depth>] extends [never]
    ? V
    : // A copy of a class lacks its private members, so the type of such a class stays as it is.
      { [K in keyof V]: V[K] } extends V
      ? keyof HelperFields extends keyof V
        ? {
            [K in keyof V as K extends keyof HelperFields ? KeptMarker<K, Previous> : K]:
              | UnmarkedValue<V[K], Previous, DeeperLevel[Depth]>
              // The record keeps the field of the query where `map` does not give it.
              | ({} extends Pick<V, K> ? Previous[keyof Previous & K] : never)
          }
        : { [K in keyof V]: UnmarkedValue<V[K], Previous, DeeperLevel[Depth]> }
      : V
  : never

/** Key `K` of the marker where records `Previous` have it, and `never` otherwise. */
type KeptMarker<K, Previous> =
  IsAny<Previous> extends true ? never : K extends keyof Previous ? K : never

// The marker gets the keys `MaybeRemoved` with the fields that the record then merges, which have them.
/** Record `R` without the fields `Removed`, whose keys the marker of a helper keeps, and with the fields `MaybeRemoved` optional; `any` stays `any`. */
type RemainingFields<R, Removed extends PropertyKey, MaybeRemoved extends PropertyKey> = [
  Removed | MaybeRemoved,
] extends [never]
  ? R
  : IsAny<R> extends true
    ? R
    : R extends unknown
      ? {
          [
            K in keyof R as K extends Removed | MaybeRemoved ? never : K
          ]: K extends keyof HelperFields ? ExtendedKeys<R[K], Removed> : R[K]
        } & { [K in keyof R as K extends MaybeRemoved ? K : never]?: R[K] }
      : never

/** Marker keys `Previous` with the keys `Keys` of fields that the helper has selected or removed. */
type ExtendedKeys<Previous, Keys> =
  Previous extends HelperFieldKeys<infer K> ? HelperFieldKeys<K | Keys> : never

/** Records with `Fields` added or replaced, for each branch of either record type; `any` stays `any`. */
export type MergeSelection<Previous, Fields> = Previous extends unknown
  ? // Distributing over Previous keeps this alias in inferred generic declarations instead of expanding its mapped types.
    Fields extends unknown
    ? keyof Previous extends never
      ? // Keep Previous in this branch too, so that a later select can still read its known fields while the check is unresolved in generic code.
        InitialFields<Previous & Fields>
      : MergeFields<RecordFields<Previous>, RecordFields<Fields>> &
          (IsAny<Previous> extends true ? Previous : unknown)
    : never
  : never

// `& {}` shows the fields in errors and editors instead of the alias and its arguments.
/** Fields of the first selection, with numeric keys normalized and a missing value allowed for each index signature. */
type InitialFields<F> = {
  [K in keyof F as K extends number ? `${K}` : K]: IsIndexKey<K> extends true
    ? F[K] | undefined
    : F[K]
} & {}

/** Fields with numeric keys represented as the string keys used in result records. */
type RecordFields<Fields> = Fields extends unknown
  ? // Most selections already have string keys, so they need no mapped copy.
    [Extract<keyof Fields, number>] extends [never]
    ? Fields
    : { [K in keyof Fields as K extends number ? `${K}` : K]: Fields[K] }
  : never

/** Key used to look up a selected field without matching a member inherited from Object. */
type OwnFieldKey<K extends PropertyKey> = K extends string ? `:${K}` : K

/** Fields under their lookup keys, retaining explicit properties, index signatures and optionality. */
type OwnFields<F> = { [K in keyof F as OwnFieldKey<K>]: F[K] }

/** Value of field `K` of `F` without a fallback to an inherited member. */
type OwnField<F, K extends PropertyKey> = OwnFields<F>[OwnFieldKey<K> & keyof OwnFields<F>]

/** Merge of normalized fields, retaining the previous value when an optional replacement is absent. */
type MergeFields<Previous, Fields> = Simplify<
  {
    [
      K in keyof Previous as K extends keyof Fields
        ? OwnFields<Fields> extends Record<OwnFieldKey<K>, unknown>
          ? never
          : K
        : K
    ]: K extends keyof HelperFields
      ? // A branch selecting extra keys must not be reduced to one selecting fewer fields or none.
        ExtendedKeys<Previous[K], keyof Fields>
      : IsIndexKey<K> extends true
        ? // An open key can name a field selected on either side of the merge.
          Previous[K] | Fields[K & keyof Fields] | undefined
        : K extends keyof Fields
          ? // A decoder can return undefined, so it cannot be excluded as merely an absent property.
            Previous[K] | OwnField<Fields, K>
          : Previous[K]
  } & {
    // Optional overlapping fields are handled above to preserve the input field's requiredness.
    [
      K in keyof Fields as K extends keyof Previous
        ? OwnFields<Fields> extends Record<OwnFieldKey<K>, unknown>
          ? K
          : never
        : K
    ]: IsIndexKey<K> extends true ? Fields[K] | Previous[K & keyof Previous] | undefined : Fields[K]
  }
>

/** Types of the values of columns `K` of table `T` as selected fields: the values that each encodes and its operators. */
export type ColumnFieldTypes<T extends AnyRowSource, K extends ReadableKey<T>> = {
  [P in K]: ColumnValueType<T, P>
}

// A fixed field and the rows of a nested query other than of one value have no type of a value, so the callback of `having` gets them without operators; a query of one value, such as of `get`, has the type of its value, though reading its field throws there, as for any nested rows.
/** Types of the values of the expressions and the queries of one value of selection `Sel`, under the keys of the result records, as `MergeSelection` normalizes them. */
export type SelectionFieldTypes<Sel> = {
  [K in keyof Sel as K extends number ? `${K}` : K]: FieldType<Exclude<Sel[K], undefined>>
}

// Not `unknown`, which would hide the types of the other members of a union, such as `VaryingFieldMarker`.
/** Stands for the type of the value of a selected field without one: a fixed field, or the rows of a nested query. */
export interface UntypedFieldMarker {
  readonly field: "untyped"
}

/** Stands for the type of the value of a selected field of a query over `unionAll` that is only in the records, since the queries do not have it as a common column. */
export interface VaryingFieldMarker {
  readonly field: "varying"
}

/** Type of the value of a selected field `F`, for each member of a union of them, so that each keeps its own operators and values. */
type FieldType<F> = F extends TypedOperand
  ? F extends GroupValue<infer T, infer M>
    ? OperandValueType<F> & { readonly group: T; readonly groupMapping: M }
    : OperandValueType<F>
  : UntypedFieldMarker

/** Record `R` of a query whose rows become groups, with field types `F`. */
export type GroupedRecord<R, F> =
  IsAny<R> extends true
    ? R
    : R extends unknown
      ? {
          // An absent field contributes undefined to the record, not to the nullability of an aggregate that is present.
          [K in keyof R]: K extends keyof F ? GroupedField<R[K], Exclude<F[K], undefined>> : R[K]
        }
      : never

/** Value of a selected field after grouping, restricted to its possible decoded results in a nonempty group. */
export type GroupedField<V, D> = [D] extends [{ readonly group: infer G }] ? V & G : V

/** Types of the values of fields `P` with those of fields `N` added or replaced, by the rules of `MergeSelection`, for each branch of either. */
export type MergeFieldTypes<P, N> = P extends unknown
  ? N extends unknown
    ? // Inside the distribution, so that the keys of a union do not hide those of a branch.
      [keyof N] extends [never]
      ? P
      : [keyof P] extends [never]
        ? N
        : MergeFields<P, N>
    : never
  : never

// An interface defers the merge until the types are read, such as by `having`: comparing states, such as with the constraint of a helper, relates its type arguments, and only a structural comparison of them merges the types.
// `P` is declared covariant, since TypeScript measures it as bivariant through the conditional types of the merge, which would relate a fixed field to a field of an expression.
/** Types of the values of the selected fields of a query: those of `P`, the `fieldTypes` part of the state before a selection, with `N` added or replaced. */
export interface SelectedFieldTypes<out P, N> {
  readonly types: MergeFieldTypes<SelectedFieldTypesOf<P>, N>
}

/** Types of the values of the selected fields of the `fieldTypes` part `F` of a state, by key; none for `EmptyRecord` of a query without selected fields. */
export type SelectedFieldTypesOf<F> =
  F extends SelectedFieldTypes<unknown, unknown> ? F["types"] : EmptyRecord
