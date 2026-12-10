import { defineBuiltinType } from "../type"
import { formatTypeName } from "../type-name"

/** 2-byte integer as a `number`. */
export const smallint = /* @__PURE__ */ defineNumberType("smallint", decodeNumber)

/** 4-byte integer as a `number`. */
export const integer = /* @__PURE__ */ defineNumberType("integer", decodeNumber)

/** 8-byte integer as a `bigint`, which keeps values beyond `Number.MAX_SAFE_INTEGER`; accepts a `number` too. */
export const bigint = /* @__PURE__ */ defineBuiltinType("bigint").transform({
  decode: decodeBigint,
  encode: (value: bigint | number) => String(value),
})

/** 4-byte floating-point number as a `number`. */
export const real = /* @__PURE__ */ defineNumberType("real", decodeFloat)

/** 8-byte floating-point number as a `number`. */
export const doublePrecision = /* @__PURE__ */ defineNumberType("double precision", decodeFloat)

/** Exact number as a decimal string, so that no precision is lost; `numeric.with(precision, scale)` constrains it. */
export const numeric = /* @__PURE__ */ defineBuiltinType("numeric")
  .transform({ decode: value => value, encode: (value: string | number | bigint) => String(value) })
  .withParameters((precision: number, scale?: number) =>
    formatTypeName("numeric", precision, scale),
  )

/** Defines a type of PostgreSQL numbers whose values are JavaScript numbers, which `decode` reads from their text. */
function defineNumberType(sqlType: string, decode: (text: string, sqlType: string) => number) {
  return defineBuiltinType(sqlType).transform({
    decode: text => decode(text, sqlType),
    encode: (value: number) => String(value),
  })
}

// `Number` and `BigInt` read blank text as zero, so the decoders check for it only when the value is zero.

/** Converts the text of a number to the number; rejects text that is not a number, also `NaN`. */
function decodeNumber(text: string, sqlType: string): number {
  const value = Number(text)
  if (Number.isNaN(value) || (value === 0 && text.trim() === "")) {
    throw createNumberError(sqlType, text)
  }
  return value
}

/** Converts the text of a floating-point number, which can be `NaN`, to the number; rejects other text. */
function decodeFloat(text: string, sqlType: string): number {
  return text === "NaN" ? Number.NaN : decodeNumber(text, sqlType)
}

/** Converts the text of an 8-byte integer to a `bigint`; rejects text that is not an integer. */
function decodeBigint(text: string): bigint {
  const value = BigInt(text)
  if (value === 0n && text.trim() === "") {
    throw createNumberError("bigint", text)
  }
  return value
}

function createNumberError(sqlType: string, text: string): Error {
  return new Error(`Unsupported ${sqlType} value "${text}"`)
}
