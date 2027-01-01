import type { JsonNull } from "kern-db"
import { literal, sqlText } from "kern-db"

import type { ExpressionNode, LiteralNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import { getJsonbType, getJsonType } from "../../type/json"
import type { JsonbTypeOperators, JsonTypeOperators, TextTypeOperators } from "../../type/operators"
import { getTextType } from "../../type/text"
import type { AnyType } from "../../type/type"
import type { AnyExpression, Expression } from "../expression"
import {
  isFieldExpression,
  isOperandSource,
  toBooleanExpression,
  toExpression,
  toNode,
  toValueNode,
} from "../expression"

import type { BooleanResult, SqlOperand, SqlOperandValue } from "./comparison"
import type { GenericOperator, GenericOperatorSignature, OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"
import type { JsonbRemoveSignature, JsonbSetSignature } from "./json-change"
import { removeAtPath, setAtPath } from "./json-change"
import type { JsonbHasKeySignature, JsonbHasKeysSignature } from "./json-keys"
import { testKey, testKeys } from "./json-keys"
import { createLostValueCheck } from "./json-text"

/** Signature of an operator that reads the stored JSON of the expression it is called on. */
export interface JsonSignature extends OperatorSignature {
  /** Holds as `value` the JSON values that a type of `transform` stores, which its own values do not tell; `unknown` for another type. */
  readonly storedJson: unknown
}

/** Shape of the JSON that an operator of signature `S` reads. */
export type JsonShapeOf<S extends JsonSignature> = S["storedJson"] extends { value: infer V }
  ? V
  : Exclude<S["sqlValue"], null>

// `symbol` is not a JSON value, so only `unknown`, `any`, and `{}` include it: the values of a type without `of`.
/** Keys that `get` and `getText` take for JSON of shape `T`: the keys of its objects, the indexes of its arrays, and any of them for a shape that is not declared; `NoJsonKeys` when no value of the shape has keys. */
export type JsonKey<T> = [DeclaredJsonKey<T>] extends [never]
  ? // Not `never`, to which `any` is not assignable: the operators of a type of `transform` would not match `OperatorDefinitions`.
    NoJsonKeys
  : DeclaredJsonKey<T>

/** Type that a key of `get` and `getText` is checked against when no value of the shape has keys, naming the reason. */
export interface NoJsonKeys {
  readonly "the JSON has no keys, such as a number": never
}

/** Keys of `JsonKey`, or `never` when no value of shape `T` has them. */
type DeclaredJsonKey<T> = symbol extends T
  ? string | number
  : T extends readonly unknown[]
    ? number
    : T extends object
      ? ObjectKey<keyof T>
      : never

/** Key of an object as JSON writes it. */
export type ObjectKey<K> = K extends string ? K : K extends number ? `${K}` : never

/** Value of the key `K` in JSON of shape `T`, without `null`, which `get` adds for every key. */
export type JsonProperty<T, K> = symbol extends T
  ? unknown
  : StoredValue<K extends number ? ElementOf<T, K> : PropertyOf<T, K>>

/** Values `V` of a property without `undefined`, `null`, and `jsonNull`; `any` becomes `unknown`, so that `null` stays apart from it. */
type StoredValue<V> = symbol extends V ? unknown : Exclude<V, undefined | null | JsonNull>

/** Element `K` of arrays among `T`, or of any index when the array does not tell it, such as a negative one. */
type ElementOf<T, K extends number> = T extends readonly unknown[]
  ? `${K}` extends keyof T
    ? T[`${K}`]
    : T[number]
  : T extends object
    ? never
    : // PostgreSQL stores a `jsonb` scalar as an array of one element, so its first and last elements are the scalar itself.
      T

/** Property `K` of objects among `T`. */
type PropertyOf<T, K> = T extends readonly unknown[]
  ? never
  : T extends object
    ? K extends keyof T
      ? T[K]
      : K extends `${infer N extends number}`
        ? N extends keyof T
          ? T[N]
          : never
        : never
    : never

/** Text of a JSON value `V`: a string as it is, and text for any other value. */
export type JsonText<V> = V extends string ? V : string

/** JSON that `contains` takes for a value of shape `T`: any part of its objects and of the elements of its arrays, at any depth. */
export type JsonPart<T> = symbol extends T
  ? unknown
  : T extends readonly (infer E)[]
    ? readonly JsonPart<E>[]
    : T extends object
      ? { readonly [K in keyof T]?: JsonPart<T[K]> }
      : T

/** Plain operand of `contains` for a shape `T`. */
export type ContainedJson<T> = symbol extends T ? {} : JsonPart<Exclude<T, null | JsonNull>>

/** Values that comparisons of a JSON value of shape `T` take. */
export type JsonInput<T> = symbol extends T ? {} : T

/** Signature of `get` of `json`: the value of a key as `json`. */
export interface JsonGetSignature extends JsonSignature {
  readonly method: <const K extends JsonKey<JsonShapeOf<this>>>(
    key: K,
  ) => Expression<
    JsonProperty<JsonShapeOf<this>, K> | null,
    JsonTypeOperators,
    JsonInput<JsonProperty<JsonShapeOf<this>, K>>
  >
}

/** Signature of `get` of `jsonb`: the value of a key as `jsonb`. */
export interface JsonbGetSignature extends JsonSignature {
  readonly method: <const K extends JsonKey<JsonShapeOf<this>>>(
    key: K,
  ) => Expression<
    JsonProperty<JsonShapeOf<this>, K> | null,
    JsonbTypeOperators,
    JsonInput<JsonProperty<JsonShapeOf<this>, K>>
  >
}

/** Signature of `getText`: the value of a key as `text`. */
export interface JsonGetTextSignature extends JsonSignature {
  readonly method: <const K extends JsonKey<JsonShapeOf<this>>>(
    key: K,
  ) => Expression<JsonText<JsonProperty<JsonShapeOf<this>, K>> | null, TextTypeOperators>
}

/** Signature of `isJsonNull`. */
export interface JsonNullTestSignature extends OperatorSignature {
  readonly method: () => Expression<boolean>
}

/** Plain operand of `containedIn` for a shape `T`: a whole value, whose array may be read-only. */
export type ContainingJson<T> = symbol extends T ? {} : Readonly<Exclude<T, null | JsonNull>>

/** Method `contains` or `containedIn` of a value whose values `S` tell whether it can be `NULL`, with a plain operand `P`. */
export interface JsonContainmentMethod<P, S> {
  // A plain value has an overload of its own, whose parameter is not a type parameter, so that TypeScript rejects the keys that the shape lacks.
  <V extends SqlOperand<P>>(value: V): Expression<BooleanResult<S | SqlOperandValue<V>>>
  (value: P): Expression<BooleanResult<S>>
}

/** Method `contains` of a value of shape `T`, whose values `S` tell whether it can be `NULL`. */
export type JsonContainsMethod<T, S> = JsonContainmentMethod<ContainedJson<T>, S>

// Any value fits a shape that is not declared, also an expression, so one signature reads the nullability of whatever it takes.
/** Method `contains` or `containedIn` of a value without a declared shape, whose values `S` tell whether it can be `NULL`. */
export type AnyJsonContainmentMethod<S> = <V extends {}>(
  value: V,
) => Expression<BooleanResult<S | SqlOperandValue<V>>>

/** Signature of `contains` of `jsonb`: whether the value contains a part of its shape. */
export interface JsonContainsSignature extends JsonSignature {
  readonly method: symbol extends JsonShapeOf<this>
    ? AnyJsonContainmentMethod<this["sqlValue"]>
    : JsonContainsMethod<JsonShapeOf<this>, this["sqlValue"]>
}

/** Signature of `containedIn` of `jsonb`: whether a value of its shape contains the value. */
export interface JsonContainedInSignature extends JsonSignature {
  readonly method: symbol extends JsonShapeOf<this>
    ? AnyJsonContainmentMethod<this["sqlValue"]>
    : JsonContainmentMethod<ContainingJson<JsonShapeOf<this>>, this["sqlValue"]>
}

/** Operators of `jsonOperators`. */
export type JsonOperators = {
  get: GenericOperator<JsonGetSignature>
  getText: GenericOperator<JsonGetTextSignature>
  isJsonNull: GenericOperator<JsonNullTestSignature>
}

/** Operators of `jsonbOperators`. */
export type JsonbOperators = {
  get: GenericOperator<JsonbGetSignature>
  getText: GenericOperator<JsonGetTextSignature>
  isJsonNull: GenericOperator<JsonNullTestSignature>
  contains: GenericOperator<JsonContainsSignature>
  containedIn: GenericOperator<JsonContainedInSignature>
  hasKey: GenericOperator<JsonbHasKeySignature>
  hasAnyKey: GenericOperator<JsonbHasKeysSignature>
  hasAllKeys: GenericOperator<JsonbHasKeysSignature>
  set: GenericOperator<JsonbSetSignature>
  remove: GenericOperator<JsonbRemoveSignature>
}

/** Operators `O` of a type of `transform` whose base type decodes values `Stored`: its JSON operators keep reading the stored JSON, whose shape the values of the new type do not tell. */
export type TransformedOperators<O, Stored> = O extends
  | { get: GenericOperatorSignature<JsonSignature> }
  | { getText: GenericOperatorSignature<JsonSignature> }
  | { contains: GenericOperatorSignature<JsonSignature> }
  | { containedIn: GenericOperatorSignature<JsonSignature> }
  | { hasKey: GenericOperatorSignature<JsonSignature> }
  | { hasAnyKey: GenericOperatorSignature<JsonSignature> }
  | { hasAllKeys: GenericOperatorSignature<JsonSignature> }
  | { set: GenericOperatorSignature<JsonSignature> }
  | { remove: GenericOperatorSignature<JsonSignature> }
  ? StoredJsonOperators<O, Stored>
  : O

// A type of its own, so that the declarations of consumers name `O`, such as `JsonbTypeOperators`, rather than list its operators, and take one that a later version adds.
/** Operators `O` whose JSON operators read JSON of shape `Stored`. */
export type StoredJsonOperators<O, Stored> = {
  [K in keyof O]: StoredJsonOperator<O[K], Stored>
}

/** Operator `D` that reads JSON of shape `Stored`, unless an earlier `transform` told the shape or it reads no JSON. */
type StoredJsonOperator<D, Stored> =
  D extends GenericOperatorSignature<infer S>
    ? S extends JsonSignature
      ? S["storedJson"] extends { value: unknown }
        ? D
        : GenericOperator<S & { readonly storedJson: { value: Stored } }>
      : D
    : D

/** SQL text around a value of `json` that gives `NULL` for a JSON `null` value; PostgreSQL has no `=` for `json`, and its text of `null` has no spaces around it. */
const jsonValueFragments: readonly string[] = ["nullif(", "::text, 'null')::json"]

/** SQL text around a value of `jsonb` that gives `NULL` for a JSON `null` value. */
const jsonbValueFragments: readonly string[] = ["nullif(", ", 'null')"]

/**
 * Operators of `json`, which read the stored JSON.
 *
 * `get(key)` gives the value of a key of an object, or of an element of an array by its index, as `json`, and `getText(key)` as `text`.
 * Both give `NULL` without the key and for a JSON `null` value.
 * An index counts from 0, and a negative one from the end of the array.
 * `isJsonNull()` tells whether the value is a JSON `null` value, also of the key that `get` reads, and is never `NULL`.
 */
export const jsonOperators: JsonOperators = {
  get: /* @__PURE__ */ defineGenericOperator<JsonGetSignature>(
    (self, key) => getProperty(self, key, jsonValueFragments, getJsonType()) as never,
  ),
  getText: /* @__PURE__ */ defineGenericOperator<JsonGetTextSignature>(
    (self, key) => toExpression(createProperty(self, "->>", key), getTextType()) as never,
  ),
  isJsonNull: /* @__PURE__ */ createJsonNullTest("json_typeof("),
}

/**
 * Operators of `jsonb`, which read and change the stored JSON: those of `jsonOperators`, whose `get` gives `jsonb`, `contains` and `containedIn`, the SQL `@>` and `<@`, `hasKey`, `hasAnyKey`, and `hasAllKeys`, the SQL `?`, `?|`, and `?&`, `set`, the SQL `jsonb_set`, and `remove`, the SQL `#-`.
 *
 * `contains(value)` tells whether the value has every key and every element of `value`, at any depth, whatever the order of the elements, and `containedIn(value)` whether `value` has those of the expression.
 * `hasKey(key)`, `hasAnyKey(keys)`, and `hasAllKeys(keys)` tell whether an object has a key, any of the keys, or all of them, also a key of a JSON `null` value.
 * `set(path, value)` replaces or adds the value at a key, or at an array of keys from the outside in, and `remove(path)` deletes it.
 * Both keep the type of the expression, and change nothing when a value inside it on the way to the last key is missing or a scalar, such as a number or a JSON `null` value, while PostgreSQL rejects an expression whose whole value is a scalar.
 */
export const jsonbOperators: JsonbOperators = {
  get: /* @__PURE__ */ defineGenericOperator<JsonbGetSignature>(
    (self, key) => getProperty(self, key, jsonbValueFragments, getJsonbType()) as never,
  ),
  getText: jsonOperators.getText,
  isJsonNull: /* @__PURE__ */ createJsonNullTest("jsonb_typeof("),
  contains: /* @__PURE__ */ defineGenericOperator<JsonContainsSignature>((self, value) =>
    testContainment(self, "@>", toContainmentOperand("contains", value)),
  ),
  containedIn: /* @__PURE__ */ defineGenericOperator<JsonContainedInSignature>((self, value) =>
    testContainment(self, "<@", toContainmentOperand("containedIn", value)),
  ),
  hasKey: /* @__PURE__ */ defineGenericOperator<JsonbHasKeySignature>((self, key) =>
    testKey(toJsonNode(self), key),
  ),
  hasAnyKey: /* @__PURE__ */ defineGenericOperator<JsonbHasKeysSignature>((self, keys) =>
    testKeys(toJsonNode(self), "?|", keys),
  ),
  hasAllKeys: /* @__PURE__ */ defineGenericOperator<JsonbHasKeysSignature>((self, keys) =>
    testKeys(toJsonNode(self), "?&", keys),
  ),
  set: /* @__PURE__ */ defineGenericOperator<JsonbSetSignature>(
    (self, path, value) => setAtPath(self, path, value) as never,
  ),
  remove: /* @__PURE__ */ defineGenericOperator<JsonbRemoveSignature>(
    (self, path) => removeAtPath(self, path) as never,
  ),
}

/** Returns the value of `key` as an expression of `type`, with the text `fragments` around it. */
function getProperty(
  self: AnyExpression,
  key: unknown,
  fragments: readonly string[],
  type: AnyType,
): AnyExpression {
  const property = createProperty(self, "->", key)
  return toExpression(
    createNode({ kind: "raw", fragments, values: [property], scalar: true }),
    type,
  )
}

function createProperty(self: AnyExpression, operator: "->" | "->>", key: unknown): ExpressionNode {
  return createNode({
    kind: "binary",
    operator,
    // The `nullif` of the parent would not change the result, since a JSON `null` value has no properties.
    // PostgreSQL gives a `jsonb` parent that is a JSON `null` value itself as its first and last element, which only the operators that read the element without its `nullif`, such as `isJsonNull` and `contains`, tell from `NULL`.
    left: toJsonNode(self),
    right: toKeyLiteral(key),
  })
}

/**
 * Returns the node of `self` for an operator that reads the JSON: without the `nullif` of `get`, so that PostgreSQL uses an index of the property.
 *
 * A selected field keeps it: the field may be a key of a group, whose expression PostgreSQL finds only as it is written there.
 */
function toJsonNode(self: AnyExpression): ExpressionNode {
  const node = toNode(self)
  return isFieldExpression(self) ? node : toStoredNode(node)
}

/** Returns the node of the property that `get` reads, without the text that turns a JSON `null` value into `NULL`, also in a computed column, or any other node as it is. */
function toStoredNode(node: ExpressionNode): ExpressionNode {
  const read = node.kind === "computed" ? node.expression : node
  return read.kind === "raw" &&
    (read.fragments === jsonbValueFragments || read.fragments === jsonValueFragments)
    ? read.values[0]!
    : node
}

/** Converts a key of `get` or `getText` into a literal: PostgreSQL uses an index of a property, and finds it among the keys of a group, only when the statement names the key. */
function toKeyLiteral(key: unknown): LiteralNode {
  if (typeof key === "string") {
    return createNode({ kind: "literal", text: sqlText(literal(key)) })
  }
  // The right operand of `->` for an array is `integer`.
  if (typeof key === "number" && (key | 0) === key) {
    return createNode({ kind: "literal", text: String(key) })
  }
  throw new TypeError("A key of JSON must be a string, or an integer as an index of an array")
}

function createJsonNullTest(call: string) {
  const fragments = [call, ")"]
  const jsonNullLiteral: LiteralNode = { kind: "literal", text: "'null'" }
  return defineGenericOperator<JsonNullTestSignature>(
    self =>
      toBooleanExpression(
        createNode({
          kind: "comparison",
          // Unlike `=`, it is `FALSE` rather than `NULL` for `NULL`.
          operator: "IS NOT DISTINCT FROM",
          left: createNode({
            kind: "raw",
            fragments,
            values: [toStoredNode(toNode(self))],
            scalar: true,
          }),
          right: jsonNullLiteral,
        }),
      ) as Expression<boolean>,
  )
}

function testContainment(self: AnyExpression, operator: "@>" | "<@", right: ExpressionNode) {
  return toBooleanExpression(
    createNode({ kind: "binary", operator, left: toJsonNode(self), right }),
  )
}

/** Converts the operand of `contains` or `containedIn`, whose name the errors tell: a plain value into a parameter of its JSON text. */
function toContainmentOperand(name: keyof typeof lostValueChecks, value: unknown): ExpressionNode {
  if (isOperandSource(value)) {
    return toValueNode(value)
  }
  if (value === null || value === undefined) {
    throw new TypeError(`${name} of JSON takes a value other than ${String(value)}`)
  }
  const text = JSON.stringify(value, lostValueChecks[name])
  if (text === "null") {
    throw new TypeError(`${name} of JSON takes a value other than one that JSON writes as null`)
  }
  // The operator types the parameter as `jsonb`.
  return toValueNode(text)
}

const wholeOperandAdvice = "pass a SQL expression as the whole value"

// The condition would lose the value without an error and match other records.
const lostValueChecks = {
  contains: /* @__PURE__ */ createLostValueCheck("contains", wholeOperandAdvice),
  containedIn: /* @__PURE__ */ createLostValueCheck("containedIn", wholeOperandAdvice),
}
