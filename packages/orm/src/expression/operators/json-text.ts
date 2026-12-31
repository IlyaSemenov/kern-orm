import { isPlainObject } from "../../utils/plain-object"

/**
 * Creates a replacer of `JSON.stringify` that rejects a value that JSON would lose: leave out or write as another one, such as `undefined`, `NaN`, a SQL expression, or a `Map`.
 *
 * The error names the `operator` and ends with `advice`, which tells what to do instead.
 */
export function createLostValueCheck(operator: string, advice: string) {
  return function rejectLostValue(key: string, value: unknown): unknown {
    switch (typeof value) {
      case "undefined":
      case "function":
      case "symbol":
        break
      case "object":
        if (value === null || Array.isArray(value) || isPlainObject(value)) {
          return value
        }
        break
      case "number":
        if (Number.isFinite(value)) {
          return value
        }
        break
      default:
        return value
    }
    throw new TypeError(
      `${operator} of JSON takes only JSON values${key === "" ? "" : `, unlike the value of ${JSON.stringify(key)}`}; ${advice}`,
    )
  }
}
