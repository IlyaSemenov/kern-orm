// Types of the operators of the built-in types, which the declarations of consumers name, so that a declaration takes an operator that a later version adds to a built-in type.
// Built-in types share one only when their operators can never differ.
// `boolean` has `EqualityOperators` instead, the default operators of `Expression`, which the results of comparisons have.

import type {
  ArithmeticOperators,
  ExactArithmeticOperators,
} from "../expression/operators/arithmetic"
import type { MergeOperators, NoOperators } from "../expression/operators/definitions"
import type { EqualityOperators } from "../expression/operators/equality"
import type { JsonbOperators, JsonOperators } from "../expression/operators/json"
import type { OrderingOperators } from "../expression/operators/ordering"
import type { TextOperators } from "../expression/operators/text"
import type { VectorOperators } from "../expression/operators/vector"

/** Operators of the built-in text types: those of `orderingOperators` and `textOperators`. */
export type TextTypeOperators = MergeOperators<
  MergeOperators<NoOperators, OrderingOperators>,
  TextOperators
>

/** Operators of the built-in floating-point types: those of `orderingOperators` and `arithmeticOperators`. */
export type NumberTypeOperators = MergeOperators<
  MergeOperators<NoOperators, OrderingOperators>,
  ArithmeticOperators
>

/** Operators of the built-in integer types and `numeric`: those of `orderingOperators` and `exactArithmeticOperators`. */
export type ExactNumberTypeOperators = MergeOperators<
  MergeOperators<NoOperators, OrderingOperators>,
  ExactArithmeticOperators
>

/** Operators of `date`: those of `orderingOperators`. */
export type DateTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `time`: those of `orderingOperators`. */
export type TimeTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `timestamp`: those of `orderingOperators`. */
export type TimestampTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `timestamptz` and `timestamptzPortable`: those of `orderingOperators`. */
export type TimestamptzTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `interval`: those of `orderingOperators`. */
export type IntervalTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `uuid`: those of `orderingOperators`. */
export type UuidTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of the types of `enum`: those of `orderingOperators`. */
export type EnumTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `inet` and `cidr`: those of `orderingOperators`. */
export type NetworkTypeOperators = MergeOperators<NoOperators, OrderingOperators>

/** Operators of `bytea`: those of `equalityOperators`. */
export type ByteaTypeOperators = MergeOperators<NoOperators, EqualityOperators>

/** Operators of `json` and `jsonWithJsonNull`: those of `jsonOperators`, without `eq`, `ne`, and `in`, since PostgreSQL has no `=` for `json`. */
export type JsonTypeOperators = MergeOperators<NoOperators, JsonOperators>

/** Operators of `jsonb` and `jsonbWithJsonNull`: those of `equalityOperators` and `jsonbOperators`. */
export type JsonbTypeOperators = MergeOperators<
  MergeOperators<NoOperators, EqualityOperators>,
  JsonbOperators
>

/** Operators of `vector`: those of `equalityOperators` and `vectorOperators`. */
export type VectorTypeOperators = MergeOperators<
  MergeOperators<NoOperators, EqualityOperators>,
  VectorOperators
>

/** Operators of an array whose element type has SQL `=`: those of `equalityOperators`. */
export type ArrayTypeOperators = MergeOperators<NoOperators, EqualityOperators>

/** Operators of an array whose element type has no SQL `=`, which has none. */
export type ArrayWithoutEqualityTypeOperators = Record<never, never>
