import type { DerivableType, NullTransform, TypeOptions, TypeTransform } from "kern-db"
import { defineType as defineDbType } from "kern-db"
import type {
  AcceptedNull,
  AcceptedValues,
  AnyDerivableType,
  MappedResult,
  MappedType,
  ParameterMapping,
  typeValues,
} from "kern-db/builder"
import { isType as isDbType } from "kern-db/builder"

import type { AnyExpression, Expression } from "../expression/expression"
import { getType, toExpression, toNode } from "../expression/expression"
import type { Operand } from "../expression/operators/comparison"
import type {
  MergeOperators,
  NoOperators,
  OperatorDefinitions,
} from "../expression/operators/definitions"
import type { EqualityOperators } from "../expression/operators/equality"
import { isGenericOperator } from "../expression/operators/generic"
import type { TransformedOperators } from "../expression/operators/json"
import type {
  AssignmentQuery,
  AssignmentValue,
  ColumnDefault,
  NullablePrimaryKey,
} from "../table/column"
import { checkDefault, Column, noColumnAttributes } from "../table/column"

import type { ComputedInput, ComputedMapping, ComputedOutput } from "./computed-value"

/** Runtime mark of types, which tells them apart from columns, types of kern-db without operators, and other objects. */
const typeBrand = Symbol("kern-orm.type")

/**
 * SQL type: a PostgreSQL type, the JavaScript representation of its values, and the operators of its expressions.
 *
 * A type is a type of kern-db, shared by columns, parameters, and SQL expressions, so the same value is encoded and decoded identically everywhere.
 * In a table, a type is a column; `columnName`, `primaryKey`, `unique`, `hasDefault`, `default`, and `defaultOnUpdate` create a column of the type with these attributes.
 * A type with PostgreSQL type parameters, such as the length of `varchar(255)`, has `with`.
 */
export type Type<
  Output,
  Input = Output,
  Operators extends OperatorDefinitions = NoOperators,
  Parameters extends unknown[] | undefined = undefined,
  Mapping = undefined,
> = BaseType<Output, Input, Operators, Parameters, Mapping> &
  (Parameters extends unknown[]
    ? TypeWithParameters<Output, Input, Operators, Parameters, Mapping>
    : unknown)

/** Key of the inferred types of a column, its operands and its aggregates, for types only. */
declare const columnTypes: unique symbol

// Consumer declarations of generic selections can name this alias but not the symbol in a direct indexed access.
/** Types that a column of type `T` gives its expressions, operands and aggregates. */
export type ColumnTypesOf<T extends { readonly [columnTypes]: unknown }> = T[typeof columnTypes]

/** A type whose input and output can still be changed by a value conversion. */
export interface UnmappedType {
  readonly [columnTypes]: { mapping: undefined }
}

/** Members of every type; see `Type`. */
export interface BaseType<
  Output,
  Input,
  Operators extends OperatorDefinitions,
  Parameters extends unknown[] | undefined,
  Mapping = undefined,
