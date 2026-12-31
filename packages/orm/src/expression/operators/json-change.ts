import type { JsonNull } from "kern-db"

import { createNode } from "../../ast/nodes"
import { getTextArrayType } from "../../type/text"
import type { ArgumentOfEach } from "../../utils/type-helpers"
import type { AnyExpression, Expression } from "../expression"
import { getType, toExpression, toNode, toValueNode } from "../expression"

import type { OwnOperatorsOf } from "./generic"
import type { JsonKey, JsonShapeOf, JsonSignature } from "./json"
import { createLostValueCheck } from "./json-text"

/** Path that `set` and `remove` take for JSON of shape `T`: a key, or the keys from the outside in, of which the types check the first here and the others by `JsonSetPathCheck` and `JsonRemovePathCheck`. */
export type JsonPath<T> = symbol extends T
  ? string | number | readonly (string | number)[]
  : JsonKey<T> | readonly [JsonKey<T>, ...(string | number)[]]

/** Key that a member of a shape has, with the values `V`, and whether `set` and `remove` keep the shape there. */
interface JsonTarget<V, Settable extends boolean, Removable extends boolean> {
  readonly value: V
  readonly settable: Settable
  readonly removable: Removable
}

/** Key that a member of a shape certainly lacks, so that PostgreSQL changes nothing there, unless `set` adds it as the last key. */
interface JsonMissingTarget {
  readonly missing: true
}

/** Key that a member of a shape rejects, such as a name for an array, or one that may be any of several properties at runtime. */
interface JsonInvalidTarget {
  readonly invalid: true
}

/** Targets of the key `K` in the members of shape `T`, without those that are scalars, which PostgreSQL leaves unchanged inside a value. */
type JsonTargetsOf<T, K> = symbol extends T
  ? JsonTarget<{} | null, true, true>
  : [JsonContainerOf<T>] extends ["array"] | ["object"]
    ? JsonMemberTarget<T, K>
    : // The same key means an index in one member and a name in another, and PostgreSQL rejects a name for an array.
      JsonInvalidTarget

/** Kinds of the members of shape `T` that have keys. */
type JsonContainerOf<T> = T extends readonly unknown[]
  ? "array"
  : T extends object
    ? "object"
    : never

type JsonMemberTarget<T, K> = T extends readonly unknown[]
  ? JsonElementTarget<T, K>
  : T extends object
    ? JsonPropertyTarget<JsonObject<T>, LiteralKey<K>>
    : never

// PostgreSQL reads a path as text, so the string "0" would be an index too, which types would miss.
type JsonElementTarget<T extends readonly unknown[], K> = K extends number
  ? readonly T[number][] extends Readonly<T>
    ? JsonTarget<T[number], true, true>
    : // A change of a tuple keeps its length: an index from the end or out of its range may add an element.
      `${K}` extends keyof T
      ? JsonTarget<T[`${K}`], {} extends Pick<T, `${K}`> ? false : true, false>
      : JsonTarget<T[number], false, false>
  : JsonInvalidTarget

/** Object `T` with its keys as JSON writes them. */
type JsonObject<T> = {
  [K in keyof T as K extends string | number ? `${K}` : never]: T[K]
}

/** Properties of `T` without its index signatures. */
type DeclaredProperties<T> = {
  [K in keyof T as {} extends Record<K, 1> ? never : K]: T[K]
}

/** Key `K` with a member of a string enum as its value, which TypeScript does not take for the same key; a key of many values stays as it is. */
type LiteralKey<K> = K extends string ? ({} extends Record<K, 1> ? K : `${K}`) : K

type JsonPropertyTarget<T, K, Declared = DeclaredProperties<T>> = K extends string
  ? K extends keyof Declared
    ? JsonDeclaredTarget<Declared, DeclaredKeyOf<keyof Declared, K>>
    : [KeyConflict<T, K, keyof Declared>] extends [never]
      ? K extends keyof T
        ? JsonTarget<T[K], true, true>
        : JsonMissingTarget
      : JsonInvalidTarget
  : JsonInvalidTarget

type JsonDeclaredTarget<Declared, K extends keyof Declared> = JsonTarget<
  Declared[K],
  true,
  {} extends Pick<Declared, K> ? true : false
>

/** Key among `Keys` that `K` is a type of, without the brand of `K`, by which TypeScript would find another property. */
type DeclaredKeyOf<Keys, K> = Keys extends unknown ? (K extends Keys ? Keys : never) : never

