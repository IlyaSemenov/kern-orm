import { isSqlFragment } from "kern-db/builder"

import type { ExpressionNode, ParamNode } from "../ast/nodes"
import { castComparedNode, isOperandSource, toValueNode } from "../expression/expression"
import type { HasEquality } from "../expression/operators/equality"
import { hasEquality, isEqualityCompatible } from "../expression/operators/equality"
import { isColumnValues } from "../expression/predicates"
import type { ThroughRefs } from "../query/column-refs"
import type { EmptyRecord } from "../query/state"
import type {
  AnyRowSource,
  ColumnOperators,
  ContainsKey,
  KeyColumns,
  KeyOf,
  ReadableColumns,
} from "../table/table"
import {
  containsKey,
  findColumn,
  findScopedKeyDependency,
  isColumnOrComputedKey,
} from "../table/table"
import { formatKey } from "../table/unique-key"
import type { ColumnTypesOf, TypeInput } from "../type/type"
import { haveOneSqlType } from "../type/type-name"
import type { KnownOptions } from "../utils/options"
import { rejectUnknownOptions } from "../utils/options"

import type { Tables } from "./schema"

declare const sourceTable: unique symbol
declare const sourceKey: unique symbol

/** Runtime mark of the declarations of `many` and `one`. */
const declarationBrand = Symbol("kern-orm.relation")

/** Kind of a relation: `many` related records, or `one` related record at most. */
export type RelationKind = "many" | "one"

/** Relation of a table of a schema to the records of table `Target`, which has key `TargetKey` in the schema, through the table of `Through`, or directly for `undefined`. */
export interface Relation<
  Kind extends RelationKind = RelationKind,
  Target extends AnyRowSource = AnyRowSource,
  TargetKey extends string = string,
  Required extends boolean = boolean,
  Through extends JoinTable | undefined = JoinTable | undefined,
> {
  readonly kind: Kind
  readonly target: Target
  readonly targetKey: TargetKey
  /** Table that relates the two tables, or `undefined` for a relation that compares their columns directly. */
  readonly through: Through
  /** Whether every record of the table has its related record, so that a query of a relation `one` without a filter rejects without it rather than giving `null`, unless soft delete of `target` may hide it; `false` for a relation `many`. */
  readonly required: Required
}

// Composition includes every table of a part under its key and a table under one key, so the keys of a definition are the same in every schema that has it.
/**
 * Relation of a table of a schema as `$relations` defines it: the columns of its keys, compared by SQL `=` in order.
 *
 * Composition includes a definition as it is, so a relation that several parts include is one definition.
 */
export interface RelationDefinition extends Relation {
  readonly name: string
  /** Key of the source table. */
  readonly key: string
  readonly source: AnyRowSource
  readonly from: readonly string[]
  readonly to: readonly string[]
  /** Constants of the columns of the target. */
  readonly constants: readonly RelationConstant[]
  /** Constants of the columns of the table of `through`, none without it. */
  readonly throughConstants: readonly RelationConstant[]
  /** Key of the target by which a relation `one` finds one record only among those that are not deleted, or `undefined` for any other relation. */
  readonly scopedKey: KeyColumns | undefined
}

/** Constant that a relation compares with the column under `key` of a table, as `where` of its declaration gives it. */
export interface RelationConstant {
  readonly key: string
  /** Parameter of the value that the column equals, with a cast for a composite type, or `undefined` for a column that is `NULL`. */
  readonly value: ExpressionNode | undefined
}

/** Table `T` that relates the records of two tables: its columns `from` equal the columns `from` of the source table, and its columns `to` equal the columns `to` of the target table, in order, in the rows that match `where`. */
export interface JoinTable<T extends AnyRowSource = AnyRowSource> {
  readonly table: T
  readonly from: readonly string[]
  readonly to: readonly string[]
  readonly where: DeclaredConstants | undefined
}

/** Constants of columns of a table by their keys, as `where` of a declaration gives them. */
type DeclaredConstants = Readonly<Record<string, unknown>>

/** Returns the name of relation `name` of the table under key `key` in messages and errors, such as `field.form`. */
export function formatRelationName(key: string, name: string): string {
  return `${key}.${name}`
}

/** Relation `N` of the table under key `K` of a schema, of type `R`, whose records a query selects. */
export interface UsedRelation<
  K extends string = string,
  N extends string = string,
  R extends Relation = Relation,
> {
  readonly key: K
  readonly name: N
  readonly relation: R
}

