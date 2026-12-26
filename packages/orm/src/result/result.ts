import { brandErrorClass } from "fehler"
import type { DriverResult } from "kern-db"
import { NotFoundError, ResultDecodeError } from "kern-db"
import type { ResultMode } from "kern-db/builder"
import {
  createFieldDecodeError,
  createResultDecodeError,
  decodeNull,
  takeOnlyRow,
  toMissingResult,
} from "kern-db/builder"

import type { AnyType } from "../type/type"

/** Field of a compiled result: the key of a record and how its value is decoded. */
export type ResultField = ScalarField | NestedField

/** Field of a value decoded by its type from its PostgreSQL text representation. */
export interface ScalarField {
  readonly key: string
  readonly type: AnyType
  readonly nested?: undefined
  readonly format?: undefined
}

/**
 * Field of the rows of a nested query packed as JSON, decoded by the result plan of that query.
 *
 * Rows `many` are an array of packed rows, and the other rows modes are one packed row or `null` without a row.
 * A packed row is an array of the values of its fields in their order: the PostgreSQL text representation of a scalar or `null` for SQL `NULL`, and JSON for nested rows.
 */
export interface NestedField {
  readonly key: string
  readonly nested: ResultPlan
  readonly type?: undefined
  readonly format?: undefined
  /** Whether a packed row holds the JSON of the nested rows as text, such as beside the scalars that the other queries of a union have under the key. */
  readonly asText?: true
}

/** Field of the rows of a union whose value, text or JSON, only the variant of the row tells how to decode. */
export interface VaryingField {
  readonly key: string
  readonly type?: undefined
  readonly nested?: undefined
  readonly format: "json" | "text"
}

/** Records that one query of a union gives. */
export interface ResultVariant {
  /** Field of each value of a row, in their order, or `undefined` for a value that the records of the query do not have. */
  readonly fields: readonly (ResultField | undefined)[]
  /** Fields of a record as `ResultPlan.recordTemplate` lists them, without those that the records of the query do not have. */
  readonly recordTemplate: readonly RecordTemplateField[] | undefined
}

/** Field of a record in the template of a result plan: its key and its value before the values of a row are assigned. */
export interface RecordTemplateField {
  readonly key: string
  readonly value: unknown
}

/** Converts a record or value of a result; like a callback of `Array.map`, it receives the row, its index, and the array of rows, which holds only that row for a query of one row. */
export type RowConversion = (row: unknown, index: number, rows: unknown[]) => unknown

/** How code converts the decoded result of a query, by `maps` of each item, attaching extra values to it, and `transform` of the whole result. */
export interface ResultConversion {
  /** Reads extra values from the original row of a query of many rows, after mapping the item decoded without the last `extra` fields, which only the position of the query of a union follows. */
  readonly attach?:
    | {
        readonly extra: number
        readonly apply: (item: unknown, row: readonly unknown[]) => unknown
      }
    | undefined
  /**
   * Convert each record or value, also what a `NULL` value decodes to, such as `null`, and are not called for a missing row.
   *
   * Each mapping processes all rows before the next one starts.
   * The next mapping receives the array of converted rows.
   */
  readonly maps: readonly RowConversion[] | undefined
  /** Converts the whole result, once: an array of rows, one row, or `null` or `undefined` of a missing row. */
  readonly transform: ((result: unknown) => unknown) | undefined
}

/** Fields of the rows of a query and how its rows become its result. */
export interface ResultPlan extends ResultMode {
  /** Fields of a row, in the order of its values; only a plan with `variants` has varying ones. */
  readonly fields: readonly (ResultField | VaryingField)[]
  /** Variants of the rows of a union with varying fields, by the text of the last value of a row, which is the position of its query; `undefined` for any other query. */
  readonly variants?: ReadonlyMap<unknown, ResultVariant> | undefined
  /** Required relation that guarantees the row of nested rows `one`, such as `field.form`, whose missing row is a `RequiredRelationError` rather than a `NotFoundError`. */
  readonly guaranteedBy?: string | undefined
  /**
   * Every field of a record in its order, with the values of its fixed fields, which a row does not hold; `undefined` for a query without fixed fields.
   *
   * A record starts from it, so its keys keep their order whichever of them a row holds.
   */
  readonly recordTemplate?: readonly RecordTemplateField[] | undefined
  /** How code converts the result that the plan decodes; `undefined` for a query without `transform` and `map`. */
  readonly conversion?: ResultConversion | undefined
}

