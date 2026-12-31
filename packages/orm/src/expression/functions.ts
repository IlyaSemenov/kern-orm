// Functions of expressions, whose types follow the rules by which their results are `NULL`.

import type { JsonNull } from "kern-db"

import type { ExpressionNode } from "../ast/nodes"
import { createList, createNode } from "../ast/nodes"
import type { ScalarOperand, TypedOperand, TypedScalarQuery } from "../query/operand"
import { getScalarExpression } from "../query/operand"
import type { ExpressionInput, ExpressionValue } from "../query/selection"
import type { QueryValueType, StateOf } from "../query/state"
import { array } from "../type/builtins/array"
import { getIntegerType } from "../type/number"
import type { ExactNumberTypeOperators } from "../type/operators"
import type { AnyType, DecodedValue, Type, WithSqlNullability } from "../type/type"
import { checkType } from "../type/type"
import type { ArgumentOfEach, KeysOfEach } from "../utils/type-helpers"

import type { AnyExpression, Expression, ExpressionOperators, TypedExpression } from "./expression"
import {
  getType,
  isOperandSource,
  operandNode,
  toCastValueNode,
  toExpression,
  toFunctionOperandNode,
  toNode,
  toValueNode,
} from "./expression"
import type { Operand, OperandMapping, OperandValue, SqlOperandValue } from "./operators/comparison"
import type { OperatorDefinitions } from "./operators/definitions"
import type { HasEquality } from "./operators/equality"
import { hasEquality } from "./operators/equality"
import type { Predicate, PredicateQuery } from "./predicates"

/** Values that the type of the first operand `F` encodes; of a union, those that the type of every operand encodes. */
export type TypedOperandInput<F> = ArgumentOfEach<EncodedByOperand<F>>

/** Function of the values that the type of operand `F` encodes, one for each operand of a union. */
type EncodedByOperand<F> = F extends TypedScalarQuery
  ? EncodedByValueType<StateOf<F>["valueType"]>
  : F extends AnyExpression<unknown, infer I>
    ? (value: I) => void
    : never

/** Function of the values that the type `D` of the value of a query encodes, one for each type of a union, such as of `get` of a key chosen by a condition. */
type EncodedByValueType<D> = D extends QueryValueType ? (value: D["input"]) => void : never

/** Operators of the type of the first operand F. */
export type TypedOperandOperators<F> = F extends TypedScalarQuery
  ? StateOf<F>["valueType"]["operators"]
  : F extends TypedExpression
    ? ExpressionOperators<F>
    : never

/** Operand of `coalesce`, `greatest`, and `least` after the first operand `F`: a value that its type encodes, or an expression or a query of one value of its values. */
export type FollowingOperand<F> = Operand<OperandValue<F>, TypedOperandInput<F>, OperandMapping<F>>

// An array in place of a tuple may be empty, so its values tell nothing about the result.
// The operands are `const`, since TypeScript otherwise widens a literal of a union of literals, such as of an enum, which then fails the constraint, so that `R` is the constraint itself, an array that takes `null`.
/** `null` when every operand can be `NULL`: the first operand `F` and the following operands `R`. */
type NullOfEveryOperand<F, R extends readonly unknown[]> =
  null extends SqlOperandValue<F>
    ? number extends R["length"]
      ? null
      : {
            [K in keyof R]: null extends SqlOperandValue<R[K], OperandMapping<F>> ? never : true
          }[number] extends never
        ? null
        : never
    : never

type CoalescedMapping<F, R extends readonly unknown[]> = WithSqlNullability<
  OperandMapping<F>,
  {} | NullOfEveryOperand<F, R>
>

/** Result of a function of the first operand `F` and the following operands `R` that is `NULL` only when every operand is, whose operands all have the values of `F`. */
export type NullSkippingResult<F, R extends readonly unknown[]> = Expression<
  DecodedValue<OperandMapping<F>, OperandValue<F>, NullOfEveryOperand<F, R>>,
  TypedOperandOperators<F>,
  TypedOperandInput<F>,
  CoalescedMapping<F, R>
>

