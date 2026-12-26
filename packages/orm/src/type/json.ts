// JSON operators import the types of their results from this module rather than from `builtins/json.ts`, which creates them on load: inside the import cycle with them, that would run before `jsonOperators` are initialized.

import type { DerivableType } from "kern-db"
import * as dbTypes from "kern-db/types"

import { equalityOperators } from "../expression/operators/equality"
import { jsonbOperators, jsonOperators } from "../expression/operators/json"

import type { JsonbTypeOperators, JsonTypeOperators } from "./operators"
import type { Type } from "./type"
import { defineType } from "./type"

/** Defines a type from a type of kern-db of `json` values with the built-in JSON operators. */
export function defineJsonType<Output>(
  dbType: DerivableType<Output, {}>,
): Type<Output, {}, JsonTypeOperators> {
  return defineType(dbType).withOperators(jsonOperators)
}

/** Defines a type from a type of kern-db of `jsonb` values with the built-in equality and JSON operators. */
export function defineJsonbType<Output>(
  dbType: DerivableType<Output, {}>,
): Type<Output, {}, JsonbTypeOperators> {
  return defineType(dbType).withOperators(equalityOperators).withOperators(jsonbOperators)
}

let jsonType: Type<unknown, {}, JsonTypeOperators> | undefined

/** Returns the shared `json` type used by built-in expressions and columns. */
export function getJsonType(): Type<unknown, {}, JsonTypeOperators> {
  jsonType ??= defineJsonType(dbTypes.json)
  return jsonType
}

let jsonbType: Type<unknown, {}, JsonbTypeOperators> | undefined

/** Returns the shared `jsonb` type used by built-in expressions and columns. */
export function getJsonbType(): Type<unknown, {}, JsonbTypeOperators> {
  jsonbType ??= defineJsonbType(dbTypes.jsonb)
  return jsonbType
}
