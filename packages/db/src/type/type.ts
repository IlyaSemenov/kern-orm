// Types: the contract by which the database layer converts the values of a PostgreSQL type, and the types that `defineType` creates.

import type { SynchronousResult } from "../utils/synchronous"
import { rejectThenable } from "../utils/synchronous"

declare const typeValues: unique symbol
// Exported so that a type of a query builder declares the members of a type without extending `Type`.
export type { typeValues }

/** Runtime mark of types, which tells them apart from other objects with the same members. */
const typeBrand = Symbol("kern-db.type")

/** Internal mark of a composite codec whose encoding runs application writes, retained by derivations and structural copies. */
export const prepareText = Symbol("kern-db.prepareText")

/** Internal mark of a type whose name follows the PostgreSQL schema of a statement, retained by derivations and structural copies; `followsSchema` reads it. */
export const schemaFollowing = /* @__PURE__ */ Symbol("kern-db.schemaFollowing")

/** Internal mark of a composite type, retained by derivations and structural copies; `isComposite` reads it. */
export const compositeMark = /* @__PURE__ */ Symbol("kern-db.composite")

/**
 * Type of PostgreSQL values: the SQL names of the type and the conversion between JavaScript values and their PostgreSQL text representation.
 *
 * `Output` are the values that it returns and `Input` those that it accepts, where a stored `null` stands for `NULL`.
 * `defineType` creates a type, and an object that copies the members of a type is a type too.
 */
export interface Type<
  Output,
  Input = Output,
  Decoded extends Output = Output,
  StoredInput = Input,
> {
  readonly [prepareText]?: boolean
  readonly [schemaFollowing]?: boolean
  readonly [compositeMark]?: boolean
  /** Optional final conversions for non-null parameters and JavaScript null, applied before encoding the stored value. */
  readonly parameterMapping?: ParameterMapping<NonNullable<Input>, StoredInput>
  /** Value types for type inference; absent at runtime. */
  readonly [typeValues]: { output: Output; input: Input }
  /** SQL type name used in DDL, such as `numeric` or `vector(1536)`. */
  readonly sqlType: string
  /**
   * SQL type name that a parameter is cast to, such as `numeric` for `numeric(10,2)`.
   *
   * It omits type parameters, so that their precision, scale, or length do not constrain a parameter.
   */
  readonly castType: string
  /**
   * Optional function that maps the SQL of a value to the SQL of its PostgreSQL text representation as a value of `text`, such as `"label"::text` for `"label"`; it does not read `this`.
   *
   * It takes the SQL of one operand, in parentheses when it is a compound expression, such as `(a + b)`, and the text of `NULL` is `NULL`.
   * The built-in types have it, apart from `timestamptzPortable`, `enum`, and `vector`; a type that `defineType` creates from options does not, since its PostgreSQL type may have a cast to `text` that gives other text.
   */
  readonly castToText: ((value: string) => string) | undefined
  readonly isNullable: boolean
  // A property of a function type rather than a method, whose parameters TypeScript compares bivariantly: a type is not one of more accepted values.
  /** Converts a non-null value to its PostgreSQL text representation; it does not read `this`. */
  readonly encode: (value: NonNullable<StoredInput>) => string
  /** Converts a non-null PostgreSQL text representation to a value; it does not read `this`. */
  readonly decode: (text: string) => Decoded
  /**
   * Optional function that maps the SQL of a value to the SQL expression whose result `decode` reads, such as `extract(epoch from "run_at")` for `"run_at"`; it does not read `this`.
   *
   * Statements returning a value of this type must select it through this expression.
   */
  readonly read: ((value: string) => string) | undefined
  /** Optional function that returns the value that a result has for `NULL` instead of `null`, such as `undefined`; it does not read `this`. */
  readonly decodeNull: (() => unknown) | undefined
}

/** Type of any values. */
// oxlint-disable-next-line typescript/no-explicit-any -- any type regardless of its value types
export type AnyType = Type<any, any>

/** Values that a type returns. */
export type TypeOutput<T extends AnyType> = T[typeof typeValues]["output"]

/** Values that a type accepts. */
export type TypeInput<T extends AnyType> = T[typeof typeValues]["input"]

/**
 * Type that derives other types of its PostgreSQL type, as `defineType` creates it.
 *
 * A type with PostgreSQL type parameters, such as the length of `varchar(255)`, has `with`.
 */
export type DerivableType<
  Output,
  Input = Output,
  Parameters extends unknown[] | undefined = undefined,