/** Relations of schema relations `R` that the queries of a `Db` of the schema may select. */
export type UsableRelation<R extends SchemaRelations> = {
  [K in keyof R & string]: {
    [N in keyof R[K] & string]: UsedRelation<K, N, R[K][N]>
  }[keyof R[K] & string]
}[keyof R & string]

/** Relations of the tables of a schema by table key and relation name. */
export type SchemaRelations = { readonly [key: string]: TableRelations }

/** Relations of a table of a schema by relation name. */
export type TableRelations = { readonly [name: string]: Relation }

/**
 * Declaration of a relation by `many` or `one`, which `$relations` of a schema defines for a table of type `Source` with key `From` of the source table, through the table of `Through`, or directly for `undefined`.
 *
 * `Source` and `From` only type the keys of the source table.
 */
export interface RelationDeclaration<
  Kind extends RelationKind,
  Source extends AnyRowSource,
  Target extends AnyRowSource,
  From = unknown,
  Required extends boolean = boolean,
  Through extends JoinTable | undefined = JoinTable | undefined,
> {
  readonly [declarationBrand]: true
  readonly kind: Kind
  readonly target: Target
  readonly from: readonly string[]
  readonly through: Through
  readonly to: readonly string[]
  readonly where: DeclaredConstants | undefined
  readonly required: Required
  // Contravariant, so that a declaration of an unknown source, made outside `$relations`, fits any table.
  readonly [sourceTable]?: (source: Source) => void
  // `$relations` checks it against its table, also where contextual typing gives no source, such as for a relation named `constructor` or declared outside `$relations`.
  readonly [sourceKey]?: From
}

// An error names a union by its alias with the type of the whole table, but lists the members of a type that a conditional type infers, so the keys of columns are inferred.
/** Column key of table `T` whose type has SQL `=`, which a relation can compare. */
type EqualityKey<T extends AnyRowSource> = {
  [K in keyof T["columns"]]: HasEquality<ColumnOperators<T, K>> extends true ? K : never
}[keyof T["columns"]] &
  string extends infer K extends string
  ? K
  : never

/** Key of a relation in table `T`: a column key, or a non-empty list of them for a composite key. */
export type RelationKey<T extends AnyRowSource> =
  EqualityKey<T> extends infer K ? K | readonly [K, ...K[]] : never

/** Key of table `T` with as many columns as key `From`. */
type MatchingKey<T extends AnyRowSource, From> = From extends string
  ? EqualityKey<T>
  : { readonly [I in keyof From]: EqualityKey<T> }

/**
 * Constants that a relation compares with columns of table `T`: a value of a column whose type has SQL `=`, or `null` for `NULL` of a nullable column.
 *
 * It takes no expressions and queries, unlike an object condition of `where` of a query, so that types and `$relations` can tell which columns it fixes.
 */
export type RelationConstants<T extends AnyRowSource> = {
  readonly [K in keyof T["columns"]]?: ColumnConstant<T, K>
}

/** Constant of column `K` of table `T` in `where` of a relation. */
type ColumnConstant<T extends AnyRowSource, K extends keyof T["columns"]> =
  HasEquality<ColumnOperators<T, K>> extends true
    ? TypeInput<T["columns"][K]["type"]>
    : Extract<TypeInput<T["columns"][K]["type"]>, null>

// One type with an optional `through` rather than an overload of `many` for it, since a call that matches no overload reports only the errors of the last one.
/**
 * Keys of a relation `many`: the columns `from` of the source table equal the columns `to` of the target table, in order, or, with `through`, the columns of table `Through` that relates the two tables, and the constants of columns of the target table.
 *
 * `Through` is `never`, and `ThroughTo` is not used, for a relation without `through`; with a table `Through`, the keys must have `through`.
 */
export type ManyRelationKeys<
  Target extends AnyRowSource,
  From,
  Through extends AnyRowSource,
  ThroughTo,
> = {
  readonly from: From
  /** Table that relates the two tables, such as a join table of a many-to-many relation; a record of the target comes once for each of its rows that relates it. */
  readonly through?: ThroughKeys<Through, From, ThroughTo>
  readonly to: MatchingKey<Target, [Through] extends [never] ? From : ThroughTo>
  /** Constants that columns of the target equal, so that the relation has only the records that match them. */
  readonly where?: RelationConstants<Target>
  // A member of its own, since a call infers `Through` from the optional one.
} & ([Through] extends [never] ? unknown : { readonly through: object })

/** Keys of table `Through` that relates two tables: its columns `from` equal the columns `from` of the source table, and its columns `to` equal the columns `to` of the target table, in order. */
export interface ThroughKeys<Through extends AnyRowSource, From, To> {
  readonly table: Through
  readonly from: MatchingKey<Through, From>
  readonly to: To
  /** Constants that the columns of a row of the table must equal for it to relate records, such as the type of the linked object. */
  readonly where?: RelationConstants<Through>
}

