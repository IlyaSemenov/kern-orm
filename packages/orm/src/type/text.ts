// Text operators import the `text` type from this module rather than from `builtins/text.ts`, which creates it on load: inside the import cycle with them, that would run before `textOperators` are initialized.

import type { DerivableType } from "kern-db"
import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../expression/operators/ordering"
import { textOperators } from "../expression/operators/text"

import type { TextTypeOperators } from "./operators"
import type { AnyType, Type } from "./type"
import { defineType } from "./type"

/** Defines a type from a type of kern-db of strings with the built-in text operators. */
export function defineTextType<Parameters extends unknown[] | undefined>(
  dbType: DerivableType<string, string, Parameters>,
): Type<string, string, TextTypeOperators, Parameters> {
  return defineType(dbType).withOperators(orderingOperators).withOperators(textOperators)
}

let textType: Type<string, string, TextTypeOperators> | undefined

/** Returns the shared `text` type used by built-in expressions and columns. */
export function getTextType(): Type<string, string, TextTypeOperators> {
  // Text operators return expressions of this type, so initialize it after their module loads.
  textType ??= defineTextType(dbTypes.text)
  return textType
}

let textArrayType: AnyType | undefined

/** Returns the shared type of `text[]` that encodes parameters of built-in expressions. */
export function getTextArrayType(): AnyType {
  textArrayType ??= defineType(dbTypes.array(dbTypes.text))
  return textArrayType
}