> = BaseDerivableType<Output, Input, Parameters> &
  (Parameters extends unknown[] ? DerivableTypeWithParameters<Output, Input, Parameters> : unknown)

/** Members of every derivable type; see `DerivableType`. */
export interface BaseDerivableType<
  Output,
  Input,
  Parameters extends unknown[] | undefined,
> extends Type<Output, Input, Exclude<Output, null>> {
  /**
   * Creates a type that accepts PostgreSQL type parameters with `with`.
   *
   * `format` returns the SQL type name with the parameters, such as `vector(1536)` for `1536`.
   */
  withParameters<P extends unknown[]>(
    format: (...parameters: P) => string,
  ): DerivableType<Output, Input, P>
  // `null` among the values that a type returns stands for `NULL`, so `decode` cannot return it.
  // Nullability is read from the values that it accepts, where `null` is always `NULL`: those that it returns may be `unknown`, which includes `null`, as for JSON values.
  /**
   * Creates a type with another representation of the values of this type, keeping its SQL type and nullability.
   *
   * `decode` receives the values that this type decodes from values other than `NULL`, including `undefined` that an earlier decoder returns, and returns a value other than `null`; `encode` returns values that this type encodes; `NULL` stays `null` without them.
   */
  transform<NewOutput extends {} | undefined, NewInput>(
    options: TypeTransform<Exclude<Output, null>, NonNullable<Input>, NewOutput, NewInput>,
  ): DerivableType<
    NewOutput | AcceptedNull<Input>,
    NonNullable<NewInput> | AcceptedNull<Input>,
    Parameters
  >
  /** Creates a type that decodes the values of this type into another representation, other than `null`, and accepts the values that this type accepts. */
  transform<NewOutput extends {} | undefined>(options: {
    decode: (value: Exclude<Output, null>) => NewOutput
  }): DerivableType<NewOutput | AcceptedNull<Input>, Input, Parameters>
  /** Creates a type whose values include `null`, which stands for `NULL`. */
  nullable(): DerivableType<Output | null, Input | null, Parameters>
  /**
   * Sets the final conversions between application values and SQL values, keeping the SQL nullability of the base type.
   * Each SQL NULL calls `decodeNull` separately.
   * A JavaScript null calls only `encodeNull`, even when `encode` can also produce SQL NULL.
   */
  transformWithNull<
    const C extends {
      decode?: unknown
      decodeNull?: unknown
      encode?: unknown
      encodeNull?: unknown
    },
    In = NonNullable<Input>,
  >(
    options: C & NullTransform<Exclude<Output, null>, Input, In, C>,
  ): NoInfer<
    MappedType<
      | MappedResult<C["decode"], Exclude<Output, null>>
      | (null extends Input ? MappedResult<C["decodeNull"], null> : never),
      // A possibly absent encoder must accept the same value as the base; keep the base union intact when all its inputs qualify.
      | ([C] extends [{ encode: unknown }]
          ? NonNullable<In>
          : [NonNullable<Input>] extends [In]
            ? NonNullable<Input>
            : NonNullable<Input> & In)
      | ([C] extends [{ encodeNull: unknown }] ? null : AcceptedNull<Input>),
      MappedResult<C["decode"], Exclude<Output, null>>,
      Input,
      Parameters
    >
  >
  /**
   * Narrows the values of this type to `T` in TypeScript, such as to a union of strings that a `CHECK` constraint allows, or to the shape of JSON values.
   *
   * The values are not validated at runtime.
   * `T` must be among the values that this type both returns and accepts, and `nullable` keeps `null` apart from it.
   */
  of<T extends AcceptedValues<Exclude<Output, null>, Exclude<Input, null>>>(): DerivableType<
    T | AcceptedNull<Input>,
    T | AcceptedNull<Input>,
    Parameters
  >
}

/** Parameter conversions applied before the base codec binds a value, shared by scalar parameters and array elements. */
export interface ParameterMapping<Input, Storage> {
  /** Converts a non-null input to a base value or, for a nullable type, SQL NULL. */
  readonly encode?: (value: Input) => Storage & ({} | null)
  /** Converts a JavaScript null to a non-null base value. */
  readonly encodeNull?: () => NonNullable<Storage>
}

/** Synchronous conversions between application values and SQL values, with separate callbacks for SQL NULL and JavaScript null. */
export type NullTransform<Base, Storage, In = NonNullable<Storage>, C = unknown> = ParameterMapping<
  In,
  Storage