/** Keys of a relation `one`: the columns `from` of the source table equal the columns `to` of the target table, in order, the constants of columns of the target table, and whether the relation is required. */
export interface OneRelationKeys<Target extends AnyRowSource, From, To> {
  readonly from: From
  readonly to: To
  /** Constants that columns of the target equal, so that the relation has only the record that matches them. */
  readonly where?: RelationConstants<Target>
  /** Whether every record has its related record, such as by a foreign key on columns `from` that are not nullable, so that a query of the relation without a filter rejects without it rather than giving `null`. */
  readonly required?: boolean
}

// A property `required` of its own type parameter would lose its optionality, such as of `required?: true`, which may be missing at runtime.
// A call infers the types of the other members too, such as of `where`, whose `unknown` here makes an error of a wrong constant list the values that its column takes.
// TypeScript infers `K` from a union of keys as one of its members, so `required` also takes the values of the others.
/** Members of the keys `K` of a relation `one`, one member of the union `AllKeys`, with only `required` typed, so that a call infers `K` with `required` as optional as it is, and reports a wrong key at its own member. */
export type RequiredMember<K, AllKeys> = {
  readonly [P in keyof K]: P extends "required" ? K[P] | RequiredValue<AllKeys> : unknown
}

/** Value of `required` of the keys `K` of a relation `one`, or `never` for keys without it; a union gives the union of the values of its members. */
type RequiredValue<K> = K extends { readonly required?: unknown }
  ? "required" extends keyof K
    ? K["required"]
    : never
  : never

// TypeScript also infers from the branch that an object never takes, while `T` itself as the type of the argument would make errors of wrong keys name `never`.
/** Type that takes any argument, from which a call infers the object type `T` as that of the argument, with every member of a union. */
type InferredFrom<T> = [T] extends [object] ? unknown : T

/** Whether the keys `K` of a relation `one` make it required: only where they set `required` to `true`, and `boolean` where `required` may be `true` or missing, such as `required?: true`. */
type DeclaredRequiredOf<K> = K extends unknown
  ? "required" extends keyof K
    ? K extends { readonly required: infer Required }
      ? IsTrue<Required>
      : IsTrue<K["required" & keyof K] | undefined>
    : false
  : never

/** `true` for `true`, and `false` for other values, such as `false` and `undefined`; a union gives the union of their results. */
type IsTrue<T> = T extends true ? true : false

/** Declarations of `$relations` of a schema of tables `T`: relations by name, for tables by their keys. */
export type RelationDeclarations<T extends Tables> = {
  readonly [K in keyof T]?: {
    readonly [name: string]: RelationDeclaration<
      RelationKind,
      T[K],
      T[keyof T],
      unknown,
      boolean,
      JoinTable<T[keyof T]> | undefined
    >
  }
}

/**
 * Declarations `D` of `$relations` checked by the names they use: relations of the tables of `T` under their keys, and no other keys.
 *
 * Declarations under the names of `D` get their source table from this type even where the index signature of `RelationDeclarations` gives way to a member of `Object`, such as for a relation named `toString`.
 * A relation name must not be a column key of its table or start with `$`, since the references that the callback of `select` gets have both.
 */
export type CheckDeclarations<T extends Tables, D> = {
  readonly [K in keyof D]: [TableKey<T, K>] extends [never]
    ? never
    : undefined extends D[K]
      ? D[K]
      : {
          readonly [N in keyof D[K]]: `${N & (string | number)}` extends ReservedName<
            T[TableKey<T, K>]
          >
            ? never
            : RelationDeclaration<
                RelationKind,
                T[TableKey<T, K>],
                T[keyof T],
                RelationKey<T[TableKey<T, K>]>,
                boolean,
                JoinTable<T[keyof T]> | undefined
              >
        }
}

/** Names that a relation of table `T` cannot have: the keys of its columns and computed columns, and names starting with `$`. */
type ReservedName<T extends AnyRowSource> =
  | `${keyof ReadableColumns<T> & (string | number)}`
  | `$${string}`

/** Key of tables `T` written as key `K`, such as `1` for `"1"`, as object keys are strings at runtime. */
type TableKey<T extends Tables, K> = {
  [P in keyof T]: `${P & (string | number)}` extends `${K & (string | number)}` ? P : never
}[keyof T]