> {
  readonly [typeBrand]: true
  // The members of `Type` of kern-db, declared here rather than inherited, which would cost instantiations for each type derived in user code.
  /** Value types for type inference; absent at runtime. */
  readonly [typeValues]: { output: Output; input: Input }
  /** Inferred types of a column, its operands and its aggregates, absent at runtime. */
  readonly [columnTypes]: {
    mapping: Mapping
    expression: Expression<Output, Operators, Input, Mapping>
    storage: NoInfer<StorageValue<Mapping, Input>>
    aggregate: {
      output: NoInfer<Output | DecodedNull<Mapping>>
      input: Input
      operators: Operators
      mapping: WithSqlNullability<Mapping, unknown>
    }
    // Kept here rather than computed by the methods, so that a query of a table of a type parameter reads it from the constraint.
    /** Types of an aggregate, such as `sum`, that computes a value from those of the column rather than returns one of them. */
    computed: {
      output: NoInfer<ComputedOutput<Output, Mapping, null>>
      input: ComputedInput<Output, Input, Mapping>
      operators: Operators
      mapping: ComputedMapping<Mapping, null>
    }
    valueType: { input: Input; operators: Operators; mapping: Mapping }
    nullInput: Mapping extends { nullInput: infer N }
      ? Operators extends { eq: EqualityOperators["eq"] }
        ? AcceptedNull<Input>
        : "eq" extends keyof Operators
          ? never
          : N
      : AcceptedNull<Input>
    operand: NoInfer<Operand<Output, Input, Mapping>>
    assignment: AssignmentValue<Output, Input, Mapping>
    assignmentQuery: NoInfer<AssignmentQuery<Output, Input, Mapping>>
  }
  /** SQL type name used in DDL, such as `numeric` or `vector(1536)`. */
  readonly sqlType: string
  /**
   * SQL type name that `param` casts its parameters to, such as `numeric` for `numeric(10,2)`.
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
  /** Optional final conversions for non-null parameters and JavaScript null, shared with kern-db. */
  readonly parameterMapping?: ParameterMapping<NonNullable<Input>, StorageValue<Mapping, Input>>
  /** Converts a non-null value to its PostgreSQL text representation; it does not read `this`. */
  readonly encode: (value: NonNullable<StorageValue<Mapping, Input>>) => string
  /** Converts a non-null PostgreSQL text representation to a value; it does not read `this`. */
  readonly decode: (
    text: string,
  ) => Mapping extends { nonNull: infer V extends Output } ? V : Exclude<Output, null>
  /**
   * Optional function that maps the SQL of a value to the SQL expression whose result `decode` reads, such as `extract(epoch from "run_at")` for `"run_at"`; it does not read `this`.
   *
   * Queries apply this expression to each result field of this type.
   */
  readonly read: ((value: string) => string) | undefined
  /** Optional function that returns the value that a result has for `NULL` instead of `null`, such as `undefined`; it does not read `this`. */
  readonly decodeNull: (() => DecodedNull<Mapping>) | undefined
  /** Operators of expressions of this type, in addition to `isNull` and `isNotNull` or replacing either. */
  readonly operators: Operators
  /**
   * Creates a type whose expressions also have `operators`.
   *
   * An operator replaces a base or previously added operator with the same name.
   * An operator defined as a function receives expressions of this type, as typed, even on the types derived from the created one, so that its arguments keep the encoding of this type.
   * A generic operator from `defineGenericOperator`, such as `lt` of `orderingOperators`, receives the expression with its own type instead.
   * An operator must not be named `then`, which would make expressions thenable.
   */
  withOperators<O extends OperatorDefinitions<Expression<Output, Operators, Input, Mapping>>>(
    // One set rather than a rest parameter of several: TypeScript cannot both type `self` of inline operators and reject spreading an array of unknown length, whose operators the result type would miss.
    // Tried: a rest tuple (misses an array tail), a conditional or intersected rest type, and optional parameters with defaults (both lose `self`); overloads for a fixed count are arbitrary.
    // Sets are combined with spread, `{ ...orderingOperators, ...textOperators }`, or chained calls.
    operators: O,
  ): Type<Output, Input, MergeOperators<Operators, O>, Parameters, Mapping>
  /**
   * Creates a type that accepts PostgreSQL type parameters with `with`.
   *
   * `format` returns the SQL type name with the parameters, such as `vector(1536)` for `1536`.
   */
  withParameters<P extends unknown[]>(
    format: (...parameters: P) => string,
  ): Type<Output, Input, Operators, P, Mapping>
  /**
   * Creates a type with another representation of the values of this type, keeping its SQL type, operators, and nullability.
   *
   * `decode` receives the values that this type decodes from values other than `NULL`, including `undefined` that an earlier decoder returns, and returns a value other than `null`; `encode` returns values that this type encodes; `NULL` stays `null` without them.
   */
  transform<NewOutput extends {} | undefined, NewInput>(
    this: UnmappedType,
    options: TypeTransform<Exclude<Output, null>, NonNullable<Input>, NewOutput, NewInput>,
  ): Type<
    NewOutput | AcceptedNull<Input>,
    NonNullable<NewInput> | AcceptedNull<Input>,
    TransformedOperators<Operators, Exclude<Output, null>>,
    Parameters
  >
  /** Creates a type that decodes the values of this type into another representation, other than `null`, and accepts the values that this type accepts. */
  transform<NewOutput extends {} | undefined>(
    this: UnmappedType,
    options: {
      decode: (value: Exclude<Output, null>) => NewOutput
    },
  ): Type<
    NewOutput | AcceptedNull<Input>,
    Input,
    TransformedOperators<Operators, Exclude<Output, null>>,
    Parameters
  >
  /** Creates a type whose values include `null`, which stands for `NULL`. */
  nullable(this: UnmappedType): Type<Output | null, Input | null, Operators, Parameters>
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
    this: UnmappedType,
    options: C & NullTransform<Exclude<Output, null>, Input, In, C>,
  ): NoInfer<
    Type<
      | MappedResult<C["decode"], Exclude<Output, null>>
      | (null extends Input ? MappedResult<C["decodeNull"], null> : never),
      // A possibly absent encoder must accept the same value as the base; keep the base union intact when all its inputs qualify.
      | ([C] extends [{ encode: unknown }]
          ? NonNullable<In>
          : [NonNullable<Input>] extends [In]
            ? NonNullable<Input>
            : NonNullable<Input> & In)
      | ([C] extends [{ encodeNull: unknown }] ? null : AcceptedNull<Input>),
      Operators,
      Parameters,
      ValueMapping<
        Input,
        MappedResult<C["decode"], Exclude<Output, null>>,
        MappedResult<C["decodeNull"], null>,
        | NonNullInputsEncodingNull<C["encode"]>
        | ([C] extends [{ encodeNull: unknown }] ? never : AcceptedNull<Input>),
        Output
      >
    >
  >
  /**
   * Narrows the values of this type to `T` in TypeScript, such as to a union of strings that a `CHECK` constraint allows, or to the shape of JSON values.
   *
   * The values are not validated at runtime.
   * `T` must be among the values that this type both returns and accepts, and `nullable` keeps `null` apart from it.
   */
  of<T extends AcceptedValues<Exclude<Output, null>, Exclude<Input, null>>>(
    this: UnmappedType,
  ): Type<T | AcceptedNull<Input>, T | AcceptedNull<Input>, Operators, Parameters>
  /** Creates a column of this type with the given physical name. */
  columnName(
    name: string,
  ): Column<Type<Output, Input, Operators, Parameters, Mapping>, undefined, false>
  /** Creates a primary key column of this type; the type must not be nullable. */
  primaryKey(
    this: null extends SqlValue<Mapping, Input>
      ? NullablePrimaryKey
      : Type<Output, Input, Operators, Parameters, Mapping>,
  ): Column<Type<Output, Input, Operators, Parameters, Mapping>, "primaryKey", false>
  /** Creates a column of this type that is a unique key. */
  unique(): Column<Type<Output, Input, Operators, Parameters, Mapping>, "unique", false>
  /** Creates a column of this type that the database gives a value when an insert omits it, such as by `DEFAULT` or an identity, so that inserts may omit it. */
  hasDefault(): Column<Type<Output, Input, Operators, Parameters, Mapping>, undefined, true>
  /**
   * Creates a column of this type with a default of kern-orm, so that inserts may omit it.
   *
   * `value` is a value of this type, an expression of its values, such as a `sql` fragment, or a function that returns one.
   * An insert calls the function for each record that omits the column, each time it runs.
   * The default is inserted as a value of the record, so the database needs no default of its own.
   */
  default(
    value: ColumnDefault<ColumnTypesOf<this>["assignment"]>,
  ): Column<Type<Output, Input, Operators, Parameters, Mapping>, undefined, true>
  /**
   * Creates a column of this type with a default of kern-orm for updates, such as the time of the last change, which an update sets when it sets other columns but not this one.
   *
   * `value` is a value of this type, an expression of its values, such as a `sql` fragment, or a function that returns one.
   * Conflict updates skip this default when the column is part of the conflict key.
   * An update that uses the default calls the function once while building its statement, also when no row matches.
   * An update without values to set, which changes no row, does not set it.
   * Inserts may omit the column only if it also has a default of `hasDefault` or `default`, or is nullable.
   */
  defaultOnUpdate(
    value: ColumnDefault<ColumnTypesOf<this>["assignment"]>,
  ): Column<Type<Output, Input, Operators, Parameters, Mapping>, undefined, false>
}

