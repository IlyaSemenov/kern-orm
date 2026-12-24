import type { AcceptedNull } from "kern-db/builder"

import type { AnyExpression, SqlValueSource, UntypedExpression } from "../expression/expression"
import type { ConvertedScalarQuery, RequiredScalarQuery, ScalarQuery } from "../query/operand"
import type { AnyType, ColumnTypesOf, DecodedValue, NotNull, SqlValue } from "../type/type"

/** Kind of a key of a table: its primary key, or a unique key. */
export type KeyKind = "primaryKey" | "unique"

/**
 * Type that `primaryKey()` of a type or a column that accepts `null` is checked against, naming the reason.
 *
 * Without `strictNullChecks`, `null` belongs to every type, so every column looks nullable; the type then names the option instead.
 */
export type NullablePrimaryKey = null extends string ? StrictNullChecksRequired : NullableKeyColumn

/** Type that `NullablePrimaryKey` names for a column whose type is nullable. */
interface NullableKeyColumn {
  readonly "primary key columns must not be nullable": never
}

/** Type that `NullablePrimaryKey` names without `strictNullChecks`. */
interface StrictNullChecksRequired {
  readonly "kern-orm requires strictNullChecks": never
}

/**
 * Attributes that a column adds to its type in a table.
 *
 * `Key` is the kind of the key that the column forms alone, or `undefined` for none.
 */
export interface ColumnAttributes<Key extends KeyKind | undefined = KeyKind | undefined> {
  /** Physical column name, or `undefined` when no name has been assigned. */
  readonly name: string | undefined
  /** Whether `name` comes from a declaration, of a table, a view, or rows, which a declaration of a table or view that reuses the column replaces with a name of its own; calling `columnName()` sets `nameDeclared` to `false` on the returned column. */
  readonly nameDeclared: boolean
  readonly keyKind: Key
  /** Whether the database gives the column a value when an insert omits it, such as by `DEFAULT` or an identity, as `hasDefault` marks it. */
  readonly hasDefault: boolean
  /** Value or expression that kern-orm inserts when an insert omits the column, or a function that returns it for each inserted record, as `default` gives it; `undefined` for none. */
  readonly default: unknown
  /** Value or expression that kern-orm sets when an update of other columns omits the column, or a function that returns it for each statement, as `defaultOnUpdate` gives it; `undefined` for none. */
  readonly defaultOnUpdate: unknown
}

/** Attributes of a column of a type without attributes. */
export const noColumnAttributes: ColumnAttributes<undefined> = /* @__PURE__ */ Object.freeze({
  name: undefined,
  nameDeclared: false,
  keyKind: undefined,
  hasDefault: false,
  default: undefined,
  defaultOnUpdate: undefined,
})

declare const columnDefault: unique symbol

export type { columnDefault }

/**
 * Column of a table: a type with column attributes, forming a key of kind `Key` alone, or no key for `undefined`, which an insert may omit if `Default` is `true`, since it has a default of the database or of kern-orm.
 *
 * A column is not a type, so SQL fragments and parameters reject it; its methods add attributes and return a new column.
 */
export class Column<
  T extends AnyType,
  Key extends KeyKind | undefined = KeyKind | undefined,
  Default extends boolean = boolean,
> {
  /** Whether the column has a default of the database or of kern-orm, so that an insert may omit it; absent at runtime. */
  declare readonly [columnDefault]: Default

  constructor(
    readonly type: T,
    readonly attributes: ColumnAttributes<Key>,
  ) {
    Object.freeze(attributes)
    Object.freeze(this)
  }

  /**
   * Sets the physical name of the column.
   *
   * To keep the physical name of a column of another declaration in a table or view, call it on the reused column, such as `form.columns.id.columnName("id")`; rows of `declareRows` keep the name of a reused column without it.
   */
  columnName(name: string): Column<T, Key, Default> {
    return new Column(this.type, { ...this.attributes, name, nameDeclared: false })
  }

  /** Marks the column as the primary key; the type must not be nullable. */
  primaryKey(
    this: null extends ColumnTypesOf<T>["storage"]
      ? NullablePrimaryKey
      : Column<T, undefined, Default>,
  ): Column<T, "primaryKey", Default> {
    // `NullablePrimaryKey` only names why the types reject the call; `this` is always a column.
    return markKey(this as Column<T, undefined, Default>, "primaryKey")
  }

  /** Marks the column as a unique key. */
  unique(this: Column<T, undefined, Default>): Column<T, "unique", Default> {
    return markKey(this, "unique")
  }

  /** Marks the column as one that the database gives a value when an insert omits it, such as by `DEFAULT` or an identity, so that inserts may omit it. */
  hasDefault(): Column<T, Key, true> {
    return new Column(this.type, { ...this.attributes, hasDefault: true })
  }

  /**
   * Gives the column a default of kern-orm, so that inserts may omit it.
   *
   * `value` is a value of the type of the column, an expression of its values, such as a `sql` fragment, or a function that returns one.
   * An insert calls the function for each record that omits the column, each time it runs.
   * The default is inserted as a value of the record, so the database needs no default of its own.
   */
  default(value: ColumnDefault<ColumnTypesOf<T>["assignment"]>): Column<T, Key, true> {
    return new Column(this.type, { ...this.attributes, default: checkDefault(value, "default") })
  }

  /**
   * Gives the column a default of kern-orm for updates, such as the time of the last change, which an update sets when it sets other columns but not this one.
   *
   * `value` is a value of the type of the column, an expression of its values, such as a `sql` fragment, or a function that returns one.
   * Conflict updates skip this default when the column is part of the conflict key.
   * An update that uses the default calls the function once while building its statement, also when no row matches.
   * An update without values to set, which changes no row, does not set it.
   * Inserts may omit the column only if it also has a default of `hasDefault` or `default`, or is nullable.
   */
  defaultOnUpdate(value: ColumnDefault<ColumnTypesOf<T>["assignment"]>): Column<T, Key, Default> {
    return new Column(this.type, {
      ...this.attributes,
      defaultOnUpdate: checkDefault(value, "defaultOnUpdate"),
    })
  }
}

