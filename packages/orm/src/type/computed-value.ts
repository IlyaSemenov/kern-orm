import type { AcceptedNull } from "kern-db/builder"

/**
 * Type of a value that PostgreSQL computes from values `T`, such as their sum: a literal of `T` widens to `number`, `bigint`, or `string`, since the result can be another value, and other values stay, such as those of `transform`.
 *
 * It also drops a brand of a primitive.
 */
export type ComputedValue<T> = T extends number
  ? number
  : T extends bigint
    ? bigint
    : T extends string
      ? string
      : T

/** Result of computing a value from values `T` and an operand of values `V`, which is `NULL` when either can be. */
export type ComputedResult<T, V> = ComputedValue<Exclude<T, null>> | AcceptedNull<T | V>

/** Decoded result of an aggregate that computes a value from values `T` of conversions `M`: the widened values, and the value of `NULL` when the values can be `NULL` or the aggregate may have no values, which `Z` tells by `null`, or `never` otherwise. */
export type ComputedOutput<T, M, Z> = M extends {
  nonNull: infer N
  null: infer D
  sqlValue: infer S
}
  ? ComputedValue<N> | (null extends S | Z ? D : never)
  : ComputedValue<T> | Z

// Later expressions such as coalesce read the mapping to recover the result of a non-NULL value.
/** Value conversions for a computed expression with mapping `M` and operand values `V`. */
export type ComputedMapping<M, V> = M extends { nonNull: infer N; sqlValue: infer S }
  ? Omit<M, "nonNull" | "sqlValue"> & {
      readonly nonNull: ComputedValue<N>
      readonly sqlValue: ComputedResult<S, V>
    }
  : undefined

// Types do not tell the literals of `of` from those of `transform` whose `encode` takes exactly what its `decode` returns, so they widen both.
/**
 * Plain values that operations on the result of an aggregate that computes a value take, such as its comparisons and `coalesce`, for values `T`, inputs `I`, and conversions `M`.
 *
 * They widen only where, apart from `null`, the inputs are the values `T`, or with `M` both the values that the converted type accepts and those that it returns, as after `of`; other inputs show an encoder that may take no other values.
 */
export type ComputedInput<T, I, M> = M extends { storage: infer S; sqlValue: infer V }
  ? WidenedInput<I, S & V, S | V>
  : WidenedInput<I, T, T>

/** Inputs `I`, widened when, apart from `null`, they are among `Upper` and include `Lower`. */
type WidenedInput<I, Upper, Lower> = [NonNullable<I>] extends [Upper]
  ? [Exclude<Lower, null>] extends [I]
    ? ComputedValue<I>
    : I
  : I
