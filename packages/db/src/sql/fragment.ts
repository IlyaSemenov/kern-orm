// SQL fragments of the database layer: text with parameters, quoted names, literals, and nested fragments, and the renderer that turns a fragment into the text of a statement.

import type { SqlStatement, TextValue } from "../driver"
import { createStatement } from "../driver"
import { quoteIdentifier } from "../identifier"
import { encodeBytea } from "../type/builtins/bytea"
import type { AnyType, Type } from "../type/type"
import { isType } from "../type/type"

import type { UntypedValue } from "./parameter"
import {
  assertUntypedValue,
  bindParameter,
  describeRejectedValue,
  encodeParameter,
  encodePreparedParameter,
  prepareParameter,
  rejectUntypedValue,
} from "./parameter"

/** Values of every fragment without values, shared so that creating one allocates no array for them. */
const noValues: readonly unknown[] = /* @__PURE__ */ Object.freeze([])

/**
 * SQL fragment: text with the parameters and the fragments interpolated into it, which `sql`, `joinSql`, `identifier`, `literal`, `unsafeSql`, and `param` create.
 *
 * It is immutable, and its parameters are numbered only when a statement is compiled, so a fragment can be interpolated into several statements.
 */
// No entry point exports the class as a value, only `isSqlFragment`, and its members are private, so that a minor version can change how a fragment holds its text and values.
// The static methods read them for the functions of the layer.
export class SqlFragment {
  constructor(
    /** Text around the values; always one element longer than `values`. */
    private readonly strings: readonly string[],
    /** Interpolated values: a fragment, the parameter of `param`, or the value of a parameter without a type. */
    private readonly values: readonly unknown[] = noValues,
  ) {
    // `SqlColumns` freezes itself after it sets its own members.
    if (new.target === SqlFragment) {
      Object.freeze(this)
    }
  }

  /** Returns the text of `fragment` around its values. */
  static getStrings(fragment: SqlFragment): readonly string[] {
    return fragment.strings
  }

  /** Returns the interpolated values of `fragment`. */
  static getValues(fragment: SqlFragment): readonly unknown[] {
    return fragment.values
  }
}

/** Tells whether `value` is a SQL fragment of this copy of kern-db, such as of `sql` or `identifier`, or the columns of a record. */
export function isSqlFragment(value: unknown): value is SqlFragment {
  return value instanceof SqlFragment
}

/** Parameter of `param`: a value that its type encodes. */
class TypedParameter {
  constructor(
    readonly type: AnyType,
    readonly value: unknown,
  ) {
    Object.freeze(this)
  }
}

/** Value that the template of `sql` interpolates: a fragment, or the value of a parameter, encoded by its JavaScript type. */
export type SqlValue = UntypedValue | SqlFragment

/**
 * Builds a SQL fragment.
 *
 * An interpolated fragment, such as of `identifier` or `param`, stays SQL, and another value becomes a parameter: a string, a number, a bigint, a Boolean, `null` for `NULL`, a `Date`, or a `Uint8Array`.
 * It rejects any other value, such as an object or an array: pass JSON or an array with `param` and its type.
 */
export function sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlFragment {
  // The strings are copied with a check of each, so that a fragment never renders the `undefined` of an invalid escape sequence.
  const copied = [readTemplateString(strings[0])]
  for (let index = 0; index < values.length; index++) {
    const value = values[index]
    if (!(value instanceof SqlFragment)) {
      assertUntypedValue(value)
    }
    copied.push(readTemplateString(strings[index + 1]))
  }
  return new SqlFragment(copied, values)
}

/** Returns a string of a SQL template, rejecting the `undefined` that JavaScript gives a tag for a string with an invalid escape sequence. */
function readTemplateString(text: string | undefined): string {
  if (typeof text !== "string") {
    throw new TypeError(
      "A SQL template has an invalid escape sequence, such as \\x without hex digits; write a backslash as \\\\",
    )
  }
  return text
}

/**
 * Renders `fragment` into SQL text without parameters, such as a qualified name of `identifier` to pass as the value of a parameter.
 *
 * It throws on a parameter at any depth of the fragment, such as of `param` or a value interpolated into `sql`.
 */