/** Result plan of a compiled statement: the plan of its rows, and how a mutation without SQL projections reads the number of its rows. */
export interface StatementPlan extends ResultPlan {
  /**
   * How the result reads the number of the rows of a mutation without SQL projections, from its command tag, also when the statement returns rows of a constant, as `DO SELECT` requires: `number` resolves to the number, and `records` to as many records of `recordTemplate`, which hold only its fixed fields, for a mutation that selects no field of SQL.
   * `undefined` for a statement whose rows are its result.
   */
  readonly counted: "number" | "records" | undefined
}

/**
 * Error thrown when a required relation, such as `field.form`, has no record for a row.
 *
 * A required relation promises the record, so its absence means that the database breaks the promise, such as without a foreign key, or that the relation should not be required.
 */
export class RequiredRelationError
  extends /* @__PURE__ */ brandErrorClass(Error, "kern-orm.RequiredRelationError")
{
  override readonly name = "RequiredRelationError"

  constructor(
    /** Relation by the key of its table and its name, such as `field.form`. */
    readonly relation: string,
    /** Path of the field of the relation from the result field that holds it, such as `fields[2].form`, after the index of the row of an executed query of rows `many`, such as `[2].form`. */
    readonly path: string,
  ) {
    super(`Required relation "${relation}" has no record for result field "${path}"`)
  }
}

/**
 * Decodes the result of a statement by its plan: its rows, as `decodeResult` does, or the number of the rows of its command tag, such as of the rows that a mutation changes.
 *
 * A statement of one row that returns its number or a record without fields rejects as a query of one row does: with `NotFoundError` without a row, unless it is optional or nullable, and with several rows.
 */
export function decodeStatement(plan: StatementPlan, result: DriverResult): unknown {
  const { counted, conversion } = plan
  if (counted === undefined) {
    return decodeResult(plan, result.rows)
  }
  const decoded = decodeCount(plan, counted, result.count)
  // A mutation of a missing row that resolves to the number of the rows has that number as its result, so only records can be missing.
  return conversion === undefined
    ? decoded
    : convertTopResult(
        plan,
        conversion,
        decoded,
        counted === "records" && plan.rows !== "many" && result.count === 0,
      )
}

/** Returns what a statement resolves to by `count`, the number of the rows of its command tag, as `counted` tells: the number, or as many records without fields. */
function decodeCount(plan: StatementPlan, counted: "number" | "records", count: number): unknown {
  if (plan.rows !== "many") {
    if (count > 1) {
      throw new Error(`Query of one row changed ${count} rows`)
    }
    if (count === 0) {
      if (plan.rows === "one") {
        throw new NotFoundError("Query found no row to change")
      }
      if (counted === "records") {
        return toMissingResult(plan)
      }
    }
  }
  if (counted === "number") {
    return count
  }
  // Records without values of a row for the changed rows, which PostgreSQL cannot return, since it rejects `RETURNING` without fields.
  if (plan.rows !== "many") {
    return createRecord(plan.recordTemplate)
  }
  const records: object[] = []
  for (let index = 0; index < count; index++) {
    records.push(createRecord(plan.recordTemplate))
  }
  return records
}

/**
 * Decodes driver rows into the result of a query by its result plan, and converts the result as its conversion tells.
 *
 * It rejects a row whose values do not match the result fields, and names the path of the value that fails to decode from its result field, such as `fields[2].label`, after the index of the row of rows `many`, such as `[2].fields[2].label`.
 */