/**
 * Returns the first of its operands other than `NULL`, such as `coalesce(field.hint, "")`, as an expression usable wherever a column is.
 *
 * `first` is an expression with a type or a query of one value; its type decodes the result and gives it its operators, and encodes plain values among `rest`.
 * A query without its row is `NULL` here, unlike with the method `coalesce` of a query, which keeps a missing row missing.
 */
export function coalesce<F extends TypedOperand, const R extends readonly FollowingOperand<F>[]>(
  first: F,
  ...rest: R
): NullSkippingResult<F, R>
export function coalesce(first: unknown, ...rest: unknown[]): unknown {
  return callFunction("coalesce", first, rest)
}

/**
 * Returns the largest of its operands, skipping `NULL`, which is the result only when every operand is `NULL`.
 *
 * `first` is an expression with a type or a query of one value; its type decodes the result and gives it its operators, and encodes plain values among `rest`.
 */
export function greatest<F extends TypedOperand, const R extends readonly FollowingOperand<F>[]>(
  first: F,
  ...rest: R
): NullSkippingResult<F, R>
export function greatest(first: unknown, ...rest: unknown[]): unknown {
  return callFunction("greatest", first, rest)
}

/**
 * Returns the smallest of its operands, skipping `NULL`, which is the result only when every operand is `NULL`.
 *
 * `first` is an expression with a type or a query of one value; its type decodes the result and gives it its operators, and encodes plain values among `rest`.
 */
export function least<F extends TypedOperand, const R extends readonly FollowingOperand<F>[]>(
  first: F,
  ...rest: R
): NullSkippingResult<F, R>
export function least(first: unknown, ...rest: unknown[]): unknown {
  return callFunction("least", first, rest)
}

/** Argument `list` of `positionIn` for the first operand `F`: the values that its type encodes, or the reason why it takes none. */
export type PositionList<F> =
  HasEquality<TypedOperandOperators<F>> extends true ? readonly TypedOperandInput<F>[] : NoEquality

/** Type that the list of `positionIn` is checked against when the type of the first operand has no SQL `=`. */
export interface NoEquality {
  readonly "the type of the first operand must have SQL =": never
}

/**
 * Returns the one-based position of the first equal value in a list, or `NULL` for a value out of the list.
 *
 * To sort records in the order of a list, call it in `orderBy`, such as `orderBy(form => positionIn(form.id, ids))`.
 * `value` is an expression with a type or a query of one value; its type, which has SQL `=` and is not an array, encodes the values of `list`.
 * A value of `list` that the type passes as `NULL`, such as `null`, gives the position of `NULL`.
 */
export function positionIn<F extends TypedOperand>(
  value: F,
  list: PositionList<F>,
): Expression<number | null, ExactNumberTypeOperators>
export function positionIn(value: unknown, list: unknown): unknown {
  const { node, type } = resolveTypedOperand(value, "positionIn")
  // PostgreSQL has no arrays of arrays, only arrays of several dimensions, in which it finds no array.
  if (!hasEquality(type) || type.castType.endsWith("[]")) {
    throw new TypeError(
      `positionIn takes a value of a type with SQL = other than an array, not of ${type.sqlType}`,
    )
  }
  if (!Array.isArray(list)) {
    throw new TypeError("positionIn takes an array of values")
  }
  // A copy, so that a later change of the list does not change the query.
  const values: unknown[] = []
  for (const item of list) {
    if (item === undefined) {
      throw new TypeError("positionIn takes a list of values other than undefined")
    }
    values.push(item)
  }
  // One parameter of an array rather than one for each value, as in `IN`, since a statement takes a limited number of parameters.
  const listNode = toCastValueNode(values, getListType(type))
  return toExpression(createList("array_position(", [listNode, node], ")", true), getIntegerType())
}

/** Types of the lists of `positionIn` by the types of their values. */
const listTypes = new WeakMap<AnyType, AnyType>()

/** Returns the type of an array of values of `type` that is only encoded. */
function getListType(type: AnyType): AnyType {
  let listType = listTypes.get(type)
  if (!listType) {
    // `array` rejects a type with a read expression, which applies only to results.
    listType = array(type.read === undefined ? type : { ...type, read: undefined })
    listTypes.set(type, listType)
  }
  return listType
}

