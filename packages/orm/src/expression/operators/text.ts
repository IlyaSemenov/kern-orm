import type { ComparisonNode, ExpressionNode } from "../../ast/nodes"
import { createList } from "../../ast/nodes"
import type { ExactNumberTypeOperators } from "../../type/number"
import { getIntegerType } from "../../type/number"
import { getTextType } from "../../type/text"
import type { AnyType } from "../../type/type"
import type { AnyExpression, Expression } from "../expression"
import { toBooleanExpression, toExpression, toNode, toValueNode } from "../expression"

import type { BooleanResult, Operand, SqlOperandValue } from "./comparison"
import { compareNodes } from "./comparison"
import type { MergeOperators, NoOperators } from "./definitions"
import type { GenericOperator, OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"
import type { orderingOperators } from "./ordering"

/** Signature of pattern matching: patterns stay strings even when the text values are transformed. */
export interface PatternSignature extends OperatorSignature {
  readonly method: <V extends Operand<string>>(
    pattern: V,
  ) => Expression<BooleanResult<this["sqlValue"] | SqlOperandValue<V>>>
}

/** Signature of `lower`, `upper`, and `trim`: a value of `text`, whatever the representation of the text values, and `NULL` when the text can be. */
export interface TextConversionSignature extends OperatorSignature {
  readonly method: () => Expression<
    string | (null extends this["sqlValue"] ? null : never),
    TextTypeOperators
  >
}

/** Signature of `left` and `right`: a value of `text`, whatever the representation of the text values, and `NULL` when the text or the count can be. */
export interface TextEndSignature extends OperatorSignature {
  readonly method: <N extends Operand<number>>(
    count: N,
  ) => Expression<
    string | (null extends this["sqlValue"] | SqlOperandValue<N> ? null : never),
    TextTypeOperators
  >
}

/** Signature of `substr`: a value of `text`, whatever the representation of the text values, and `NULL` when the text, the start, or the count can be. */
export interface SubstrSignature extends OperatorSignature {
  readonly method: <S extends Operand<number>, N extends Operand<number> | undefined = never>(
    start: S,
    count?: N,
  ) => Expression<
    | string
    | (null extends this["sqlValue"] | SqlOperandValue<S> | SqlOperandValue<N> ? null : never),
    TextTypeOperators
  >
}

/** Signature of `length`: the number of characters of the text, and `NULL` when the text can be. */
export interface TextLengthSignature extends OperatorSignature {
  readonly method: () => Expression<
    number | (null extends this["sqlValue"] ? null : never),
    ExactNumberTypeOperators
  >
}

/** Operators of `textOperators`. */
export type TextOperators = {
  like: GenericOperator<PatternSignature, AnyExpression<string | null>>
  ilike: GenericOperator<PatternSignature, AnyExpression<string | null>>
  lower: GenericOperator<TextConversionSignature, AnyExpression<string | null>>
  upper: GenericOperator<TextConversionSignature, AnyExpression<string | null>>
  trim: GenericOperator<TextConversionSignature, AnyExpression<string | null>>
  left: GenericOperator<TextEndSignature, AnyExpression<string | null>>
  right: GenericOperator<TextEndSignature, AnyExpression<string | null>>
  substr: GenericOperator<SubstrSignature, AnyExpression<string | null>>
  length: GenericOperator<TextLengthSignature, AnyExpression<string | null>>
}

/** Operators of the built-in text types: those of `orderingOperators` and `textOperators`. */
export type TextTypeOperators = MergeOperators<
  MergeOperators<NoOperators, typeof orderingOperators>,
  TextOperators
>

/**
 * Operators of text types: pattern matching with `LIKE` and `ILIKE`, `lower` and `upper`, which convert the case of the text, `trim`, which removes spaces from both of its ends, `left`, `right`, and `substr`, which extract parts of the text, and `length`, which counts its characters.
 *
 * A string pattern is sent as it is; `param(type, pattern)` encodes it with a type.
 * `left(n)` and `right(n)` take up to `n` characters from the beginning and the end of the text.
 * For a negative `n`, `left(n)` drops the last `-n` characters and `right(n)` the first `-n`.
 * `substr(start, count)` takes up to `count` characters starting at the position `start`, counted from 1; without `count`, it takes the rest of the text.
 */
export const textOperators: TextOperators = {
  like: /* @__PURE__ */ createPatternComparison("LIKE"),
  ilike: /* @__PURE__ */ createPatternComparison("ILIKE"),
  lower: /* @__PURE__ */ createTextConversion("lower"),
  upper: /* @__PURE__ */ createTextConversion("upper"),
  trim: /* @__PURE__ */ createTextConversion("btrim"),
  left: /* @__PURE__ */ createTextEnd("left"),
  right: /* @__PURE__ */ createTextEnd("right"),
  substr: /* @__PURE__ */ defineGenericOperator<SubstrSignature, AnyExpression<string | null>>(
    (self, start, count) =>
      callTextFunction(
        "substr",
        count === undefined
          ? [toNode(self), toIntegerNode(start)]
          : [toNode(self), toIntegerNode(start), toIntegerNode(count)],
        getTextType(),
      ) as never,
  ),
  length: /* @__PURE__ */ defineGenericOperator<TextLengthSignature, AnyExpression<string | null>>(
    self => callTextFunction("length", [toNode(self)], getIntegerType()) as never,
  ),
}

function createPatternComparison(operator: ComparisonNode["operator"]) {
  return defineGenericOperator<PatternSignature, AnyExpression<string | null>>((self, pattern) =>
    toBooleanExpression(
      // Patterns are PostgreSQL text, independent of the representation of the expression values.
      compareNodes(operator, toNode(self), pattern, undefined),
    ),
  )
}

function createTextConversion(name: string) {
  return defineGenericOperator<TextConversionSignature, AnyExpression<string | null>>(
    self => callTextFunction(name, [toNode(self)], getTextType()) as never,
  )
}

function createTextEnd(name: string) {
  return defineGenericOperator<TextEndSignature, AnyExpression<string | null>>(
    (self, count) =>
      callTextFunction(name, [toNode(self), toIntegerNode(count)], getTextType()) as never,
  )
}

// PostgreSQL resolves a parameter of a position or a count from the signature of the function, so it takes no cast.
/** Converts a position or a count of characters into a node, encoding a plain number as `integer`. */
function toIntegerNode(value: unknown): ExpressionNode {
  return toValueNode(value, getIntegerType())
}

/**
 * Calls a SQL function of text with the nodes of its arguments, the text first, and gives its result `type`.
 *
 * The result does not take the type of the text, since a decoder of a transformed type expects values that it encoded rather than results of the function.
 */
function callTextFunction(name: string, args: ExpressionNode[], type: AnyType) {
  return toExpression(createList(`${name}(`, args, ")", true), type)
}