export function decodeResult(plan: ResultPlan, rows: DriverResult["rows"]): unknown {
  const result = decodeRows(plan, rows)
  const { conversion } = plan
  return conversion === undefined
    ? result
    : convertTopResult(plan, conversion, result, rows.length === 0, rows)
}

/** Converts `result`, which `plan` decoded for a statement rather than for nested rows, as `convertResult` does, rejecting with the error of the statement. */
function convertTopResult(
  plan: ResultPlan,
  conversion: ResultConversion,
  result: unknown,
  missing: boolean,
  raw?: readonly (readonly unknown[])[],
): unknown {
  try {
    return convertResult(plan, conversion, result, missing, raw)
  } catch (error) {
    // Only a conversion of each of many rows tells a path here, the index of its row: the whole result and the only row have no field.
    throw error instanceof NestedFailure
      ? createRowError("", error)
      : createResultDecodeError("Cannot convert the result", undefined, error)
  }
}

/**
 * Converts `result`, which `plan` decoded, by `conversion`.
 *
 * It tells a missing row by `missing` rather than by the value, since a row may decode to `null` or `undefined`.
 * A failure of `maps` or `attach` of rows `many` is a `NestedFailure` with the row index; any other failure is the error of the callback, which the enclosing field adds its path to.
 */
function convertResult(
  plan: ResultPlan,
  conversion: ResultConversion,
  result: unknown,
  missing: boolean,
  raw?: readonly (readonly unknown[])[],
): unknown {
  const { maps, transform, attach } = conversion
  const many = plan.rows === "many"
  let converted = result
  if (maps !== undefined && !missing) {
    for (const map of maps) {
      converted = many ? mapRows(converted as unknown[], map) : map(converted, 0, [converted])
    }
  }
  if (attach !== undefined && many) {
    // Decoding or `mapRows` creates the array, which no callback has received, so it is converted in place.
    const rows = converted as unknown[]
    let index = 0
    try {
      for (; index < rows.length; index++) {
        rows[index] = attach.apply(rows[index], raw![index]!)
      }
    } catch (error) {
      throw new NestedFailure(`[${index}]`, error)
    }
  }
  return transform === undefined ? converted : transform(converted)
}

/** Converts each of `rows` by `map` into a new array, since `map` receives `rows` with every call; a failure is a `NestedFailure` with the row index. */
function mapRows(rows: unknown[], map: RowConversion): unknown[] {
  // Why each `map` creates an array, and does it without `Array.map`: contributing/decisions/results/arguments-of-map.md.
  // A copy to overwrite is faster than an array that grows, and it keeps the number of the rows when a callback adds elements to `rows`.
  const converted = rows.slice()
  let index = 0
  try {
    for (; index < converted.length; index++) {
      converted[index] = map(rows[index], index, rows)
    }
  } catch (error) {
    throw new NestedFailure(`[${index}]`, error)
  }
  return converted
}

/**
 * Number of fields to decode into each record, excluding the trailing projections: those used only by the result conversion, and the position of the query of a union.
 * Compute it once per result to keep the conversion lookup out of the row loop.
 */
function getRecordWidth(plan: ResultPlan): number {
  const extra = plan.conversion?.attach?.extra ?? 0
  return plan.fields.length - extra - (plan.variants === undefined ? 0 : 1)
}

/** Decodes driver rows into the result of a query before its conversion: an array of rows `many`, one row, or the result of a missing row. */
function decodeRows(plan: ResultPlan, rows: DriverResult["rows"]): unknown {
  const width = getRecordWidth(plan)
  if (plan.rows === "many") {
    const results: unknown[] = []
    // One try per query rather than per row; the index tells which row failed.
    let index = 0
    try {
      for (; index < rows.length; index++) {
        results.push(decodeRow(plan, rows[index]!, false, width))
      }
    } catch (error) {
      throw createRowError(`[${index}].`, error)
    }
    return results
  }
  // A query of a relation runs only nested in the row of its parent, so no relation guarantees the row of an executed query, and a missing row of rows `one` is a `NotFoundError`.
  const row = takeOnlyRow(plan, rows)
  if (row === undefined) {
    return toMissingResult(plan)
  }
  try {
    return decodeRow(plan, row, false, width)
  } catch (error) {
    throw createRowError("", error)
  }
}