/** Expression `E` whose value is never `NULL`, with the operators of its type; a value of conversions of `transformWithNull` keeps what they decode other values to, also `null`. */
export type NonNullExpression<E extends TypedExpression> = Expression<
  DecodedValue<OperandMapping<E>, ExpressionValue<E>, never>,
  ExpressionOperators<E>,
  ExpressionInput<E>,
  WithSqlNullability<OperandMapping<E>, never>
>

/**
 * Returns the same expression with the caller's guarantee that its SQL value is never `NULL`, such as `assumeNotNull(field.hint)` in a query whose filter leaves out fields without a hint.
 *
 * It changes only the type of the value; the guarantee is not checked.
 * A `sql` fragment without a type has a method of the same name.
 */
export function assumeNotNull<E extends TypedExpression>(expression: E): NonNullExpression<E> {
  return expression as unknown as NonNullExpression<E>
}

// contributing/decisions/expressions/cast-function.md
/**
 * SQL value of a cast of the operand `F`, whose `null` tells that it can be `NULL`.
 *
 * An operand of an ordered type, such as of numbers, text, or dates, gives `NULL` only for `NULL`.
 * Any other operand may be JSON, whose `null` value PostgreSQL casts to `NULL`, and so may an operand of an ordered type that has the JSON operators or `jsonNull` among its values.
 */
type CastSqlValue<F> = [F] extends [TypedOperand]
  ? // One JSON operand of a union, such as of a choice by a condition, suffices.
    "isJsonNull" extends KeysOfEach<TypedOperandOperators<F>>
    ? unknown
    : JsonNull extends OperandValue<F>
      ? unknown
      : TypedOperandOperators<F> extends { readonly lt: unknown }
        ? SqlOperandValue<F>
        : unknown
  : unknown

/** Result of a cast of the operand `F` to a type of values `Output` that encodes values `Input`, with operators `O` and conversions `M`. */
export type CastResult<F, Output, Input, O extends OperatorDefinitions, M> = Expression<
  DecodedValue<M, Output, CastSqlValue<F>>,
  O,
  Input,
  WithSqlNullability<M, CastSqlValue<F>>
>

/**
 * Converts a value to another PostgreSQL type, as the SQL `value::type`, such as `cast(field.config.getText("limit"), t.integer)` to compare a number of a JSON property.
 *
 * `value` is an expression or a query of one value; `type` decodes the result and gives it its operators.
 * PostgreSQL rejects the statement when it cannot convert a value, such as the text `1.5` to `integer`.
 * The cast omits type parameters, such as the length of `varchar.with(255)`, so it does not shorten the value.
 * The result can be `NULL` when `value` can, and in types also for every `value` that is not a number, text, a date, or another ordered type, since PostgreSQL can cast a JSON `null` value to `NULL`; `assumeNotNull` leaves `null` out.
 */
export function cast<
  F extends ScalarOperand,
  Output,
  Input,
  O extends OperatorDefinitions,
  M = undefined,
>(
  value: F,
  // oxlint-disable-next-line typescript/no-explicit-any -- type parameters do not matter here
  type: Type<Output, Input, O, any, M>,
): CastResult<F, Output, Input, O, M>
export function cast(value: unknown, type: AnyType): unknown {
  checkType(type, "cast")
  let operand = toValueNode(value)
  // PostgreSQL would read a parameter of `param` with an expression as text of the new type, so it is cast to its own type first.
  if (operand.kind === "param" && operand.type !== undefined) {
    operand = createNode({ kind: "cast", operand, type: operand.type })
  }
  return toExpression(createNode({ kind: "cast", operand, type }), type)
}

/** Condition of a branch of `caseWhen`: a predicate, or a query of one Boolean value, such as of `exists`. */
export type CaseCondition = Predicate | PredicateQuery

/** Value of a branch of `caseWhen` of a type of values `T` that encodes values `I`: an operand of the type, or a plain `null`. */
export type CaseValue<T, I, M = undefined> =
  | Operand<T, I, M>
  | (M extends { storage: unknown } ? I & null : null)

/** Branch of `caseWhen`: a condition and the value of the result when it holds. */
export type CaseBranch<T, I, M = undefined> = readonly [
  condition: CaseCondition,
  value: CaseValue<T, I, M>,
]