/** Members of a type with PostgreSQL type parameters; see `Type`. */
export interface TypeWithParameters<
  Output,
  Input,
  Operators extends OperatorDefinitions,
  Parameters extends unknown[],
  Mapping = undefined,
> {
  /** Creates this type with PostgreSQL type parameters, such as `varchar.with(255)` for `varchar(255)`; other changes of the type are kept. */
  with(...parameters: Parameters): Type<Output, Input, Operators, Parameters, Mapping>
}

/** Type of any values, operators, and parameters. */
// oxlint-disable-next-line typescript/no-explicit-any -- any type regardless of its value types, operators, and parameters
export type AnyType = Type<any, any, any, any, any>

/** Any value other than `null`, such as of SQL that is never `NULL`; `undefined` too, which a decoder may return. */
export type NotNull = {} | undefined

/** Input of the codec that encodes a parameter after its final conversion. */
type StorageValue<M, V> = M extends { storage: infer S } ? S : V
/** Expression value before the final conversion, with the nullability of its SQL result. */
export type SqlValue<M, V> = M extends { sqlValue: infer S } ? S : V
/** The same conversions on a derived expression whose result can be SQL NULL when S includes null. */
export type WithSqlNullability<M, S> = M extends { sqlValue: infer Original }
  ? Omit<M, "sqlValue"> & { sqlValue: (Original & NotNull) | AcceptedNull<S> }
  : undefined