export function sqlText(fragment: SqlFragment): string
/**
 * Renders the template into SQL text without parameters, such as a statement of a migration to execute later.
 *
 * Its template takes only fragments: interpolate a name with `identifier`, a value with `literal`, and other SQL with fragments without parameters.
 * It keeps `$1` in the text of the template, such as in the body of a function, rather than taking it for a parameter.
 * It throws on a value interpolated into the template, and on a parameter at any depth of a fragment.
 */
export function sqlText(strings: TemplateStringsArray, ...fragments: SqlFragment[]): string
export function sqlText(
  input: SqlFragment | TemplateStringsArray,
  ...fragments: SqlFragment[]
): string {
  if (input instanceof SqlFragment) {
    if (fragments.length > 0) {
      throw new TypeError(
        "sqlText() takes one fragment; use it as a template tag to compose several",
      )
    }
    return renderFragment(input, textBinder)
  }
  if (!isTemplateStrings(input, fragments.length)) {
    throw new TypeError(
      "sqlText() takes a SQL fragment, such as of identifier(), or is a template tag; a string is SQL text already",
    )
  }
  return renderTemplateText(input, fragments)
}

/**
 * Tells whether `value` is the strings of a template of `fragmentCount` interpolations, by their shape: an array with `raw` and one string more than the interpolations.
 *
 * A string or another array, such as one that code passes to a tag, would otherwise pass for them.
 */
export function isTemplateStrings(
  value: unknown,
  fragmentCount: number,
): value is TemplateStringsArray {
  return (
    Array.isArray(value) &&
    Array.isArray((value as unknown[] & { raw?: unknown }).raw) &&
    value.length === fragmentCount + 1
  )
}

/**
 * Renders the strings of a template and the fragments interpolated into them into SQL text without parameters.
 *
 * It throws on an interpolated value that is not a fragment, and on a parameter at any depth of a fragment.
 */
export function renderTemplateText(
  strings: TemplateStringsArray,
  fragments: readonly unknown[],
): string {
  // The template is rendered in place rather than as a fragment of its own, which would only be rendered once.
  let text = readTemplateString(strings[0])
  for (let index = 0; index < fragments.length; index++) {
    const fragment = fragments[index]
    if (!(fragment instanceof SqlFragment)) {
      throw new TypeError(
        "A template of SQL text takes only SQL fragments of kern-db: interpolate a name with identifier() and a value with literal()",
      )
    }
    text += renderFragment(fragment, textBinder) + readTemplateString(strings[index + 1])
  }
  return text
}

const listSeparator = /* @__PURE__ */ new SqlFragment([", "])

/**
 * Joins `items` into one SQL fragment, such as the rows of a multi-row `VALUES` or the items of an `IN` list known only at runtime.
 *
 * It separates them by `separator`, or by `, ` without one.
 *
 * An item is what the template of `sql` interpolates: a fragment stays SQL, and another value becomes a parameter.
 * It rejects an empty array, since PostgreSQL rejects an empty list in most places of a list, such as `VALUES` and `IN`.
 */
export function joinSql(
  items: readonly SqlValue[],
  separator: SqlFragment = listSeparator,
): SqlFragment {
  if (!Array.isArray(items)) {
    throw new TypeError("joinSql() takes an array of fragments and values")
  }
  if (items.length === 0) {
    throw new TypeError("joinSql() takes at least one item")
  }
  if (!(separator instanceof SqlFragment)) {
    throw new TypeError("joinSql() takes a separator as a fragment, such as sql` AND `")
  }
  // The text and the values of the separator and of each fragment are copied into one fragment, so that rendering does not recurse into a fragment per item.
  const strings = [""]
  const values: unknown[] = []
  for (let index = 0; index < items.length; index++) {
    if (index > 0) {
      appendFragment(strings, values, separator)
    }
    const item = items[index]
    if (item instanceof SqlFragment) {
      appendFragment(strings, values, item)
    } else {
      assertUntypedValue(item)
      values.push(item)
      strings.push("")
    }
  }
  return new SqlFragment(strings, values)
}

/** Appends the text and the values of `fragment` to those of a fragment being built, whose `strings` are one element longer than its `values`. */
function appendFragment(strings: string[], values: unknown[], fragment: SqlFragment): void {
  const added = SqlFragment.getStrings(fragment)
  const addedValues = SqlFragment.getValues(fragment)
  strings[strings.length - 1] += added[0]!
  for (let index = 0; index < addedValues.length; index++) {
    values.push(addedValues[index])
    strings.push(added[index + 1]!)
  }
}