/** Relations that declarations `D` of a schema of tables `T` define, by table key and relation name, as strings like the keys of objects. */
export type DeclaredRelations<T extends Tables, D> = {
  [K in keyof D as K extends number ? `${K}` : K]: {
    // The source is contravariant, so `never` matches a declaration of any source.
    [N in keyof D[K] as N extends number ? `${N}` : N]: D[K][N] extends RelationDeclaration<
      infer Kind,
      never,
      infer Target,
      unknown,
      infer Required,
      infer Through
    >
      ? Relation<Kind, Target, KeyOfTable<T, Target>, Required, Through>
      : never
  }
}

/** Column key of relation key `K`: the key itself, or a column of a composite key. */
type RelationColumn<K> = K extends readonly unknown[] ? K[number] : K

/** Check of key `To` of a relation `one` of keys `K` that rejects it when its columns, together with those that `where` fixes, include no key of table `Target`, as far as the types tell. */
type TargetKeyCheck<Target extends AnyRowSource, To, K> = [
  ContainsKey<Target, RelationColumn<To> | FixedColumnOf<Target, K>>,
] extends [false]
  ? { readonly to: MissingKey<KeyOf<Target["keys"]>> }
  : unknown

/** Type that a key `to` of a relation `one` without a key of its target is checked against, naming the keys of the target. */
interface MissingKey<Keys> {
  readonly "columns to, with those of where, must include a key of the target": Keys
}

// `keyof` of a union has the keys that all its members have, so a union of constants fixes only the columns that each of them does.
// The signature of `encode` of `transformWithNull` does not tell which values it writes as `NULL`, so they count as fixed here; `$relations` checks the key by the written values.
/** Keys of the columns of table `T` that constants `Where` fix to one value: other than a value that may be missing or a `null` written as `NULL`, since a unique index allows several records with `NULL`. */
type FixedColumn<T extends AnyRowSource, Where> = keyof Where extends infer K
  ? K extends keyof Where
    ? [Extract<Where[K], undefined> | (Extract<Where[K], null> & WrittenNull<T, K>)] extends [never]
      ? K
      : never
    : never
  : never

/** `null` where column `K` of table `T` writes it as `NULL`, or `never` where `encodeNull` of `transformWithNull` of its type writes another value. */
type WrittenNull<T extends AnyRowSource, K> = K extends keyof T["columns"]
  ? ColumnTypesOf<T["columns"][K]["type"]>["valueType"]["mapping"] extends {
      nullInput: infer NullInput
    }
    ? null & NullInput
    : null
  : null

/** Keys of the columns of table `T` that `where` of the keys `K` of a relation `one` fixes to one value, none for a `where` that may be missing. */
type FixedColumnOf<T extends AnyRowSource, K> = [K] extends [{ readonly where: infer Where }]
  ? FixedColumn<T, Where>
  : never

// TypeScript can infer `K` from a union of keys as one of its members, so a key that only another member has can pass this check, and only the runtime check of `one` rejects it.
// For a generic argument, this check applies to the constraint of its type, while `UnionCheck` accepts it.
/** Check of the keys `K` of a relation `one` to table `Target` beside `from` and `to`: that `one` takes them, that `where` names columns of the target, and that a relation with `where` is not required. */
type MemberCheck<Target extends AnyRowSource, K> = {
  readonly [P in keyof K]: P extends "from" | "to"
    ? unknown
    : P extends "required"
      ? "where" extends keyof K
        ? true extends K[P]
          ? NotRequiredWithWhere
          : unknown
        : unknown
      : P extends "where"
        ? UnknownColumnCheck<Target, K[P]>
        : OneTakesOnlyFromToWhereAndRequired
}

/** Check of the keys `K` of a relation `one` that rejects a union if any of its members has `where` and may be required. */
type UnionCheck<K> = [RequiredWithWhere<K>] extends [never]
  ? unknown
  : { readonly required: NotRequiredWithWhere }

/** Members of the keys `K` of a relation `one` that may be required and have `where`. */
type RequiredWithWhere<K> = K extends { readonly where?: infer Where }
  ? [Extract<Where, object>] extends [never]
    ? never
    : true extends DeclaredRequiredOf<K>
      ? K
      : never
  : never

/** Check of constants `Where` of a relation `one` that rejects a key other than of a column of table `Target`, which the call would otherwise infer; `undefined` stays for a `where` that may be missing. */
type UnknownColumnCheck<Target extends AnyRowSource, Where> =
  | {
      readonly [K in Exclude<keyof (Where & object), keyof Target["columns"]>]: NotAColumnOfTarget<
        keyof Target["columns"]
      >
    }
  | Extract<Where, undefined>

