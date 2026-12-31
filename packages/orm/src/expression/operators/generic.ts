import type { SqlValue } from "../../type/type"
import type { AnyExpression } from "../expression"

import type { OperatorDefinitions } from "./definitions"

declare const operatorSignature: unique symbol

/** Runtime mark of generic operators. */
const genericOperatorBrand = Symbol("kern-orm.genericOperator")

/**
 * Signature of a generic operator: its method on an expression of values `T` that accepts compared values `I`, of a type with operators `O`.
 *
 * An interface extending it declares `method` with the members of `this` and the types that read them, such as `<V extends OperandOf<this>>(value: V) => Expression<BooleanResult<SqlValueOf<this, V>>>`.
 */
export interface OperatorSignature {
  /** Values of the expression before the conversions of `transformWithNull`, whose `null` tells that the expression can be `NULL`; `T` for a type without them; `SqlValueOf` adds those of operands. */
  readonly sqlValue: unknown
  /** Conversions of `transformWithNull` of the type, which `OperandOf` and `SqlValueOf` read; `undefined` without them. */
  readonly mapping: unknown
  readonly T: unknown
  readonly I: unknown
  readonly O: OperatorDefinitions
  // oxlint-disable-next-line typescript/no-explicit-any -- methods take and return arbitrary values
  readonly method: (...args: any[]) => unknown
}

// Intersecting with `object` keeps the alias in emitted declarations of bound methods, where inlining the signature can leave its constraints with an unbound `this`.
/**
 * Method of signature `S` on an expression of values `T` accepting values `I`, of a type with operators `O`.
 *
 * A signature reads the value types from `this`, because TypeScript cannot instantiate a generic function type with type arguments.
 */
export type ApplySignature<
  S extends OperatorSignature,
  T,
  I,
  O extends OperatorDefinitions = OperatorDefinitions,
  M = undefined,
> = (S & {
  readonly sqlValue: SqlValue<M, T>
  readonly mapping: M
  readonly T: T
  readonly I: I
  readonly O: O
})["method"] &
  object

// `ApplySignature` intersects `O` with `OperatorDefinitions` of `OperatorSignature`, whose index signature would replace `isNull` and `isNotNull` of an expression of these operators.
/** Operators of the type of the expression that a generic operator of signature `S` is called on, such as `OwnOperatorsOf<this>`, for a result that has the same type. */
export type OwnOperatorsOf<S extends OperatorSignature> = S["O"] extends OperatorDefinitions &
  (infer O extends OperatorDefinitions)
  ? O
  : never

/** Implementation of a generic operator of signature `S`: the expression it is called on, followed by the call arguments. */
export type GenericOperatorImplementation<
  S extends OperatorSignature,
  Self extends AnyExpression = AnyExpression,
> = (
  self: Self,
  ...args: Parameters<ApplySignature<S, unknown, unknown>>
) => ReturnType<ApplySignature<S, unknown, unknown>>

/** Operator created by `defineGenericOperator`, whose method has signature `S` on the expression it is called on. */
export interface GenericOperator<
  S extends OperatorSignature,
  Self extends AnyExpression = AnyExpression,
>
  extends GenericOperatorImplementation<S, Self>, GenericOperatorSignature<S> {}

/** Inference metadata of a generic operator, independent of its callable implementation. */
// Matching only metadata avoids recursively evaluating Boolean operators while inferring their own signatures.
export interface GenericOperatorSignature<S extends OperatorSignature> {
  readonly [genericOperatorBrand]: true
  /** Signature for type inference; absent at runtime. */
  readonly [operatorSignature]?: S
}

/**
 * Defines a generic operator: one definition for every type, which works with the values of the expression it is called on.
 *
 * It receives the expression with its own type, including a type derived with `transform`, and its method has signature `S` with the value types of the expression, such as `lt` of `orderingOperators`.
 * An operator defined as a plain function works with the values of the type it was added to instead.
 * `Self` restricts the types it can be added to with `withOperators`; derived types keep the operator after `transform`.
 */
export function defineGenericOperator<
  S extends OperatorSignature,
  Self extends AnyExpression = AnyExpression,
>(implementation: GenericOperatorImplementation<S>): GenericOperator<S, Self> {
  // Binding creates a new function, so marking it leaves the implementation an ordinary operator.
  return Object.assign(implementation.bind(undefined), {
    [genericOperatorBrand]: true as const,
  })
}

/** Tells whether an operator is generic, created by `defineGenericOperator`. */
export function isGenericOperator(operator: unknown): boolean {
  return typeof operator === "function" && genericOperatorBrand in operator
}
