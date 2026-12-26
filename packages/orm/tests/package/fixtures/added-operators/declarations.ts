// Exports built-in types and a table of them, whose declarations the package test checks with a version that adds an operator to each built-in type except `boolean`.

import { cte, declareTable, from, unionAll } from "kern-orm"
import * as t from "kern-orm/types"

/** Every built-in type; see the file header. */
export const builtIns = {
  array: t.array(t.text),
  bigint: t.bigint,
  boolean: t.boolean,
  bytea: t.bytea,
  char: t.char,
  cidr: t.cidr,
  date: t.date,
  doublePrecision: t.doublePrecision,
  enum: t.enum("priority", ["low", "high"]),
  inet: t.inet,
  integer: t.integer,
  interval: t.interval,
  json: t.json,
  jsonb: t.jsonb,
  jsonbWithJsonNull: t.jsonbWithJsonNull,
  jsonWithJsonNull: t.jsonWithJsonNull,
  numeric: t.numeric,
  real: t.real,
  smallint: t.smallint,
  text: t.text,
  time: t.time,
  timestamp: t.timestamp,
  timestamptz: t.timestamptz,
  timestamptzPortable: t.timestamptzPortable,
  uuid: t.uuid,
  varchar: t.varchar,
  vector: t.vector,
} satisfies Record<Exclude<keyof typeof t, "jsonNull">, unknown>

/** Array of elements without SQL `=`; see the file header. */
export const arrayOfJson = t.array(t.json)

/** Table of types derived from built-in ones; see the file header. */
export const event = declareTable("event", {
  id: t.uuid.primaryKey(),
  payload: t.jsonb.of<{ url: string }>().nullable(),
  link: t.jsonb.of<{ url: string }>().transform({ decode: value => new URL(value.url) }),
  code: t.varchar.with(8),
  day: t.date,
  extendedDay: t.date.withOperators({ isDay: self => self.eq("2026-01-15") }),
  createdAt: t.timestamptz.transform({ decode: value => new Date(value) }),
})

/** Rows of a union whose column has a set of operators for each query; see the file header. */
export const days = cte(
  unionAll(
    from(event).select(event => ({
      day: event.day,
    })),
    from(event).select(event => ({
      day: event.extendedDay,
    })),
  ),
)

/** Type that takes only `jsonb`; see the file header. */
export type JsonbField<T extends typeof t.jsonb> = { type: T }

/** Use of `JsonbField`, which the declaration checks again; see the file header. */
export type PayloadField = JsonbField<typeof builtIns.jsonb>