// Types do not tell which keys it cannot be: TypeScript takes `field_${key}` of a branded string `key` for a key other than "field_id".
// The mapped type visits each index signature, while `keyof T` of two overlapping ones gives only the wider one.
/** Keys of `T` that `K` may be at runtime when it stands for many keys, such as `string`: those of `Declared`, and `"other"` for a narrower index signature; `never` for a literal key. */
type KeyConflict<T, K extends string, Declared> =
  {} extends Record<K, 1>
    ? | Declared
      | keyof {
          [P in keyof T as {} extends Record<P, 1> ? (K extends P ? never : "other") : never]: 1
        }
    : never

/** Values `V` of a property without `undefined` and `jsonNull`, which JSON does not store there; `null` stays. */
type JsonStoredValue<V> = symbol extends V ? {} | null : Exclude<V, undefined | JsonNull>

/** Object or array of shape `Parent` at the end of a path, before its last key `Key`. */
interface JsonPlace<Parent, Key> {
  readonly parent: Parent
  readonly key: Key
}

/** Places of the last key of the path `P` in JSON of shape `T`: one for each way through the members of the shape, so that a member without a declared shape does not hide the others. */
type JsonPlacesOf<T, P> = symbol extends T
  ? JsonPlace<T, unknown>
  : P extends readonly unknown[]
    ? P extends readonly [infer K]
      ? JsonPlace<T, K>
      : P extends readonly [infer K, ...infer Rest]
        ? JsonNextPlaces<JsonTargetsOf<T, K>, Rest>
        : JsonInvalidTarget
    : JsonPlace<T, P>

type JsonNextPlaces<Target, Rest> = Target extends { value: infer V }
  ? [Exclude<JsonStoredValue<V>, null>] extends [never]
    ? never
    : JsonPlacesOf<Exclude<JsonStoredValue<V>, null>, Rest>
  : Exclude<Target, JsonMissingTarget>

/** Expands a path `P` whose steps are unions of keys into a union of paths with one key at each step. */
type SinglePaths<P> = P extends readonly [infer K, ...infer Rest]
  ? K extends unknown
    ? readonly [K, ...SinglePaths<Rest>]
    : never
  : P extends readonly unknown[]
    ? P
    : never

/** Targets at the end of the path `P` in JSON of shape `T`, with `JsonInvalidTarget` for each path of a union that leads nowhere. */
type JsonPathTargets<T, P> = JsonSinglePathTargets<
  T,
  P extends readonly unknown[] ? SinglePaths<P> : P
>

type JsonSinglePathTargets<T, P> = P extends unknown
  ? JsonPlaceTargets<JsonPlacesOf<T, P>> extends infer Targets
    ? [Exclude<Targets, JsonMissingTarget>] extends [never]
      ? JsonInvalidTarget
      : Targets
    : never
  : never

type JsonPlaceTargets<Place> =
  Place extends JsonPlace<infer Parent, infer K> ? JsonTargetsOf<Parent, K> : Place

/** Type that a path of `set` is checked against when types do not accept it, naming the keys that `set` takes at its end. */
export interface NotASettablePath<Keys> {
  readonly "the last key must be one that every member of its object or array has": Keys
}

/** Type that a path of `remove` is checked against when types do not accept it, naming the keys that `remove` takes at its end. */
export interface NotARemovablePath<Keys> {
  readonly "the last key must be optional, a key of a record, or an index of an array": Keys
}

/** Type that a value of `set` is checked against when no value fits every member of the shape that has the key, naming the reason. */
export interface NoValueOfEachMember {
  readonly "the members of the shape have no value of this key in common": never
}

/** Check of the path `P` of `set` in JSON of shape `T`: every target is settable, and none is missing, since `set` would add it. */
export type JsonSetPathCheck<T, P> = [JsonPathTargets<T, P>] extends [{ settable: true }]
  ? unknown
  : NotASettablePath<SettableKeyOf<JsonParentOf<T, P>>>

/** Check of the path `P` of `remove` in JSON of shape `T`: the members that lack the key stay unchanged. */
export type JsonRemovePathCheck<T, P> = [JsonPathTargets<T, P>] extends [
  { removable: true } | JsonMissingTarget,
]
  ? unknown
  : NotARemovablePath<RemovableKeyOf<JsonParentOf<T, P>>>

/** Shape of the objects or arrays at the end of the path `P`, whose keys an error names. */
type JsonParentOf<T, P> = JsonParentIn<JsonPlacesOf<T, P>>

type JsonParentIn<Place> = Place extends JsonPlace<infer Parent, unknown> ? Parent : never

