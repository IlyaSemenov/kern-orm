import type { ExpressionNode } from "../../ast/nodes"
import { createNode } from "../../ast/nodes"
import { getTextArrayType } from "../../type/text"
import type { Expression } from "../expression"
import { toBooleanExpression, toValueNode } from "../expression"

import type { BooleanResult } from "./comparison"
import type { JsonShapeOf, JsonSignature, ObjectKey } from "./json"

/** Keys that `hasKey`, `hasAnyKey`, and `hasAllKeys` take for JSON of shape `T`: those of its objects, and any string for a shape that is not declared; `NoObjectKeys` when no value of the shape is an object. */
export type JsonObjectKey<T> = [DeclaredObjectKey<T>] extends [never]
  ? // Not `never`, as for `JsonKey`.
    NoObjectKeys
  : DeclaredObjectKey<T>

/** Type that a key of `hasKey`, `hasAnyKey`, and `hasAllKeys` is checked against when no value of the shape is an object, naming the reason. */
export interface NoObjectKeys {
  readonly "the JSON is not an object; test the elements of an array with contains": never
}

/** Keys of `JsonObjectKey`, or `never` when no value of shape `T` has them. */
type DeclaredObjectKey<T> = symbol extends T
  ? string
  : T extends readonly unknown[]
    ? never
    : T extends object
      ? ObjectKey<keyof T>
      : never

/** Signature of `hasKey` of `jsonb`: whether the value has a key. */
export interface JsonbHasKeySignature extends JsonSignature {
  readonly method: (
    key: JsonObjectKey<JsonShapeOf<this>>,
  ) => Expression<BooleanResult<this["sqlValue"]>>
}

/** Signature of `hasAnyKey` and `hasAllKeys` of `jsonb`: whether the value has some or all of the keys. */
export interface JsonbHasKeysSignature extends JsonSignature {
  readonly method: (
    keys: readonly JsonObjectKey<JsonShapeOf<this>>[],
  ) => Expression<BooleanResult<this["sqlValue"]>>
}

/** Tests whether the `jsonb` value of node `json` has `key`. */
export function testKey(json: ExpressionNode, key: unknown): Expression<boolean | null> {
  assertKey(key)
  // The operator types the parameter as `text`.
  return createKeyTest(json, "?", toValueNode(key))
}

/** Tests whether the `jsonb` value of node `json` has any of `keys`, by `?|`, or all of them, by `?&`. */
export function testKeys(
  json: ExpressionNode,
  operator: "?|" | "?&",
  keys: unknown,
): Expression<boolean | null> {
  if (!Array.isArray(keys)) {
    throw new TypeError("Keys of JSON to test must be an array of strings")
  }
  // `for...of` visits the holes of an array too, unlike `forEach`.
  for (const key of keys) assertKey(key)
  // Copied, so that a later change of the array does not change the query.
  return createKeyTest(json, operator, toValueNode([...keys], getTextArrayType()))
}

function createKeyTest(left: ExpressionNode, operator: string, right: ExpressionNode) {
  return toBooleanExpression(createNode({ kind: "binary", operator, left, right }))
}

function assertKey(key: unknown): void {
  if (typeof key !== "string") throw new TypeError("A key of JSON to test must be a string")
}