> & {
  /** Converts the value that the base type decoded from a non-NULL SQL value. */
  decode?: (value: Base) => unknown
  /** Returns the application value of one SQL NULL. */
  decodeNull?: () => unknown
} & ({ decode: {} } | { decodeNull: {} } | { encode: {} } | { encodeNull: {} }) & {
    [K in keyof C]: K extends "decode" | "decodeNull" | "encode" | "encodeNull"
      ? SynchronousResult<MappedResult<C[K], never>>
      : never
  }

/** Result of a conversion, or the base representation when the conversion is absent. */
export type MappedResult<F, Base> = F extends (...args: never[]) => infer R ? R : Base

/** A type with final value conversions that still accepts PostgreSQL type parameters. */
export type MappedType<Output, Input, Read extends Output, Storage, P> = Type<
  Output,
  Input,
  Read,
  Storage
> & {
  /** Creates a type with configurable SQL type parameters, retaining the conversions. */
  withParameters<Args extends unknown[]>(
    format: (...args: Args) => string,
  ): MappedType<Output, Input, Read, Storage, Args>
} & (P extends unknown[]
    ? {
        /** Sets SQL type parameters, retaining the conversions. */
        with(...args: P): MappedType<Output, Input, Read, Storage, P>
      }
    : unknown)

/** Members of a derivable type with PostgreSQL type parameters; see `DerivableType`. */
export interface DerivableTypeWithParameters<Output, Input, Parameters extends unknown[]> {
  /** Creates this type with PostgreSQL type parameters, such as `varchar.with(255)` for `varchar(255)`; other changes of the type are kept. */
  with(...parameters: Parameters): DerivableType<Output, Input, Parameters>
}

/** Derivable type of any values and parameters. */
// oxlint-disable-next-line typescript/no-explicit-any -- any type regardless of its value types and parameters
export type AnyDerivableType = DerivableType<any, any, any>

/**
 * Values that `of` can narrow a type to: those both among the values `O` that it returns and among the values `I` that it accepts, or `UnacceptedValues` when there are none.
 *
 * A narrowed value is also accepted, so its encoder must take it.
 */
// When one of the types contains the other, as the values of every built-in type do, it stands for the intersection, which an error would show as `string | (string & Date)` for `timestamptz`.
export type AcceptedValues<O, I> = [O] extends [I]
  ? O
  : [I] extends [O]
    ? I
    : [O & I] extends [never]
      ? UnacceptedValues
      : O & I

/** `null` when the accepted values `I` include it, also as `unknown`; `never` otherwise. */
export type AcceptedNull<I> = null extends I ? null : never

/** Type that `AcceptedValues` names for a type that accepts none of the values it returns. */
interface UnacceptedValues {
  readonly "of narrows only a type that accepts the values it returns": never
}

/** Conversion between the values of a type and their new representation. */
export interface TypeTransform<Output, Input, NewOutput, NewInput> {
  decode: (value: Output) => NewOutput
  encode: (value: NewInput) => Input
}

/** Type definition. */
export interface TypeOptions {
  /** SQL type name, such as `ltree`; `withParameters` adds type parameters to it, and a name with them requires `castType`. */
  sqlType: string
  /** SQL type name that parameters are cast to when `sqlType` constrains values, such as `bpchar` for `char`, whose length is 1. */
  castType?: string
  /**
   * Whether `sqlType` is a composite type, such as of `CREATE TYPE size AS (width integer, height integer)`, or a domain over one, `false` by default.
   *
   * PostgreSQL cannot compare a value of such a type with a parameter of no declared type, so a query builder casts the parameter to the type.
   */
  composite?: boolean
  /**
   * Returns the SQL expression by which the values of the type are read, from `value`, the SQL of an expression of the type, such as `` value => `extract(epoch from ${value})` `` for a `timestamptz` read as seconds since the epoch, whose text does not depend on `DateStyle`.
   *
   * The type, and the types derived from it, decode the PostgreSQL text representation of the result of the expression rather than of the value.
   * The expression must be `NULL` for `NULL` and for no other value.
   * The function must give the same SQL for the same `value`, and must write `value` once in it, whatever the value: a statement would evaluate a value written twice at both places.
   * `defineType` checks it for a sample value.
   * `value` may be of a wider PostgreSQL type where PostgreSQL computes it in one, such as the `numeric` average of `integer` values.
   */
  read?: (value: string) => string
}

/**
 * Defines a type whose values are the PostgreSQL text representations as they are.
 *
 * `transform` converts them to other values, such as `number[]` for `vector`.
 */