/**
 * Creates a SQL fragment of a quoted name, such as of a table or a column known only at runtime.
 *
 * Several names make a qualified name, such as `identifier(schema, table)` for `"schema"."table"`.
 * The fragment has no parameters, so `sqlText` renders it.
 */
export function identifier(...names: [string, ...string[]]): SqlFragment {
  let text = ""
  for (const name of names) {
    if (typeof name !== "string" || name === "") {
      throw new TypeError("identifier() takes names as non-empty strings")
    }
    // Each name is quoted whole and never split at dots, since a quoted name may contain them.
    text += (text === "" ? "" : ".") + quoteIdentifier(name)
  }
  if (text === "") {
    throw new TypeError("identifier() takes at least one name")
  }
  return new SqlFragment([text])
}

/**
 * Creates a SQL fragment of the literal of `value`, for the places of a statement where PostgreSQL takes no parameter, such as the values of `ALTER`, `COMMENT`, and `SET`, and SQL text of `sqlText`.
 *
 * It takes the values that a parameter takes without a type.
 * A string, a `Date`, and a `Uint8Array` become a quoted literal, which PostgreSQL types by its place as it types a parameter; a number and a bigint become their digits, a Boolean `TRUE` or `FALSE`, and `null` `NULL`.
 * In place of a value of the statement, PostgreSQL reads the literal of a string as the value of a parameter of that string, whatever its characters, so it is safe for a value of a user there.
 * It is not safe inside a quoted string, a dollar-quoted string, or a comment of the template, which a value can end.
 * It rejects a number that is not finite and an integer number beyond the safe integers, which takes a bigint, and a string with a NUL character.
 * A negative number starts with its minus, so put a number in parentheses in an expression, such as `(${literal(delta)})::numeric`.
 *
 * Where PostgreSQL takes a parameter, interpolate the value itself instead.
 */
export function literal(value: UntypedValue): SqlFragment {
  return new SqlFragment([formatLiteral(value)])
}

/** Returns the SQL literal of `value`, rejecting a value that has none. */
function formatLiteral(value: UntypedValue): string {
  switch (typeof value) {
    case "string":
      return quoteLiteral(value)
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError(`literal() takes a finite number, not ${value}`)
      }
      // Every number from 2^53 on is an integer whose digits may differ from those that the code wrote.
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
        throw new TypeError(
          `literal() takes an integer beyond the safe integers as a bigint, not as the number ${value}, which may have lost its digits`,
        )
      }
      // A number is not quoted, since places such as `RESTART WITH` and `INCREMENT BY` take only a numeric constant, and not in parentheses, which they reject too.
      return String(value)
    case "bigint":
      return String(value)
    case "boolean":
      return value ? "TRUE" : "FALSE"
    case "object":
      if (value === null) {
        return "NULL"
      }
      if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
          throw new TypeError("literal() takes no invalid Date")
        }
        return quoteLiteral(value.toISOString())
      }
      if (value instanceof Uint8Array) {
        return quoteLiteral(encodeBytea(value))
      }
  }
  if (value === undefined) {
    throw new TypeError("literal() takes no undefined; use null for NULL")
  }
  throw new TypeError(
    `literal() takes a string, a number, a bigint, a boolean, null, a Date, or a Uint8Array, not ${describeRejectedValue(value)}; pass JSON as its text with a cast in the statement`,
  )
}

/**
 * Quotes `text` as a string literal, as `quote_literal` of PostgreSQL does.
 *
 * It doubles quotes, and writes a text with a backslash as an escape string with its backslashes doubled, so that the literal keeps its value whatever `standard_conforming_strings` is.
 * It rejects a NUL character, which PostgreSQL takes neither in text nor in a statement.
 */
function quoteLiteral(text: string): string {
  if (text.includes("\0")) {
    throw new TypeError("literal() takes no string with a NUL character")
  }
  const quoted = `'${text.replaceAll("'", "''")}'`
  return text.includes("\\") ? `E${quoted.replaceAll("\\", "\\\\")}` : quoted
}