// An error of a value shows the name of the type rather than its property, so the name tells the reason too.
/** Type that a key that `one` does not take is checked against, naming the keys that it takes. */
interface OneTakesOnlyFromToWhereAndRequired {
  readonly "one takes only from, to, where, and required": never
}

/** Type that `required: true` of a relation `one` with `where` is checked against, naming the reason. */
interface NotRequiredWithWhere {
  readonly "a relation with where cannot be required, since a foreign key does not guarantee its condition": never
}

/** Type that a key of `where` of a relation `one` that is not a column of the target is checked against, naming the columns. */
interface NotAColumnOfTarget<Keys> {
  readonly "keys must be columns of the target": Keys
}

/** Key of table `Target` among tables `T`, as a string like the keys of objects. */
type KeyOfTable<T extends Tables, Target> = {
  [K in keyof T]: [T[K]] extends [Target]
    ? [Target] extends [T[K]]
      ? K extends number
        ? `${K}`
        : K & string
      : never
    : never
}[keyof T]

/** Relations of `R` by table key, with the relations under the same key merged. */
export type MergeRelations<R> = { [K in keyof R]: { [N in keyof R[K]]: R[K][N] } }

/** Relations of the schema that a query starts from, by table key, and the key of the table of the query there. */
export interface SchemaContext<
  R extends SchemaRelations = SchemaRelations,
  K extends string = string,
  Refs = unknown,
> {
  readonly relations: R
  readonly key: K
  /** References that the callbacks of the query receive beside its columns and relations, such as `$through`, or `unknown` for none. */
  readonly refs: Refs
}

/** Schema context of a query whose table has no relations, such as one of `from(table)`. */
export type NoRelations = SchemaContext<EmptyRecord, string>

// Only a numeric key is turned into its string, which costs more to instantiate for every table.
/** Schema context of the queries of the table under key `K` of a schema of relations `R`, whose keys are strings, as object keys are at runtime. */
export type TableContext<R extends SchemaRelations, K> = K extends keyof R
  ? [keyof R[K]] extends [never]
    ? NoRelations
    : SchemaContext<R, K & string>
  : K extends number
    ? TableContext<R, `${K}`>
    : NoRelations

/** Schema context of the queries of a relation to the table under key `K` in a schema of relations `R`: that of the table, with the columns of the table of `Through` in the references when `Through` excludes `undefined`. */
export type RelatedContext<
  R extends SchemaRelations,
  K,
  Through extends JoinTable | undefined,
> = undefined extends Through
  ? TableContext<R, K>
  : ThroughContext<TableContext<R, K>, NonNullable<Through>>

/** Schema context `C` of a table for the queries of a relation that reaches it through the table of `Through`. */
type ThroughContext<C extends SchemaContext, Through extends JoinTable> = SchemaContext<
  C["relations"],
  C["key"],
  ThroughRefs<Through["table"]>
>

/**
 * Declares a relation of a table to any number of records of `target`, for `$relations` of a schema.
 *
 * Without `through`, the columns `to` of the related records equal the columns `from` of the table.
 * With `through`, such as `{ table: membership, from: "userId", to: "groupId" }`, the rows of another table relate the records: its columns `from` equal the columns `from` of the table, and its columns `to` equal the columns `to` of `target`.
 * A query of the relation then has a record of `target` once for each row that relates it.
 * With `where`, such as `{ archivedAt: null }`, the relation has only the records whose columns equal the constants; `where` of `through` chooses the rows of its table in the same way.
 * A composite key lists its columns in arrays of the same length.
 */
export function many<
  Source extends AnyRowSource,
  Target extends AnyRowSource,
  const From extends RelationKey<Source>,
  Through extends AnyRowSource = never,
  const ThroughTo extends RelationKey<Through> = never,
>(
  target: Target,
  keys: ManyRelationKeys<Target, From, Through, ThroughTo>,
  // Without `NoInfer`, the declarations of `$relations` would infer `Through` as any table of the schema for a relation without `through`.
): RelationDeclaration<"many", Source, Target, From, false, NoInfer<DeclaredThrough<Through>>> {
  rejectUnknownOptions("many", keys, manyKeys)
  return declareRelation(
    "many",
    target,
    keys,
    toJoinTable(keys.through) as DeclaredThrough<Through>,
    false,
  )
}

/**
 * Declares a relation of a table to the record of `target` whose columns `to` equal its columns `from`, for `$relations` of a schema.
 *
 * A composite key lists its columns in arrays of the same length.
 * With `where`, such as `{ kind: "closing" }`, the record must also have the constants in its columns.
 * The columns `to`, together with those that `where` compares with a value other than `NULL`, must include a key of `target`, primary or unique, so that they match at most one record.
 * Without the record, a query of the relation gives `null`, and a query of a relation declared with `required: true` rejects unless it filters the record or the target has soft delete.
 * Set `required: true` only where the database guarantees the record, such as by a foreign key on columns `from` that are not nullable; a relation with `where` cannot be required.
 */