export function defineType(
  // A type has the members of the options, so the options are checked not to be one: it would give a type of strings of its SQL type, without its conversion and nullability.
  options: TypeOptions & { readonly [typeValues]?: NotTypeOptions },
): DerivableType<string> {
  return defineTextType(options, {})
}

/** Defines a type of the built-in PostgreSQL type `sqlType`, whose values `castToText` casts to `text`, by default with the cast of PostgreSQL. */
export function defineBuiltinType(
  sqlType: string,
  castToText: (value: string) => string = value => `${value}::text`,
): DerivableType<string> {
  return defineTextType({ sqlType }, { castToText })
}

/** Members of a type that its options do not give. */
interface TextTypeMembers {
  readonly castToText?: (value: string) => string
  /** Whether a parameter is encoded when it is built, which captures encoders with nested writes. */
  readonly [prepareText]?: boolean
  /** Whether the name of the type follows the PostgreSQL schema of a statement. */
  readonly [schemaFollowing]?: boolean
}

/** Defines the base text codec with `members`. */
export function defineTextType(
  options: TypeOptions,
  members: TextTypeMembers,
): DerivableType<string> {
  if (isType(options)) {
    throw new TypeError("defineType() of kern-db takes options, not a type")
  }
  // Casting a parameter to type parameters would apply their precision, scale, or length to it.
  if (options.castType === undefined && options.sqlType.includes("(")) {
    throw new TypeError(
      `Define the type parameters of "${options.sqlType}" using withParameters(), or set castType`,
    )
  }
  const { read } = options
  if (read !== undefined) {
    // The expression is SQL text, which a statement takes as it is, so a function that returns another value, such as a fragment of `sql`, is rejected here rather than in a statement.
    const text: unknown = typeof read === "function" ? read(valueProbe) : undefined
    // A value written twice would be evaluated twice, such as a volatile expression that a query selects; the check finds the mistake for the probe, not for every value.
    if (typeof text !== "string" || text.split(valueProbe).length !== 2) {
      throw new TypeError(
        `The read option of type "${options.sqlType}" must be a function that returns the SQL text of an expression that refers to its value once`,
      )
    }
  }
  return createType({
    sqlType: options.sqlType,
    castType: options.castType ?? options.sqlType,
    castToText: members.castToText,
    encode: keepText,
    decode: keepText,
    read,
    decodeNull: undefined,
    parameterMapping: undefined,
    [prepareText]: members[prepareText] ?? false,
    [schemaFollowing]: members[schemaFollowing] ?? false,
    [compositeMark]: options.composite ?? false,
    isNullable: false,
  })
}

/** SQL of a value that `defineType` passes to a `read` option to find the value in the expression: a character that SQL text does not contain. */
const valueProbe = "\u0000"

/** Type that the options of `defineType` are checked against when they are a type, naming the reason. */
interface NotTypeOptions {
  readonly "defineType of kern-db takes options, not a type": never
}

/** Tells whether `value` is a type, including an object that copies the members of one. */
export function isType(value: unknown): value is AnyType {
  return typeof value === "object" && value !== null && typeBrand in value
}

/**
 * Tells whether `sqlType` and `castType` of `type` name a type in the PostgreSQL schema of a statement, such as those of `enum("form_status", values)` and of an array of its values.
 *
 * A query builder that compiles a statement for a schema qualifies such a name with it, and writes any other name as it is.
 */
export function followsSchema(type: AnyType): boolean {
  return type[schemaFollowing] === true
}

/**
 * Tells whether `type` is defined as a composite type, by the `composite` option of `defineType`.
 *
 * PostgreSQL compares composite values by the operators of `record`, so it types a parameter without a cast as `record`, whose text it cannot read.
 * A query builder casts a parameter that it compares with a value of such a type; an array of its values needs no cast.
 */
export function isComposite(type: AnyType): boolean {
  return type[compositeMark] === true
}

/**
 * Returns the value that a result has for `NULL` of a value of `type`: `null`, or the value of `decodeNull` of a type that has it.
 *
 * It rejects a thenable that `decodeNull` returns, such as of an async function, which types reject: it would leave a Promise in the result and lose its error.
 */
export function decodeNull(type: AnyType): unknown {
  const decode = type.decodeNull
  if (decode === undefined) {
    return null
  }
  const value = decode()
  rejectThenable(value, decodeNullMessage)
  return value
}

/** Message of the error of a thenable that `decodeNull` of a type returns. */
const decodeNullMessage =
  "transformWithNull() decodeNull must return the value of NULL synchronously"

type TypeState = Omit<AnyType, typeof typeValues>

type FormatSqlType = (...parameters: never[]) => string