/** Missing row of nested rows `one`, which the query turns into its error once the path is known. */
class MissingRow extends Error {
  constructor(readonly guaranteedBy: string | undefined) {
    super()
  }
}

/**
 * Failure inside a row, with the path to it, such as `[2].label` from the field of nested rows or `fields[2].label` from a row of the driver: a missing row or a value that fails to decode.
 *
 * Every enclosing level adds its own part of the path, and the query turns it into its error.
 */
class NestedFailure extends Error {
  constructor(
    readonly path: string,
    override readonly cause: unknown,
  ) {
    super()
  }
}

/** Adds `segment` before the path of a failure inside a row. */
function prefixPath(segment: string, error: unknown): NestedFailure {
  return error instanceof NestedFailure
    ? new NestedFailure(segment + error.path, error.cause)
    : new NestedFailure(segment, error)
}

/**
 * Creates the error of a query from the failure of a row of the driver, adding `prefix`, such as the index of the row, before its path: `NotFoundError` or `RequiredRelationError` for a missing row of nested rows, and `ResultDecodeError` for a value that fails to decode.
 *
 * A missing row keeps its class wherever it is nested, so it is never reported as a decoding failure.
 * A row of another width than the result fields is already the error of the query.
 */
function createRowError(prefix: string, error: unknown): unknown {
  if (!(error instanceof NestedFailure)) {
    return error
  }
  const path = prefix + error.path
  const { cause } = error
  if (cause instanceof MissingRow) {
    return cause.guaranteedBy === undefined
      ? new NotFoundError(`Nested query of result field "${path}" returned no rows`, path)
      : new RequiredRelationError(cause.guaranteedBy, path)
  }
  return createFieldDecodeError(path, cause)
}

/**
 * Decodes a row into a record keyed by the result fields, or into the value of its only field.
 *
 * A row of the driver holds text and `null`; a packed row of nested rows holds parsed JSON.
 */
function decodeRow(
  plan: ResultPlan,
  row: readonly unknown[],
  packed: boolean,
  width: number,
): unknown {
  const { variants } = plan
  // Only a plan with variants has varying fields.
  let fields = plan.fields as ResultVariant["fields"]
  // Validate the entire row, including any projections beyond the record width.
  if (row.length !== fields.length) {
    // The field that holds a packed row adds the path to its failure.
    if (packed) {
      throw new Error(`Nested row of ${row.length} values for ${fields.length} result fields`)
    }
    throw new ResultDecodeError(
      `Driver returned a row of ${row.length} values for ${fields.length} result fields`,
      undefined,
    )
  }
  let { recordTemplate } = plan
  if (variants !== undefined) {
    const variant = variants.get(row[row.length - 1])
    if (variant === undefined) {
      const message = "without the position of a query of its union"
      throw packed
        ? new Error(`Nested row ${message}`)
        : new ResultDecodeError(`Driver returned a row ${message}`, undefined)
    }
    ;({ fields, recordTemplate } = variant)
  }
  // One try per row rather than per value; the index tells which field failed.
  let index = 0
  try {
    if (plan.value) {
      return packed ? decodePackedValue(fields[0]!, row[0]) : decodeDriverValue(fields[0]!, row[0])
    }
    const record = createRecord(recordTemplate)
    for (; index < width; index++) {
      const field = fields[index]
      if (field === undefined) {
        if (row[index] !== null) {
          throw new Error("Got a value of a field that the query of the row does not select")
        }
        continue
      }
      record[field.key] = packed
        ? decodePackedValue(field, row[index])
        : decodeDriverValue(field, row[index])
    }
    return record
  } catch (error) {
    // A variant can lack the field.
    const { key } = plan.fields[index]!
    // A query of rows `many` adds the index of the row of the driver before the path.
    throw prefixPath(packed ? `.${key}` : key, error)
  }
}