export function one<
  Source extends AnyRowSource,
  Target extends AnyRowSource,
  const From extends RelationKey<Source>,
  const To extends MatchingKey<Target, From>,
  const Keys extends object = EmptyRecord,
  AllKeys extends object = Keys,
>(
  target: Target,
  keys: OneRelationKeys<Target, From, To> &
    RequiredMember<Keys, AllKeys> &
    InferredFrom<AllKeys> &
    MemberCheck<Target, Keys> &
    UnionCheck<AllKeys> &
    TargetKeyCheck<Target, To, Keys>,
  // Without `NoInfer`, the declarations of `$relations` would infer `AllKeys` from their own type, whose `required` is `boolean`.
): RelationDeclaration<
  "one",
  Source,
  Target,
  From,
  NoInfer<DeclaredRequiredOf<AllKeys>>,
  undefined
> {
  rejectUnknownOptions("one", keys, oneKeys)
  return declareRelation(
    "one",
    target,
    keys,
    undefined,
    (keys.required === true) as DeclaredRequiredOf<AllKeys>,
  )
}

/** `through` of a declaration of `many` through table `Through`, or `undefined` for `never`, which `many` infers without `through`. */
type DeclaredThrough<Through extends AnyRowSource> = [Through] extends [never]
  ? undefined
  : JoinTable<Through>

const oneKeys = { from: true, to: true, where: true, required: true } satisfies KnownOptions<
  OneRelationKeys<AnyRowSource, unknown, unknown>
>

const manyKeys = { from: true, through: true, to: true, where: true } satisfies KnownOptions<
  ManyRelationKeys<AnyRowSource, unknown, never, never>
>

const throughKeys = { table: true, from: true, to: true, where: true } satisfies KnownOptions<
  ThroughKeys<AnyRowSource, unknown, unknown>
>

function declareRelation<
  Kind extends RelationKind,
  Source extends AnyRowSource,
  Target extends AnyRowSource,
  From,
  Required extends boolean,
  Through extends JoinTable | undefined,
>(
  kind: Kind,
  target: Target,
  keys: DeclaredKeys,
  through: Through,
  required: Required,
): RelationDeclaration<Kind, Source, Target, From, Required, Through> {
  return Object.freeze({
    [declarationBrand]: true as const,
    kind,
    target,
    from: toKeyList(keys.from),
    through,
    to: toKeyList(keys.to),
    where: copyConstants(keys.where),
    required,
  })
}

/** Keys of a declaration as its call gives them, each a column key or a list of them. */
interface DeclaredKeys {
  readonly from: unknown
  readonly to: unknown
  readonly where?: unknown
}

/** `through` of a declaration as its call gives it. */
interface DeclaredJoinTable extends DeclaredKeys {
  readonly table: AnyRowSource
}

/** Lists the keys of `through` of a declaration, which gives a key of one column without an array. */
function toJoinTable(through: DeclaredJoinTable | undefined): JoinTable | undefined {
  if (through === undefined) {
    return undefined
  }
  rejectUnknownOptions("through of many", through, throughKeys)
  return Object.freeze({
    table: through.table,
    from: toKeyList(through.from),
    to: toKeyList(through.to),
    where: copyConstants(through.where),
  })
}

/** Makes a shallow copy of `where` of a declaration, so that replacing a property later does not change the declaration. */
function copyConstants(where: unknown): DeclaredConstants | undefined {
  if (where === undefined) {
    return undefined
  }
  // An expression or a query would read as an object of column values, whose keys are its properties.
  if (isOperandSource(where) || !isColumnValues(where)) {
    throw new TypeError("where of a relation takes an object of constants of columns")
  }
  return Object.freeze({ ...where })
}

function toKeyList(key: unknown): readonly string[] {
  return Object.freeze(Array.isArray(key) ? key.slice() : [key])
}

/**
 * Defines relation `name` of table `source`, declared under its key `key` in a schema, checking its tables and its keys.
 *
 * `findKey` returns the key of a table in the schema, or `undefined` for a table outside it.
 * Each pair of columns of the keys must satisfy `isEqualityCompatible`, the columns `to` of a relation `one`, with those that `where` fixes, must include a key of the target, and a required relation must have no `where` and no columns `from` that are nullable by `isNullable` of their types.
 */