/**
 * Expression with a type that can be assigned to a column whose values other than `NULL` are `V`, where `Null` is `null` for a nullable column and `never` for another.
 *
 * PostgreSQL assigns the stored value, so the nullability of the expression is checked by its stored values, and its other values by what they decode to.
 */
type AssignmentExpression<V, Null> =
  | (AnyExpression<V | Null> & Partial<SqlValueSource<NotNull | Null>>)
  | (AnyExpression<unknown, unknown, { nonNull: V | null }> & SqlValueSource<NotNull | Null>)

/** Plain value, raw fragment, or typed expression assignable to a column of the given value types. */
export type AssignmentValue<Output, Input, Mapping> =
  | Input
  | UntypedExpression
  | AssignmentExpression<
      Exclude<DecodedValue<Mapping, Output, never>, null>,
      AcceptedNull<SqlValue<Mapping, Input>>
    >

/** Query of one value assignable to a nullable column whose values other than `NULL` are `V`. */
// A query typed as a value of a column that is not nullable has no value in an expression, so `ScalarQuery` does not take it; its values may include `null` that is decoded from another value.
type NullableAssignmentQuery<V> =
  | ScalarQuery<V | null>
  | ConvertedScalarQuery<V>
  | RequiredScalarQuery<V | null>

/**
 * Query of one value assignable to a column of the given value types: for a nullable column, also one that is `NULL` without its row, and for another, only one that requires its row and whose value is never `NULL`.
 *
 * Without its row, the query gives `NULL`, which PostgreSQL rejects for a column that is not nullable.
 */
export type AssignmentQuery<Output, Input, Mapping> =
  null extends SqlValue<Mapping, Input>
    ? NullableAssignmentQuery<DecodedValue<Mapping, Output, never>>
    : RequiredScalarQuery<Output>

/** Default of kern-orm of a column that accepts `Value`, for inserts or updates: a value, such as a plain value or an expression, or a function that returns one each time it applies. */
export type ColumnDefault<Value> = Value | (() => Value)

/** Returns the physical name of `column` under `key`: its name, or the key for a column without one. */
export function getColumnName(column: AnyColumn, key: string): string {
  return column.attributes.name ?? key
}

/** Returns `value` of `method`, `default` or `defaultOnUpdate`, rejecting `undefined`, which gives no default. */
export function checkDefault(value: unknown, method: "default" | "defaultOnUpdate"): unknown {
  if (value === undefined) {
    throw new TypeError(
      method === "default"
        ? "default takes a value or a function that returns it, not undefined; omit default to insert the default of the database"
        : "defaultOnUpdate takes a value or a function that returns it, not undefined; omit defaultOnUpdate to keep the value of a column that an update omits",
    )
  }
  return value
}

/** Creates a column of `column` that forms a key of kind `keyKind` alone, rejecting a column that already forms a key. */
function markKey<T extends AnyType, K extends KeyKind, D extends boolean>(
  column: Column<T, KeyKind | undefined, D>,
  keyKind: K,
): Column<T, K, D> {
  if (column.attributes.keyKind !== undefined) {
    throw new Error(
      `A column marked with ${column.attributes.keyKind}() cannot be marked with ${keyKind}()`,
    )
  }
  return new Column(column.type, { ...column.attributes, keyKind })
}

/** Column of any type. */
// oxlint-disable-next-line typescript/no-explicit-any -- any column regardless of its type
export type AnyColumn = Column<any>

/** Column of a column definition: for a column, a column of its type, key kind, and default flag, and for a type `D`, `Column<D, undefined, false>`. */
export type ToColumn<D extends AnyType | AnyColumn> = D extends AnyColumn
  ? D
  : D extends AnyType
    ? Column<D, undefined, false>
    : never