/** Creates a record before the values of a row are assigned: empty, or with the fields of its template. */
function createRecord(recordTemplate: ResultPlan["recordTemplate"]): Record<string, unknown> {
  const record: Record<string, unknown> = {}
  if (recordTemplate !== undefined) {
    for (let index = 0; index < recordTemplate.length; index++) {
      const { key, value } = recordTemplate[index]!
      record[key] = value
    }
  }
  return record
}

/** Decodes the value of a field in a row of the driver: a scalar from its text, `NULL` as `decodeNull` gives it, or nested rows from JSON text. */
function decodeDriverValue(field: ResultField, value: unknown): unknown {
  if (value === undefined) {
    throw new Error("Driver returned no value")
  }
  if (field.nested !== undefined) {
    return decodeNested(field.nested, value === null ? null : JSON.parse(value as string))
  }
  return value === null ? decodeNull(field.type) : field.type.decode(value as string)
}

/** Decodes the value of a field in a packed row: a scalar from its text, JSON `null`, which stands for `NULL`, as `decodeNull` gives it, or nested rows from parsed JSON. */
function decodePackedValue(field: ResultField, value: unknown): unknown {
  if (field.nested !== undefined) {
    return decodeNested(
      field.nested,
      field.asText === true && value !== null ? JSON.parse(checkText(value)) : value,
    )
  }
  return value === null ? decodeNull(field.type) : field.type.decode(checkText(value))
}

/** Returns `value` of a packed row, rejecting one that is not text. */
function checkText(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError(`Nested value must be text, not ${describeJson(value)}`)
  }
  return value
}

/** Decodes the rows of a nested query from JSON, as `decodeNestedRows` does, and converts them as the conversion of `plan` tells. */
function decodeNested(plan: ResultPlan, json: unknown): unknown {
  const result = decodeNestedRows(plan, json)
  const { conversion } = plan
  // The field that holds the rows adds its path to a failure.
  return conversion === undefined
    ? result
    : convertResult(plan, conversion, result, json === null, json as unknown[][])
}

/** Decodes the rows of a nested query from JSON: an array of packed rows for rows `many`, and a packed row or `null` otherwise. */
function decodeNestedRows(plan: ResultPlan, json: unknown): unknown {
  const width = getRecordWidth(plan)
  if (plan.rows === "many") {
    if (!Array.isArray(json)) {
      throw new TypeError(`Nested rows must be an array, not ${describeJson(json)}`)
    }
    const results: unknown[] = []
    let index = 0
    try {
      for (; index < json.length; index++) {
        results.push(decodePackedRow(plan, json[index], width))
      }
    } catch (error) {
      throw prefixPath(`[${index}]`, error)
    }
    return results
  }
  if (json === null) {
    if (plan.rows === "one") {
      throw new MissingRow(plan.guaranteedBy)
    }
    return toMissingResult(plan)
  }
  return decodePackedRow(plan, json, width)
}

/** Decodes a packed row, which must be an array. */
function decodePackedRow(plan: ResultPlan, json: unknown, width: number): unknown {
  if (!Array.isArray(json)) {
    throw new TypeError(`Nested row must be an array, not ${describeJson(json)}`)
  }
  return decodeRow(plan, json, true, width)
}

/** Describes the kind of a parsed JSON value for an error message. */
function describeJson(value: unknown): string {
  if (value === null) {
    return "null"
  }
  if (typeof value === "object") {
    return Array.isArray(value) ? "an array" : "an object"
  }
  return `a ${typeof value}`
}
