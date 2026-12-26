import * as dbTypes from "kern-db/types"

import { defineJsonbType, defineJsonType, getJsonbType, getJsonType } from "../json"

/**
 * `json` values; `json.of<T>()` declares their shape.
 * PostgreSQL has no `=` for `json`, so its expressions have no `eq`, `ne`, or `in`.
 */
export const json = /* @__PURE__ */ getJsonType()

/** `jsonb` values; `jsonb.of<T>()` declares their shape. */
export const jsonb = /* @__PURE__ */ getJsonbType()

/**
 * `json` values in which a top-level JSON `null` value is `jsonNull`, while `null` stands for `NULL`.
 *
 * `jsonWithJsonNull.of<T | JsonNull>()` declares their shape.
 * PostgreSQL has no `=` for `json`, so its expressions have no `eq`, `ne`, or `in`.
 */
export const jsonWithJsonNull = /* @__PURE__ */ defineJsonType(dbTypes.jsonWithJsonNull)

/**
 * `jsonb` values in which a top-level JSON `null` value is `jsonNull`, while `null` stands for `NULL`.
 *
 * `jsonbWithJsonNull.of<T | JsonNull>()` declares their shape.
 */
export const jsonbWithJsonNull = /* @__PURE__ */ defineJsonbType(dbTypes.jsonbWithJsonNull)