/** Decoded result of an expression with SQL value S and the value conversions of M. */
export type DecodedValue<M, T, S> = M extends { nonNull: infer V; null: infer N }
  ? V | (null extends S ? N : never)
  : Exclude<T, null> | AcceptedNull<S>

/** JavaScript result of decoding a SQL NULL. */
export type DecodedNull<M> = M extends { null: infer N } ? N : null

/** Values other than `null` that an encoder `F` may convert to `NULL`: all of them when its result includes `null`, since its signature does not tell which. */
type NonNullInputsEncodingNull<F> = F extends (value: infer I) => infer R
  ? null extends R
    ? NonNullable<I>
    : never
  : never

/** Representations of stored values, decoded results and inputs that can encode SQL NULL. */
export interface ValueMapping<Storage, NonNull, Null, NullInput, BaseOutput = Storage> {
  /** Values accepted by the underlying codec. */
  readonly storage: Storage
  /** Result of the base expression with SQL nullability from its accepted values. */
  readonly sqlValue: (BaseOutput & NotNull) | AcceptedNull<Storage>
  /** Values returned for stored values other than SQL NULL. */
  readonly nonNull: NonNull
  /** Value returned for SQL NULL, including one introduced by a missing scalar row. */
  readonly null: Null
  /** Inputs whose write conversion may return SQL NULL. */
  readonly nullInput: NullInput
}

/** Values that a type decodes. */
export type TypeOutput<T extends AnyType> = T[typeof typeValues]["output"]

/** Values that a type encodes. */
export type TypeInput<T extends AnyType> = T[typeof typeValues]["input"]

/** Operators of the expressions of a type. */
export type TypeOperators<T extends AnyType> = T["operators"]

// An overload of its own, since TypeScript 6 does not take every type for a derivable type of kern-db by its members.
/**
 * Defines a type from `type`, keeping its values and PostgreSQL type parameters, without its operators.
 *
 * Apply `transformWithNull` to the defined type.
 */
export function defineType<
  Output,
  Input,
  O extends OperatorDefinitions,
  Parameters extends unknown[] | undefined,
>(type: Type<Output, Input, O, Parameters>): Type<Output, Input, NoOperators, Parameters>
/**
 * Defines a type from `dbType`, a type of kern-db, such as one defined without kern-orm, keeping its values and PostgreSQL type parameters.
 *
 * Its expressions have only `isNull` and `isNotNull` until `withOperators` adds operators.
 * Apply `transformWithNull` to the defined type so its expressions carry the conversions.
 */
export function defineType<Output, Input, Parameters extends unknown[] | undefined>(
  dbType: DerivableType<Output, Input, Parameters> & Partial<UnmappedType>,
): Type<Output, Input, NoOperators, Parameters>
/**
 * Defines a type whose values are the PostgreSQL text representations as they are.
 *
 * `transform` converts them to other values, such as `number[]` for `vector`.
 */
export function defineType(
  // A type of kern-db has the members of the options, so the options are checked not to be one: a type typed by its contract alone would otherwise give a type of strings.
  options: TypeOptions & { readonly [typeValues]?: NotADerivableType },
): Type<string>
export function defineType(definition: AnyDerivableType | TypeOptions): AnyType {
  const dbType = isDbType(definition)
    ? (definition as AnyDerivableType)
    : defineDbType(definition as TypeOptions)
  if (dbType.parameterMapping || dbType.decodeNull) {
    throw new TypeError(
      "defineType() of kern-orm received a mapped type; call defineType() on the base type before transformWithNull()",
    )
  }
  return createType(dbType, Object.freeze({}))
}

/** Type that the options of `defineType` are checked against when they are a type of kern-db typed without the methods that derive types, naming the reason. */
interface NotADerivableType {
  readonly "defineType takes a type of kern-db typed as a DerivableType, as defineType of kern-db creates it": never
}