type SettableKeyOf<T, K = JsonKey<T>> = K extends unknown
  ? [JsonPathTargets<T, K>] extends [{ settable: true }]
    ? K
    : never
  : never

type RemovableKeyOf<T, K = JsonKey<T>> = K extends unknown
  ? [JsonPathTargets<T, K>] extends [{ removable: true } | JsonMissingTarget]
    ? K
    : never
  : never

/** Value that `set` takes at the path `P` in JSON of shape `T`: one that fits the property in every member of the shape that has it. */
export type JsonSetValue<T, P> =
  ArgumentOfEach<JsonSetter<JsonPathTargets<T, P>>> extends infer V
    ? [V] extends [never]
      ? NoValueOfEachMember
      : V
    : never

type JsonSetter<Target> = Target extends { value: infer V }
  ? (value: JsonStoredValue<V>) => void
  : never

/** Signature of `set` of `jsonb`: replaces the value at a path. */
export interface JsonbSetSignature extends JsonSignature {
  readonly method: <const P extends JsonPath<JsonShapeOf<this>>>(
    path: P & JsonSetPathCheck<JsonShapeOf<this>, P>,
    value: JsonSetValue<JsonShapeOf<this>, P>,
  ) => Expression<this["T"], OwnOperatorsOf<this>, this["I"], this["mapping"]>
}

/** Signature of `remove` of `jsonb`: deletes the value at a path. */
export interface JsonbRemoveSignature extends JsonSignature {
  readonly method: <const P extends JsonPath<JsonShapeOf<this>>>(
    path: P & JsonRemovePathCheck<JsonShapeOf<this>, P>,
  ) => Expression<this["T"], OwnOperatorsOf<this>, this["I"], this["mapping"]>
}

const setFragments: readonly string[] = ["jsonb_set(", ", ", ", ", ")"]

const rejectLostValue = /* @__PURE__ */ createLostValueCheck(
  "set",
  "for a SQL expression, call jsonb_set in sql",
)

/** Replaces the value at `path` of the `jsonb` expression `self`, and returns an expression of the same type. */
export function setAtPath(self: AnyExpression, path: unknown, value: unknown): AnyExpression {
  return toExpression(
    createNode({
      kind: "raw",
      fragments: setFragments,
      // Unlike an operator that reads a property, it keeps the `nullif` of `get`: `jsonb_set` fails for a whole value that is a JSON `null` value.
      values: [toNode(self), toPathNode(path), toValueNode(toSetText(value))],
      scalar: true,
    }),
    getType(self),
  )
}

/** Deletes the value at `path` of the `jsonb` expression `self`, and returns an expression of the same type. */
export function removeAtPath(self: AnyExpression, path: unknown): AnyExpression {
  return toExpression(
    // The `nullif` of `get` stays here too: `#-` fails for a whole value that is a JSON `null` value.
    createNode({ kind: "binary", operator: "#-", left: toNode(self), right: toPathNode(path) }),
    getType(self),
  )
}

/** Converts a path into a parameter of `text[]`, in which PostgreSQL takes an index of an array as text too. */
function toPathNode(path: unknown) {
  const keys: readonly unknown[] = Array.isArray(path) ? path : [path]
  const texts: string[] = []
  for (const key of keys) {
    if (typeof key !== "string" && !Number.isInteger(key)) {
      throw new TypeError(
        "A path of JSON must be a key, or an array of keys: strings, or integers as indexes of arrays",
      )
    }
    texts.push(String(key))
  }
  // PostgreSQL changes nothing for an empty path.
  if (texts.length === 0) {
    throw new TypeError("A path of JSON must have a key")
  }
  return toValueNode(texts, getTextArrayType())
}

/** Returns the JSON text of a value of `set`, which leaves out a property of `undefined`, as a value of a `jsonb` column does. */
function toSetText(value: unknown): string {
  if (value === undefined) {
    throw new TypeError(
      "set of JSON takes a value other than undefined; call remove to delete a key",
    )
  }
  const text = JSON.stringify(value, replaceSetValue) as string | undefined
  if (text === undefined || (text === "null" && value !== null)) {
    throw new TypeError(
      "set of JSON takes null rather than another value that JSON writes as null or leaves out",
    )
  }
  return text
}

/** Replacer of `JSON.stringify` for a value of `set`, called on the object or array that has `value` under `key`. */
function replaceSetValue(this: unknown, key: string, value: unknown): unknown {
  // JSON would write an element of `undefined` as `null`, which the shape may not have.
  return value === undefined && !Array.isArray(this) ? undefined : rejectLostValue(key, value)
}