/**
 * Creates a SQL fragment of `text` as it is, without quoting or checking it, such as of a type with its modifiers or of a comment that code computes.
 *
 * Never pass it input of a user, or text that contains such input: it runs as SQL.
 * Interpolate a value as a parameter or with `literal`, a name with `identifier`, and a keyword chosen among a few as a fragment of `sql`, such as `` descending ? sql`DESC` : sql`ASC` ``, whenever one fits.
 */
export function unsafeSql(text: string): SqlFragment {
  if (typeof text !== "string") {
    throw new TypeError("unsafeSql() takes SQL text as a string")
  }
  return new SqlFragment([text])
}

/**
 * Creates a SQL fragment of a parameter that `type` encodes, such as of JSON or of an array, cast to its cast type, such as `$1::jsonb`.
 *
 * The cast omits type parameters, such as `$1::numeric` for `numeric(10,2)`, so that their precision, scale, or length do not constrain the value.
 */
export function param<Output, Input, StoredInput = Input>(
  type: Type<Output, Input, Output, StoredInput>,
  value: NoInfer<Input>,
): SqlFragment {
  if (!isType(type)) {
    throw new TypeError("param() takes a type and the value that it encodes")
  }
  if (value === undefined) {
    rejectUntypedValue(value)
  }
  // Text after a cast could continue its type name, such as a subscript `[1]` after `integer[]`, so the cast is in parentheses.
  return new SqlFragment(
    ["(", `::${type.castType})`],
    [new TypedParameter(type, prepareParameter(value, type))],
  )
}

/** Receives the parameters of a statement in the order of its text as a fragment renders, and returns their placeholders, such as `$1`. */
export interface ParameterBinder {
  /** Adds the parameter of the text representation `value`. */
  bind(value: TextValue): string
  /**
   * Adds the parameter of a fragment of `param`, of the text representation `value`.
   *
   * `key` is the same object wherever a statement repeats the fragment, so that a binder can give its parameter one placeholder: the cast types it the same at every place.
   */
  bindParam(key: object, value: TextValue): string
}

/** Renders `fragment` into SQL text, encoding its parameters and binding them with `binder` in the order of the text. */
export function renderFragment(fragment: SqlFragment, binder: ParameterBinder): string {
  const strings = SqlFragment.getStrings(fragment)
  const values = SqlFragment.getValues(fragment)
  let text = strings[0]!
  for (let index = 0; index < values.length; index++) {
    const value = values[index]
    if (value instanceof SqlFragment) {
      text += renderFragment(value, binder)
    } else if (value instanceof TypedParameter) {
      text += binder.bindParam(value, encodePreparedParameter(value.value, value.type))
    } else {
      text += binder.bind(encodeParameter(value, undefined))
    }
    text += strings[index + 1]!
  }
  return text
}

/**
 * Compiles `fragment` into a statement, numbering its parameters in the order of the text.
 *
 * It binds the parameter of a fragment of `param` once, under one placeholder wherever the statement repeats the fragment, since its cast types it the same at every place; it binds another value at each place, so that PostgreSQL types it by that place.
 */
export function compileFragment(fragment: SqlFragment): SqlStatement {
  const parameters: TextValue[] = []
  // The first `param` is kept apart and the map is created at the second one, so that a statement of one `param` pays nothing for the map.
  let firstKey: object | undefined
  let firstPlaceholder = ""
  let placeholders: Map<object, string> | undefined
  const text = renderFragment(fragment, {
    bind: value => bindParameter(parameters, value),
    bindParam(key, value) {
      if (key === firstKey) {
        return firstPlaceholder
      }
      if (firstKey === undefined) {
        firstKey = key
        firstPlaceholder = bindParameter(parameters, value)
        return firstPlaceholder
      }
      placeholders ??= new Map()
      let placeholder = placeholders.get(key)
      if (placeholder === undefined) {
        placeholder = bindParameter(parameters, value)
        placeholders.set(key, placeholder)
      }
      return placeholder
    },
  })
  return createStatement(text, parameters)
}

/** Binder of SQL text, which rejects every parameter, since such text runs without them, such as a script of several statements. */
const textBinder: ParameterBinder = {
  bind: rejectTextParameter,
  bindParam: rejectTextParameter,
}

function rejectTextParameter(): never {
  throw new Error(
    "SQL text has no parameters, also in nested fragments: write a value without a type into it with literal()",
  )
}