/** Resolves the stored value of a parameter, including SQL NULL, before text encoding. */
export function toStoredValue(value: unknown, type: AnyType | undefined): unknown {
  const mapping = type?.parameterMapping
  if (!mapping) return value
  if (value === undefined) throw new TypeError("Query parameter is undefined; use null for NULL")
  let stored: unknown
  if (value === null) {
    // `null` is `NULL` whatever `isNullable` tells, as for a type without conversions.
    if (!mapping.encodeNull) return null
    stored = mapping.encodeNull()
    if (stored == null)
      throw new TypeError("transformWithNull() encodeNull must return a non-null base value")
  } else {
    if (!mapping.encode) return value
    stored = mapping.encode(value)
    if (stored === undefined) throw new TypeError("transformWithNull() encode returned undefined")
  }
  rejectThenable(stored, "transformWithNull() encoders must return synchronously")
  return stored
}

/** Whether encoding an element must capture application writes when building an array parameter. */
export function hasParameterWrites(type: AnyType): boolean {
  return !!(type[prepareText] || type.parameterMapping?.encode || type.parameterMapping?.encodeNull)
}

function createType(
  state: TypeState,
  formatSqlType?: FormatSqlType,
  changes?: Partial<TypeState>,
): AnyDerivableType {
  // A method called on a structural copy uses that copy's codecs; a standalone call uses the original type.
  const getBase = (receiver: unknown) => (isType(receiver) ? receiver : type)
  const getUnmappedBase = (receiver: unknown, method: string) => {
    const base = getBase(receiver)
    if (base.parameterMapping) throw new TypeError(`${method}() cannot follow transformWithNull()`)
    return base
  }
  // The brand and the members are own enumerable properties, so that an object that copies them, with members of its own, is a type.
  const type: AnyDerivableType = Object.freeze({
    [typeBrand]: true,
    sqlType: state.sqlType,
    castType: state.castType,
    castToText: state.castToText,
    isNullable: state.isNullable,
    encode: state.encode,
    decode: state.decode,
    read: state.read,
    decodeNull: state.decodeNull,
    parameterMapping: state.parameterMapping,
    [prepareText]: state[prepareText],
    [schemaFollowing]: state[schemaFollowing],
    [compositeMark]: state[compositeMark],
    ...changes,
    // oxlint-disable-next-line typescript/no-explicit-any -- the caller types the values
    transform({ decode, encode }: Partial<TypeTransform<any, any, any, any>>) {
      const base = getUnmappedBase(this, "transform")
      const { encode: baseEncode, decode: baseDecode } = base
      return createType(base, formatSqlType, {
        encode: encode ? value => baseEncode(encode(value)) : baseEncode,
        decode: text => decode!(baseDecode(text)),
      })
    },
    withParameters(format: FormatSqlType) {
      return createType(getBase(this), format)
    },
    // Type parameters change only the SQL type name, so the other changes of the type are kept.
    ...(formatSqlType && {
      with(...parameters: never[]) {
        return createType(getBase(this), formatSqlType, { sqlType: formatSqlType(...parameters) })
      },
    }),
    nullable() {
      return createType(getUnmappedBase(this, "nullable"), formatSqlType, { isNullable: true })
    },
    transformWithNull(options: NullTransform<unknown, unknown, unknown, unknown>) {
      const base = getUnmappedBase(this, "transformWithNull")
      const { decode, decodeNull, encode, encodeNull } = options ?? {}
      if (
        decode === undefined &&
        decodeNull === undefined &&
        encode === undefined &&
        encodeNull === undefined
      )
        throw new TypeError("transformWithNull() requires decode, decodeNull, encode or encodeNull")
      for (const fn of [decode, decodeNull, encode, encodeNull]) {
        if (fn !== undefined && typeof fn !== "function")
          throw new TypeError("transformWithNull() callbacks must be functions")
      }
      const baseDecode = base.decode
      return createType(base, formatSqlType, {
        decode: decode
          ? text => {
              const value = decode(baseDecode(text))
              rejectThenable(value, "transformWithNull() decode must return synchronously")
              return value
            }
          : baseDecode,
        decodeNull,
        // The presence of the mapping also makes a read-only conversion final.
        parameterMapping: Object.freeze({ encode, encodeNull }),
      })
    },
    of() {
      // The narrowed values exist only in TypeScript.
      return getUnmappedBase(this, "of")
    },
  }) as unknown as AnyDerivableType
  return type
}

/** Encodes and decodes a value that is its PostgreSQL text representation. */
function keepText(text: string): string {
  return text
}
