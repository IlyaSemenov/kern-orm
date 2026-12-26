import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../../expression/operators/ordering"
import type {
  DateTypeOperators,
  IntervalTypeOperators,
  TimestampTypeOperators,
  TimestamptzTypeOperators,
  TimeTypeOperators,
} from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/** Point in time as a UTC ISO 8601 string with microseconds, such as `2026-01-15T07:00:00.123456Z`; accepts a `Date` too. */
export const timestamptz: Type<
  string,
  string | Date,
  TimestamptzTypeOperators,
  [precision: number]
> = /* @__PURE__ */ defineType(dbTypes.timestamptz).withOperators(orderingOperators)

/**
 * Point in time of a `timestamptz` column as a UTC ISO 8601 string with microseconds, as `timestamptz` returns it, read by an expression whose text does not depend on the `DateStyle` and `TimeZone` settings of the session; accepts a `Date` too.
 *
 * Queries select a value by `(to_jsonb(value AT TIME ZONE INTERVAL '00:00') #>> '{}')` and compare and sort by the value itself; a statement of SQL text that lists such a field itself must select the expression.
 */
export const timestamptzPortable: Type<
  string,
  string | Date,
  TimestamptzTypeOperators,
  [precision: number]
> = /* @__PURE__ */ defineType(dbTypes.timestamptzPortable).withOperators(orderingOperators)

/** Date and time without a time zone as an ISO 8601 string with microseconds, such as `2026-01-15T10:00:00.000000`. */
export const timestamp: Type<string, string, TimestampTypeOperators, [precision: number]> =
  /* @__PURE__ */ defineType(dbTypes.timestamp).withOperators(orderingOperators)

/** Calendar date as an ISO 8601 string, such as `2026-01-15`. */
export const date: Type<string, string, DateTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.date,
).withOperators(orderingOperators)

/** Time of day as a string with microseconds, such as `10:00:00.000000`. */
export const time: Type<string, string, TimeTypeOperators, [precision: number]> =
  /* @__PURE__ */ defineType(dbTypes.time).withOperators(orderingOperators)

/** Interval in the PostgreSQL output format, such as `1 day 02:00:00`. */
export const interval: Type<string, string, IntervalTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.interval,
).withOperators(orderingOperators)