/** Tells whether `value` is a type, as opposed to a column, a type of kern-db without operators, or another object. */
export function isType(value: unknown): value is AnyType {
  return typeof value === "object" && value !== null && typeBrand in value
}

/**
 * Describes `value`, which a function that takes a type rejected as not a type, for its error: a type of kern-db, which has no operators, with the hints of `kern-orm/types` and `defineType`.
 *
 * It returns `undefined` for a value that is not a type of kern-db; a type of kern-orm is one too, so the caller rejects only values other than types.
 */
export function describeRejectedDbType(value: unknown): string | undefined {
  return isDbType(value)
    ? "a type of kern-db, which has no operators; take a built-in type from kern-orm/types, or create a type from it with defineType() of kern-orm"
    : undefined
}

/** Checks that `value` is a type of kern-orm, and names the calling function `name` in the error. */
export function checkType(value: unknown, name: string): asserts value is AnyType {
  if (!isType(value)) {
    throw new TypeError(
      `${name}() accepts a type of kern-orm, not ${describeRejectedDbType(value) ?? "a column"}`,
    )
  }
}

// A final database type retains SQL type parameters, but its contract exposes no further conversions.
// oxlint-disable-next-line typescript/no-explicit-any -- runtime code accepts the codecs and parameters of any database type
type DatabaseType = AnyDerivableType | MappedType<any, any, any, any, any>

/** Creates the type of the values of `dbType` whose expressions have `operators`. */
export function createType(dbType: DatabaseType, operators: OperatorDefinitions): AnyType {
  const derive = (derived: DatabaseType) => createType(derived, operators)
  const base = (method: string) => {
    if (!("nullable" in dbType) || dbType.parameterMapping)
      throw new TypeError(`${method}() cannot follow transformWithNull()`)
    return dbType
  }
  const type: AnyType = Object.freeze({
    // The members of the type of kern-db with its brand, by which the database layer takes the type as its own; `encode` and `decode` are the functions of that type, without a call of this type for each value.
    ...dbType,
    [typeBrand]: true,
    operators,
    withOperators(extra: OperatorDefinitions) {
      const merged: OperatorDefinitions = { ...operators }
      for (const name of Object.keys(extra)) {
        // `await` and `Promise.resolve` would call such an operator on any expression.
        if (name === "then") {
          throw new TypeError('Operator "then" is not allowed: it would make expressions thenable')
        }
        const operator = extra[name]!
        // `defineProperty` keeps operator names such as `__proto__` own properties.
        Object.defineProperty(merged, name, {
          value: isGenericOperator(operator)
            ? operator
            : (self: AnyExpression, ...args: unknown[]) =>
                operator(getType(self) === type ? self : toExpression(toNode(self), type), ...args),
          enumerable: true,
        })
      }
      return createType(dbType, Object.freeze(merged))
    },
    // oxlint-disable-next-line typescript/no-explicit-any -- the caller types the values
    transform: (options: TypeTransform<any, any, any, any>) =>
      derive(base("transform").transform(options)),
    withParameters: (format: (...parameters: never[]) => string) =>
      derive(dbType.withParameters(format)),
    ...("with" in dbType && {
      with: (...parameters: never[]) =>
        derive((dbType.with as (...values: never[]) => DatabaseType)(...parameters)),
    }),
    nullable: () => derive(base("nullable").nullable()),
    transformWithNull: (options: NullTransform<unknown, {} | null, unknown, unknown>) =>
      derive(base("transformWithNull").transformWithNull(options)),
    of: () => {
      base("of").of()
      // The narrowed values exist only in TypeScript.
      return type
    },
    columnName: (name: string) => new Column(type, { ...noColumnAttributes, name }),
    primaryKey: () => new Column(type, { ...noColumnAttributes, keyKind: "primaryKey" }),
    unique: () => new Column(type, { ...noColumnAttributes, keyKind: "unique" }),
    hasDefault: () => new Column(type, { ...noColumnAttributes, hasDefault: true }),
    default: (value: unknown) =>
      new Column(type, { ...noColumnAttributes, default: checkDefault(value, "default") }),
    defaultOnUpdate: (value: unknown) =>
      new Column(type, {
        ...noColumnAttributes,
        defaultOnUpdate: checkDefault(value, "defaultOnUpdate"),
      }),
  }) as unknown as AnyType
  return type
}
