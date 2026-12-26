// Uses the declarations of `declarations.ts` with a version of the package that adds an operator to each named type of operators, such as `addedToJsonb` to `JsonbTypeOperators`.

import { type Expression, from } from "kern-orm"
import type * as t from "kern-orm/types"

import type { arrayOfJson, builtIns } from "./emitted/declarations.ts"
import { days, event } from "./emitted/declarations.ts"

/** Types that were declared before the operators, as those of the package; see the file header. */
export const current = (types: typeof builtIns): Omit<typeof t, "array" | "enum" | "jsonNull"> =>
  types

type AddedTo<T extends { operators: unknown }> = keyof T["operators"] extends infer K
  ? K extends `addedTo${infer Name}`
    ? Name
    : never
  : never

type Added = { [K in keyof typeof builtIns]: AddedTo<(typeof builtIns)[K]> }

/** Set of operators whose added operator each built-in type has, such as `Jsonb` of `addedToJsonb`; see the file header. */
interface ExpectedAdded {
  array: "Array"
  bigint: "ExactNumber"
  boolean: never
  bytea: "Bytea"
  char: "Text"
  cidr: "Network"
  date: "Date"
  doublePrecision: "Number"
  enum: "Enum"
  inet: "Network"
  integer: "ExactNumber"
  interval: "Interval"
  json: "Json"
  jsonb: "Jsonb"
  jsonbWithJsonNull: "Jsonb"
  jsonWithJsonNull: "Json"
  numeric: "ExactNumber"
  real: "Number"
  smallint: "ExactNumber"
  text: "Text"
  time: "Time"
  timestamp: "Timestamp"
  timestamptz: "Timestamptz"
  timestamptzPortable: "Timestamptz"
  uuid: "Uuid"
  varchar: "Text"
  vector: "Vector"
}

/** Both directions, so that the names are equal; see the file header. */
export const added = [
  (names: Added): ExpectedAdded => names,
  (names: ExpectedAdded): Added => names,
  (name: AddedTo<typeof arrayOfJson>): "ArrayWithoutEquality" => name,
  (name: "ArrayWithoutEquality"): AddedTo<typeof arrayOfJson> => name,
]

/** Queries that call the operators of columns declared before them; see the file header. */
export const queries = [
  from(event)
    .where(event => event.payload.addedToJsonb())
    .where(event => event.link.addedToJsonb())
    .where((event): Expression<boolean> => event.code.addedToText())
    .where(event => event.createdAt.addedToTimestamptz()),
  from(days).where(row => row.day.addedToDate()),
  // @ts-expect-error Only one query of the union has the operator.
  from(days).where(row => row.day.isDay()),
]
