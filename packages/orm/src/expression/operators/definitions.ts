import type { ApplySignature, GenericOperatorSignature } from "./generic"

/** Operator implementations by name; each receives the expression it is called on, followed by the call arguments. */
// oxlint-disable-next-line typescript/no-explicit-any -- operators accept and return arbitrary values
export type OperatorDefinitions<Self = any> = Record<
  string,
  (self: Self, ...args: any[]) => unknown
>

/** Empty set of operators, of an expression with the base operators only. */
export type NoOperators = Record<never, never>

/** Method of an operator of a column of several queries that only some of its types have, or that differs between them: types reject to call it. */
export interface NotASharedOperator {
  readonly "the types of this column in the queries do not share this operator": never
}

declare const unsharedOperator: unique symbol

/** Definition of an operator that the types of a column of several queries do not share, whose method is `NotASharedOperator`. */
export interface UnsharedOperator {
  (self: unknown): never
  readonly [unsharedOperator]: true
}

// By the absence of the mark rather than by the result `never`, which TypeScript cannot check for an operator whose result is a type parameter.
/** Any definition of an operator other than `UnsharedOperator`. */
export interface SharedOperator<A extends unknown[], R> {
  // oxlint-disable-next-line typescript/no-explicit-any -- matches any operator definition
  (self: any, ...args: A): R
  readonly [unsharedOperator]?: never
}

/** Operators `O` replacing operators of `A` with the same names. */
export type MergeOperators<A extends OperatorDefinitions, O extends OperatorDefinitions> = Omit<
  A,
  keyof O
> &
  O

/** Operator methods of an expression of type `T` accepting values of type `I`, without the expression parameter of their definitions. */
export type BoundOperators<O extends OperatorDefinitions, T, I = T, M = undefined> = {
  [K in keyof O]: O[K] extends GenericOperatorSignature<infer S>
    ? ApplySignature<S, T, I, O, M>
    : // In a tuple, `any` does not match both branches, so that a call on an expression of any operators compiles.
      [O[K]] extends [SharedOperator<infer A, infer R>]
      ? (...args: A) => R
      : // Not a function, since the query that runs may lack the method, so reading a member of it, such as `bind`, would fail.
        NotASharedOperator
}