export function defineRelation(
  source: AnyRowSource,
  key: string,
  name: string,
  declaration: unknown,
  findKey: (table: AnyRowSource) => string | undefined,
): RelationDefinition {
  const subject = `Relation "${formatRelationName(key, name)}"`
  if (!isRelationDeclaration(declaration)) {
    throw new TypeError(`${subject} must be declared with many or one`)
  }
  // The references that the callback of `select` gets have the columns and the relations of their table under their names.
  if (name.startsWith("$")) {
    throw new Error(`${subject}: a relation name must not start with "$"`)
  }
  if (isColumnOrComputedKey(source, name)) {
    throw new Error(
      `${subject}: a relation name must differ from the keys of the columns and the computed columns of table "${source.name}"`,
    )
  }
  const { kind, target, from, through, to, where, required } = declaration
  /** Returns the key of `table` in the schema, rejecting a table outside it. */
  const requireKey = (table: AnyRowSource): string => {
    const tableKey = findKey(table)
    if (tableKey === undefined) {
      throw new Error(`${subject} refers to table "${table.name}", which is not part of the schema`)
    }
    return tableKey
  }
  const targetKey = requireKey(target)
  const fromSide: KeySide = { table: source, columns: from, label: '"from"' }
  const toSide: KeySide = { table: target, columns: to, label: '"to"' }
  if (through === undefined) {
    checkKeyPairs(subject, fromSide, toSide)
  } else {
    const { table } = through
    requireKey(table)
    checkKeyPairs(subject, fromSide, {
      table,
      columns: through.from,
      label: '"from" of "through"',
    })
    checkKeyPairs(subject, { table, columns: through.to, label: '"to" of "through"' }, toSide)
  }
  const constants = defineConstants(subject, target, where)
  if (required) {
    if (where !== undefined) {
      throw new Error(
        `${subject} cannot be required: a foreign key does not guarantee the condition of its "where"`,
      )
    }
    for (const column of from) {
      // A `NULL` key matches no record, so a record with it has no related record.
      if (findColumn(source, column)!.type.isNullable) {
        throw new Error(
          `${subject} cannot be required: column "${column}" of table "${source.name}" is nullable`,
        )
      }
    }
  }
  let scopedKey: KeyColumns | undefined
  if (kind === "one") {
    const fixed = [...to, ...listFixedColumns(constants)]
    if (!containsKey(target, fixed)) {
      throw new Error(
        `${subject}: columns "to", with those that "where" compares with a value other than NULL, must include a key of table "${target.name}", primary or unique`,
      )
    }
    scopedKey = findScopedKeyDependency(target, fixed)
    if (required && scopedKey !== undefined) {
      throw new Error(
        `${subject} cannot be required: key ${formatKey(scopedKey)} of table "${target.name}" is unique only among the records that are not deleted, and a foreign key cannot reference its partial index`,
      )
    }
  }
  return Object.freeze({
    kind,
    name,
    key,
    source,
    target,
    targetKey,
    from,
    through,
    to,
    constants,
    throughConstants:
      through === undefined ? noConstants : defineConstants(subject, through.table, through.where),
    required,
    scopedKey,
  })
}

/** Constants of a relation without `where`. */
const noConstants: readonly RelationConstant[] = /* @__PURE__ */ Object.freeze([])

/**
 * Defines the constants of columns of `table` that `where` of a relation gives; errors start with `subject`.
 *
 * It rejects a key that is not a column, `undefined`, an expression, a query, and a value other than `NULL` of a column whose type has no SQL `=`.
 * The relation compares it by SQL `=` rather than by `eq` of the type, which a custom type can replace, so that it fixes the column to one value; see `contributing/decisions/schemas/conditions-of-relations.md`.
 */
function defineConstants(
  subject: string,
  table: AnyRowSource,
  where: DeclaredConstants | undefined,
): readonly RelationConstant[] {
  if (where === undefined) {
    return noConstants
  }
  const constants: RelationConstant[] = []
  for (const key of Object.keys(where)) {
    const column = findColumn(table, key)
    if (!column) {
      throw new Error(`${subject}: unknown column "${key}" of table "${table.name}" in "where"`)
    }
    const value = where[key]
    if (value === undefined || isOperandSource(value) || isSqlFragment(value)) {
      throw new TypeError(
        `${subject}: "where" takes a constant or null for column "${key}" of table "${table.name}", not ${value === undefined ? "undefined" : "an expression or a query"}`,
      )
    }
    // A type of `transformWithNull` can write another value as `NULL`, and `null` as another value.
    const node = toValueNode(value, column.type) as ParamNode
    const isNull = node.value === null
    if (!isNull && !hasEquality(column.type)) {
      throw new Error(
        `${subject}: "where" cannot compare column "${key}" (${column.type.sqlType}) of table "${table.name}" with a value by SQL =`,
      )
    }
    constants.push(
      Object.freeze({ key, value: isNull ? undefined : castComparedNode(node, column.type) }),
    )
  }
  return Object.freeze(constants)
}