/**
 * Returns the value of the first branch whose condition holds, as a SQL `CASE` expression, or `NULL` when none holds.
 *
 * `type` decodes the result and gives it its operators, and a plain value of a branch is cast to it, so that PostgreSQL does not take plain values for text.
 */
export function caseWhen<Output, Input, O extends OperatorDefinitions, M = undefined>(
  // oxlint-disable-next-line typescript/no-explicit-any -- type parameters do not matter here
  type: Type<Output, Input, O, any, M>,
  branches: NoInfer<readonly CaseBranch<Output, Input, M>[]>,
): Expression<DecodedValue<M, Output, null>, O, Input, WithSqlNullability<M, unknown>>
/**
 * Returns the value of the first branch whose condition holds, as a SQL `CASE` expression, or `otherwise` when none holds.
 *
 * `type` decodes the result and gives it its operators, and a plain value of a branch or of `otherwise` is cast to it, so that PostgreSQL does not take plain values for text.
 */
export function caseWhen<
  Output,
  Input,
  O extends OperatorDefinitions,
  const B extends readonly CaseBranch<Output, Input, M>[],
  const E extends CaseValue<Output, Input, M>,
  M = undefined,
>(
  // oxlint-disable-next-line typescript/no-explicit-any -- type parameters do not matter here
  type: Type<Output, Input, O, any, M>,
  branches: B,
  otherwise: E,
): Expression<
  DecodedValue<M, Output, SqlOperandValue<B[number][1] | E, M>>,
  O,
  Input,
  WithSqlNullability<M, SqlOperandValue<B[number][1] | E, M>>
>
export function caseWhen(
  type: AnyType,
  branches: readonly (readonly [unknown, unknown])[],
  otherwise?: unknown,
): unknown {
  checkType(type, "caseWhen")
  // PostgreSQL rejects `CASE` without a branch, while a list built in code may be empty, as those of `and` and `or` may.
  if (branches.length === 0) {
    const node =
      otherwise === undefined
        ? createNode({
            kind: "cast",
            operand: createNode({ kind: "param", value: null, type: undefined }),
            type,
          })
        : toCastValueNode(otherwise, type)
    return toExpression(node, type)
  }
  const fragments: string[] = []
  const values: ExpressionNode[] = []
  for (const branch of branches) {
    fragments.push(values.length === 0 ? "CASE WHEN " : " WHEN ", " THEN ")
    values.push(toCaseConditionNode(branch[0]), toCastValueNode(branch[1], type))
  }
  if (otherwise !== undefined) {
    fragments.push(" ELSE ")
    values.push(toCastValueNode(otherwise, type))
  }
  fragments.push(" END")
  return toExpression(createNode({ kind: "raw", fragments, values, scalar: true }), type)
}

/** Converts a condition of `caseWhen` into a node, rejecting a value other than an expression or a query, such as an object of column values, which has no table here. */
function toCaseConditionNode(condition: unknown): ExpressionNode {
  if (!isOperandSource(condition)) {
    throw new TypeError("A condition of caseWhen must be an expression or a query of one value")
  }
  return condition[operandNode]()
}

// A plain value takes no cast: PostgreSQL types its parameter by the other operands, and the first operand is never a parameter without a type.
/** Creates the expression of the call of the SQL function `name`, of the type of its first operand. */
function callFunction(name: string, first: unknown, rest: readonly unknown[]): AnyExpression {
  const { node, type } = resolveTypedOperand(first, name)
  const operands: ExpressionNode[] = [node]
  for (const value of rest) {
    operands.push(toFunctionOperandNode(value, type, name))
  }
  return toExpression(createList(`${name}(`, operands, ")", true), type)
}

/** Returns the node and the type of the first operand of the function `name`, a `TypedOperand` checked at runtime. */
function resolveTypedOperand(
  value: unknown,
  name: string,
): { node: ExpressionNode; type: AnyType } {
  const expression = getScalarExpression(value)
  const type = expression && getType(expression)
  if (!expression || !type) {
    throw new TypeError(
      `The first operand of ${name} must be a query of one value of a table or an expression with a type; build a sql fragment with a type, such as sql(t.integer)`,
    )
  }
  return { node: toNode(expression), type }
}