/** Lists the keys of the columns that `constants` fix to one value: other than `NULL`, which several records can have in the columns of a unique key. */
function listFixedColumns(constants: readonly RelationConstant[]): string[] {
  const keys: string[] = []
  for (const { key, value } of constants) {
    if (value !== undefined) {
      keys.push(key)
    }
  }
  return keys
}

/** Columns `columns` of `table` that a relation compares with those of another table, which errors name as `label`. */
interface KeySide {
  readonly table: AnyRowSource
  readonly columns: readonly string[]
  readonly label: string
}

/** Checks that the columns of `left` and `right` are own columns of their tables, as many on each side, at least one, whose pairs in order satisfy `isEqualityCompatible`; errors start with `subject`. */
function checkKeyPairs(subject: string, left: KeySide, right: KeySide): void {
  if (left.columns.length === 0 || left.columns.length !== right.columns.length) {
    throw new Error(
      `${subject} must list as many columns in ${right.label} as in ${left.label}, at least one`,
    )
  }
  const requireType = ({ table, columns }: KeySide, index: number) => {
    const column = findColumn(table, columns[index]!)
    if (!column) {
      throw new Error(`${subject}: unknown column "${columns[index]}" of table "${table.name}"`)
    }
    return column.type
  }
  for (let index = 0; index < left.columns.length; index++) {
    const leftType = requireType(left, index)
    const rightType = requireType(right, index)
    if (!isEqualityCompatible(leftType, rightType)) {
      const hint =
        leftType.castType === rightType.castType && !haveOneSqlType(leftType, rightType)
          ? "; an enum named without a PostgreSQL schema and a type of defineType may be in different schemas, so give both columns one type"
          : ""
      throw new Error(
        `${subject} cannot compare column "${left.columns[index]}" (${leftType.sqlType}) of table "${left.table.name}" with column "${right.columns[index]}" (${rightType.sqlType}) of table "${right.table.name}" by SQL =${hint}`,
      )
    }
  }
}

/** Relation definitions of a schema being composed, by table key and relation name. */
export type RelationMap = Map<string, Map<string, RelationDefinition>>

/** Adds `definition` of relation `name` of the table under `key` to `relations`, rejecting another definition of the relation there. */
export function addRelation(
  relations: RelationMap,
  key: string,
  name: string,
  definition: RelationDefinition,
): void {
  let named = relations.get(key)
  if (named === undefined) {
    named = new Map()
    relations.set(key, named)
  }
  const existing = named.get(name)
  if (existing !== undefined && existing !== definition) {
    throw new Error(`Relation "${formatRelationName(key, name)}" has two different definitions`)
  }
  named.set(name, definition)
}

/** Adds the relation definitions of a schema to `relations`, rejecting another definition of a relation there. */
export function addRelations(relations: RelationMap, added: SchemaRelations): void {
  for (const key of Object.keys(added)) {
    const named = added[key]!
    for (const name of Object.keys(named)) {
      addRelation(relations, key, name, named[name] as RelationDefinition)
    }
  }
}

/** Collects the relation definitions of a schema, which a `Db` of the schema accepts in its queries. */
export function collectDefinitions(relations: SchemaRelations): Set<RelationDefinition> {
  const definitions = new Set<RelationDefinition>()
  for (const key of Object.keys(relations)) {
    const named = relations[key]!
    for (const name of Object.keys(named)) {
      definitions.add(named[name] as RelationDefinition)
    }
  }
  return definitions
}

/** Creates frozen relations of a schema from `relations`; objects without a prototype keep any key, such as `__proto__`, an own property. */
export function freezeRelations(relations: RelationMap): SchemaRelations {
  const result: Record<string, TableRelations> = Object.create(null)
  for (const [key, named] of relations) {
    const table: Record<string, Relation> = Object.create(null)
    for (const [name, definition] of named) {
      table[name] = definition
    }
    result[key] = Object.freeze(table)
  }
  return Object.freeze(result)
}

function isRelationDeclaration(
  value: unknown,
): value is RelationDeclaration<RelationKind, AnyRowSource, AnyRowSource> {
  return typeof value === "object" && value !== null && declarationBrand in value
}
