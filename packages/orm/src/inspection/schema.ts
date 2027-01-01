// Comparison of the tables of a `Db` with the catalog of their PostgreSQL schemas, such as in tests after migrating.

import type { Database } from "kern-db"
import { param } from "kern-db"
import * as t from "kern-db/types"

import { toSchemaPrefix } from "../compiler/postgres/identifier"
import type { AnyDb } from "../execution/db"
import type { RelationDefinition } from "../schema/relation"
import { collectDefinitions, formatRelationName } from "../schema/relation"
import { schemaRelations } from "../schema/schema"
import { getColumnName } from "../table/column"
import type { AnyRowSource, KeyColumns } from "../table/table"
import { findKeyTests } from "../table/table"
import type { KeyTest } from "../table/unique-key"
import { qualifyTypeName } from "../type/type-name"
import { capitalize } from "../utils/capitalize"

/** Mismatch between a `Db` schema and the PostgreSQL schemas of its tables. */
export interface SchemaMismatch {
  /** Key of the object in the `Db` schema, such as `user` for `db.user`. */
  readonly key: string
  /** What does not match, such as a missing column. */
  readonly message: string
  /**
   * Whether it can affect queries that read the table, such as a missing column.
   *
   * It is `false` for a mismatch that affects only writes of the table, such as a `NOT NULL` column that the table does not declare, so that a test of a table that the application only reads can ignore it.
   */
  readonly affectsReads: boolean
}

/** Mismatch without its key. */
type Problem = Omit<SchemaMismatch, "key">

/** Relation of the catalog: a table or a view, with its columns by name. */
interface CatalogRelation {
  /** `relkind` of `pg_class`. */
  readonly kind: string
  readonly columns: Map<string, CatalogColumn>
}

interface CatalogColumn {
  /** OID of the type of the column. */
  readonly typeId: string
  /** `format_type` of the type of the column, with its type modifier. */
  readonly type: string
  /** Whether the column has a not-null constraint, which rejects `NULL` of new rows even when it is `NOT VALID`. */
  readonly rejectsNull: boolean
  /** Whether the column has a valid not-null constraint, so that no existing row holds `NULL`. */
  readonly notNullValidated: boolean
  /** Whether an insert that omits the column gives it a value: a default, an identity, or a generated value. */
  readonly hasDefault: boolean
}

/** Unique index of a table of the catalog. */
interface CatalogIndex {
  readonly name: string
  /** Names of its key columns, without `INCLUDE` columns and expressions. */
  readonly columns: readonly string[]
  readonly hasExpressions: boolean
  /** Its expression as `pg_get_indexdef` gives it, such as `(true)`, when it is its only key column. */
  readonly expression: string | null
  readonly partial: boolean
  /**
   * Tests of its predicate as `formatTest` gives them, or `null` without a predicate or for one that no key can declare.
   *
   * A key declares only tests of `IS NULL` and `IS NOT NULL`, and none of a composite column, whose `IS NOT NULL` is false for a value with a `NULL` field.
   */
  readonly predicateTests: readonly string[] | null
  readonly immediate: boolean
  readonly valid: boolean
}

/** Foreign key of a table of the catalog. */
interface CatalogForeignKey {
  readonly name: string
  readonly target: string
  readonly targetSchema: string
  /** Names of its columns, in the order of `to`. */
  readonly from: readonly string[]
  readonly to: readonly string[]
  /** Whether it is `MATCH FULL`, which rejects a row with a mix of null and non-null key columns. */
  readonly matchFull: boolean
  readonly deferrable: boolean
  readonly validated: boolean
  readonly enforced: boolean
  /** Whether its last pair of columns is a `PERIOD`, which requires the matching rows to cover the referencing period rather than equal it. */
  readonly period: boolean
}

/** SQL type resolved in the catalog. */
interface CatalogType {
  readonly id: string
  /** `format_type` of the type, with its type modifier. */
  readonly name: string
  readonly hasModifier: boolean
}

/** Catalog of the tables of a `Db`. */
interface Catalog {
  /** Catalog of the PostgreSQL schema of each table. */
  readonly schemas: Map<AnyRowSource, SchemaCatalog>
  /** SQL that qualifies the names of the types that follow the PostgreSQL schema of the `Db`, or `undefined` for a `Db` without one. */
  readonly schemaPrefix: string | undefined
  /** Each SQL type of the columns, named as statements name it, or `null` for a type that does not exist. */
  readonly types: Map<string, CatalogType | null>
}

/** Catalog of the tables of a `Db` in one PostgreSQL schema. */
interface SchemaCatalog {
  readonly schemaName: string
  readonly relations: Map<string, CatalogRelation>
  readonly indexes: Map<string, CatalogIndex[]>
  readonly foreignKeys: Map<string, CatalogForeignKey[]>
}

// `to_regtypemod` appeared in PostgreSQL 17.
const minimumServerVersion = 170000

/**
 * Finds the mismatches of the tables of `db` and their PostgreSQL schemas, such as a missing column or a key without a unique index, resolving to an empty array when they match.
 *
 * It reads the catalog in the ambient transaction, such as a test transaction in which migrations have created the tables, and requires PostgreSQL 17 or newer.
 * It checks that each table or view exists with the columns of the table under their physical names and of their types; for a table, also the nullability of each column, a default of each column marked with `hasDefault()`, no other column that every insert must give, a unique index of each key with the predicate that the table declares for it, a unique index of `(true)` of a singleton table, no default of the column of `softDelete`, and a foreign key of each required relation `one` to a table.
 */
export async function findSchemaMismatches(db: AnyDb): Promise<SchemaMismatch[]> {
  const database = db.$database
  const tables = db.$schema.$tables
  const catalog = await readCatalog(database, db.$schemaName, Object.values(tables))
  const mismatches: SchemaMismatch[] = []
  for (const key of Object.keys(tables)) {
    for (const { message, affectsReads } of findTableProblems(tables[key]!, catalog)) {
      mismatches.push({ key, message, affectsReads })
    }
  }
  for (const definition of collectDefinitions(db.$schema[schemaRelations])) {
    const problem = findRelationProblem(definition, catalog)
    if (problem !== undefined) {
      const { message, affectsReads } = problem
      mismatches.push({ key: definition.key, message, affectsReads })
    }
  }
  return mismatches
}

/** Reads the catalog of `tables`, each in the PostgreSQL schema of its declaration, or else in `schemaName`, or in `current_schema()` when that is `undefined`. */
async function readCatalog(
  database: Database,
  schemaName: string | undefined,
  tables: readonly AnyRowSource[],
): Promise<Catalog> {
  const server = await database.query`
    SELECT current_setting('server_version_num')::integer AS version, current_schema() AS schema
  `
    .select({ version: t.integer, schema: t.text.nullable() })
    .take()
  if (server.version < minimumServerVersion) {
    throw new Error(
      `findSchemaMismatches requires PostgreSQL 17 or newer, but the server is ${server.version}`,
    )
  }
  const defaultSchema = schemaName ?? server.schema
  // Not that of `current_schema()`, since a statement without a schema finds a type through the whole search path.
  const schemaPrefix = toSchemaPrefix(schemaName)
  const tablesBySchema = new Map<string, AnyRowSource[]>()
  const sqlTypes = new Set<string>()
  for (const table of tables) {
    const tableSchema = table.schemaName ?? defaultSchema
    if (tableSchema === null) {
      throw new Error(
        "Cannot resolve the PostgreSQL schema: current_schema() is NULL, since no schema of the search path exists",
      )
    }
    addToGroup(tablesBySchema, tableSchema, table)
    for (const column of Object.values(table.columns)) {
      sqlTypes.add(qualifyTypeName(column.type, column.type.sqlType, schemaPrefix))
    }
  }
  const schemas = new Map<AnyRowSource, SchemaCatalog>()
  for (const [name, schemaTables] of tablesBySchema) {
    const catalog = await readSchemaCatalog(database, name, schemaTables)
    for (const table of schemaTables) {
      schemas.set(table, catalog)
    }
  }
  return { schemas, schemaPrefix, types: await resolveTypes(database, [...sqlTypes]) }
}

/** Reads the catalog of `tables` in PostgreSQL schema `schemaName`. */
async function readSchemaCatalog(
  database: Database,
  schemaName: string,
  tables: readonly AnyRowSource[],
): Promise<SchemaCatalog> {
  const names = [...new Set(tables.map(table => table.name))]
  return {
    schemaName,
    relations: await readRelations(database, schemaName, names),
    indexes: await readIndexes(database, schemaName, names),
    foreignKeys: await readForeignKeys(database, schemaName, names),
  }
}

/** Reads the tables and views of `names` in `schemaName` with their columns. */
async function readRelations(
  database: Database,
  schemaName: string,
  names: string[],
): Promise<Map<string, CatalogRelation>> {
  // PostgreSQL 18 sets `attnotnull` also for a `NOT VALID` not-null constraint, which existing rows may break.
  const rows = await database.query`
    SELECT relation.relname::text AS name, relation.relkind::text AS kind,
      attribute.attname::text AS column_name,
      attribute.atttypid::text AS type_id,
      pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) AS type,
      attribute.attnotnull AS rejects_null,
      attribute.attnotnull AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_constraint
        WHERE conrelid = relation.oid AND contype = 'n' AND conkey = ARRAY[attribute.attnum] AND NOT convalidated
      ) AS not_null_validated,
      attribute.atthasdef OR attribute.attidentity <> '' OR attribute.attgenerated <> '' AS has_default
    FROM pg_catalog.pg_class AS relation
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    LEFT JOIN pg_catalog.pg_attribute AS attribute
      ON attribute.attrelid = relation.oid AND attribute.attnum > 0 AND NOT attribute.attisdropped
    WHERE namespace.nspname = ${schemaName} AND relation.relname = ANY(${param(t.array(t.text), names)})
  `.select({
    name: t.text,
    kind: t.text,
    column_name: t.text.nullable(),
    type_id: t.text.nullable(),
    type: t.text.nullable(),
    rejects_null: t.boolean.nullable(),
    not_null_validated: t.boolean.nullable(),
    has_default: t.boolean.nullable(),
  })
  const relations = new Map<string, CatalogRelation>()
  for (const row of rows) {
    let relation = relations.get(row.name)
    if (relation === undefined) {
      relation = { kind: row.kind, columns: new Map() }
      relations.set(row.name, relation)
    }
    // A relation without columns has one row without a column.
    if (row.column_name !== null) {
      relation.columns.set(row.column_name, {
        typeId: row.type_id!,
        type: row.type!,
        rejectsNull: row.rejects_null!,
        notNullValidated: row.not_null_validated!,
        hasDefault: row.has_default!,
      })
    }
  }
  return relations
}

/** Reads the unique indexes of the tables of `names` in `schemaName` by the names of their tables. */
async function readIndexes(
  database: Database,
  schemaName: string,
  names: string[],
): Promise<Map<string, CatalogIndex[]>> {
  // A predicate with as many tests of columns as conjuncts has no other test.
  // It is split only after such a test, since a quoted name may contain ` AND `.
  const rows = await database.query`
    SELECT relation.relname::text AS table_name, index_relation.relname::text AS name,
      ARRAY(
        SELECT attribute.attname::text
        FROM generate_series(0, index.indnkeyatts - 1) AS ordinal
        JOIN pg_catalog.pg_attribute AS attribute
          ON attribute.attrelid = index.indrelid AND attribute.attnum = index.indkey[ordinal]
        ORDER BY ordinal
      ) AS columns,
      index.indexprs IS NOT NULL AS has_expressions,
      CASE WHEN index.indnkeyatts = 1 AND index.indkey[0] = 0
        THEN pg_catalog.pg_get_indexdef(index.indexrelid, 1, true)
      END AS expression,
      index.indpred IS NOT NULL AS is_partial,
      CASE WHEN cardinality(recognized.tests) = cardinality(predicate.conjuncts) THEN recognized.tests END AS predicate_tests,
      index.indimmediate AS is_immediate,
      index.indisvalid AND index.indisready AND index.indislive AS is_valid
    FROM pg_catalog.pg_index AS index
    JOIN pg_catalog.pg_class AS relation ON relation.oid = index.indrelid
    JOIN pg_catalog.pg_class AS index_relation ON index_relation.oid = index.indexrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    CROSS JOIN LATERAL (
      SELECT regexp_split_to_array(pg_catalog.pg_get_expr(index.indpred, index.indrelid, true), '(?<= IS NULL| IS NOT NULL) AND ') AS conjuncts
    ) AS predicate
    CROSS JOIN LATERAL (
      SELECT ARRAY(
        SELECT attribute.attname || test.operator
        FROM pg_catalog.pg_attribute AS attribute
        JOIN pg_catalog.pg_type AS type ON type.oid = pg_catalog.pg_basetype(attribute.atttypid)
        CROSS JOIN (VALUES (' IS NULL'), (' IS NOT NULL')) AS test(operator)
        WHERE attribute.attrelid = index.indrelid AND attribute.attnum > 0 AND NOT attribute.attisdropped
          AND type.typtype <> 'c'
          AND quote_ident(attribute.attname) || test.operator = ANY(predicate.conjuncts)
      ) AS tests
    ) AS recognized
    WHERE index.indisunique AND namespace.nspname = ${schemaName} AND relation.relname = ANY(${param(t.array(t.text), names)})
    ORDER BY index_relation.relname
  `.select({
    table_name: t.text,
    name: t.text,
    columns: t.array(t.text),
    has_expressions: t.boolean,
    expression: t.text.nullable(),
    is_partial: t.boolean,
    predicate_tests: t.array(t.text).nullable(),
    is_immediate: t.boolean,
    is_valid: t.boolean,
  })
  const indexes = new Map<string, CatalogIndex[]>()
  for (const row of rows) {
    addToGroup(indexes, row.table_name, {
      name: row.name,
      columns: row.columns,
      hasExpressions: row.has_expressions,
      expression: row.expression,
      partial: row.is_partial,
      predicateTests: row.predicate_tests,
      immediate: row.is_immediate,
      valid: row.is_valid,
    })
  }
  return indexes
}

/** Reads the foreign keys of the tables of `names` in `schemaName` by the names of their tables. */
async function readForeignKeys(
  database: Database,
  schemaName: string,
  names: string[],
): Promise<Map<string, CatalogForeignKey[]>> {
  // `conenforced` and `conperiod` appeared in PostgreSQL 18, so they are read from the row as JSON, which lacks them before.
  // PostgreSQL also adds a constraint to each partition of a partitioned target, whose parent constraint has the same source table; such constraints are left out, since the record may be in another partition.
  const rows = await database.query`
    SELECT relation.relname::text AS table_name, constraint_.conname::text AS name,
      target.relname::text AS target_name, target_namespace.nspname::text AS target_schema,
      ARRAY(
        SELECT attribute.attname::text
        FROM unnest(constraint_.conkey) WITH ORDINALITY AS key_column(number, ordinal)
        JOIN pg_catalog.pg_attribute AS attribute
          ON attribute.attrelid = constraint_.conrelid AND attribute.attnum = key_column.number
        ORDER BY key_column.ordinal
      ) AS from_columns,
      ARRAY(
        SELECT attribute.attname::text
        FROM unnest(constraint_.confkey) WITH ORDINALITY AS key_column(number, ordinal)
        JOIN pg_catalog.pg_attribute AS attribute
          ON attribute.attrelid = constraint_.confrelid AND attribute.attnum = key_column.number
        ORDER BY key_column.ordinal
      ) AS to_columns,
      constraint_.confmatchtype = 'f' AS is_match_full,
      constraint_.condeferrable AS is_deferrable,
      constraint_.convalidated AS is_validated,
      coalesce((to_jsonb(constraint_) ->> 'conenforced')::boolean, true) AS is_enforced,
      coalesce((to_jsonb(constraint_) ->> 'conperiod')::boolean, false) AS is_period
    FROM pg_catalog.pg_constraint AS constraint_
    JOIN pg_catalog.pg_class AS relation ON relation.oid = constraint_.conrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    JOIN pg_catalog.pg_class AS target ON target.oid = constraint_.confrelid
    JOIN pg_catalog.pg_namespace AS target_namespace ON target_namespace.oid = target.relnamespace
    WHERE constraint_.contype = 'f' AND namespace.nspname = ${schemaName} AND relation.relname = ANY(${param(t.array(t.text), names)})
      AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_constraint AS parent
        WHERE parent.oid = constraint_.conparentid AND parent.conrelid = constraint_.conrelid
      )
    ORDER BY constraint_.conname
  `.select({
    table_name: t.text,
    name: t.text,
    target_name: t.text,
    target_schema: t.text,
    from_columns: t.array(t.text),
    to_columns: t.array(t.text),
    is_match_full: t.boolean,
    is_deferrable: t.boolean,
    is_validated: t.boolean,
    is_enforced: t.boolean,
    is_period: t.boolean,
  })
  const foreignKeys = new Map<string, CatalogForeignKey[]>()
  for (const row of rows) {
    addToGroup(foreignKeys, row.table_name, {
      name: row.name,
      target: row.target_name,
      targetSchema: row.target_schema,
      from: row.from_columns,
      to: row.to_columns,
      matchFull: row.is_match_full,
      deferrable: row.is_deferrable,
      validated: row.is_validated,
      enforced: row.is_enforced,
      period: row.is_period,
    })
  }
  return foreignKeys
}

/**
 * Resolves `sqlTypes`, named as in the casts of queries, those without a schema in the search path of the connection, or to `null` for a type that does not exist.
 *
 * `format_type` gives one text of each type and modifier, qualified when the search path does not find the type, so that aliases, such as `int4` and `integer`, give the same text.
 */
async function resolveTypes(
  database: Database,
  sqlTypes: string[],
): Promise<Map<string, CatalogType | null>> {
  const rows = await database.query`
    SELECT sql_type, to_regtype(sql_type)::oid::text AS id,
      pg_catalog.format_type(to_regtype(sql_type), to_regtypemod(sql_type)) AS name,
      to_regtypemod(sql_type) <> -1 AS has_modifier
    FROM unnest(${param(t.array(t.text), sqlTypes)}) AS sql_type
  `.select({
    sql_type: t.text,
    id: t.text.nullable(),
    name: t.text.nullable(),
    has_modifier: t.boolean.nullable(),
  })
  const types = new Map<string, CatalogType | null>()
  for (const row of rows) {
    types.set(
      row.sql_type,
      row.id === null ? null : { id: row.id, name: row.name!, hasModifier: row.has_modifier! },
    )
  }
  return types
}

/** Returns the problems of `table` in `catalog`, such as a missing column. */
function findTableProblems(table: AnyRowSource, catalog: Catalog): Problem[] {
  const { schemaName, relations, indexes: indexesByTable } = catalog.schemas.get(table)!
  const relation = relations.get(table.name)
  if (relation === undefined) {
    return [
      createProblem(
        `${capitalize(table.kind)} "${table.name}" does not exist in schema "${schemaName}"`,
      ),
    ]
  }
  const isView = isViewKind(relation.kind)
  if (table.kind === "view" && !isView) {
    return [createProblem(`"${table.name}" in schema "${schemaName}" is not a view`)]
  }
  if (!isView && !isTableKind(relation.kind)) {
    return [createProblem(`"${table.name}" in schema "${schemaName}" is not a table or a view`)]
  }
  const problems: Problem[] = []
  const definedNames = new Set<string>()
  for (const key of Object.keys(table.columns)) {
    const column = table.columns[key]!
    const name = getColumnName(column, key)
    definedNames.add(name)
    const subject = formatColumn(key, name)
    const actual = relation.columns.get(name)
    if (actual === undefined) {
      problems.push(createProblem(`${subject} does not exist`))
      continue
    }
    pushDefined(
      problems,
      findTypeProblem(
        subject,
        qualifyTypeName(column.type, column.type.sqlType, catalog.schemaPrefix),
        actual,
        catalog,
      ),
    )
    // The catalog does not tell the nullability of the columns of a view or whether an insert into it gives them values.
    if (isView) {
      continue
    }
    if (column.type.isNullable && actual.rejectsNull) {
      problems.push(
        createWriteProblem(`${subject} is NOT NULL, but the table declares it as nullable`),
      )
    } else if (!column.type.isNullable && !actual.notNullValidated) {
      problems.push(
        createProblem(
          actual.rejectsNull
            ? `${subject} has a NOT VALID not-null constraint, so existing rows may hold NULL, but the table declares it as not nullable`
            : `${subject} is nullable, but the table declares it as not nullable`,
        ),
      )
    }
    // An insert that omits the column could create a deleted record.
    if (key === table.softDelete && actual.hasDefault) {
      problems.push(
        createWriteProblem(
          `${subject} has a default, but the table marks its deleted records with the column`,
        ),
      )
    }
    // A default of another column without `hasDefault()` is not a mismatch, since it breaks no insert or query of the table.
    if (column.attributes.hasDefault && !actual.hasDefault) {
      problems.push(
        createWriteProblem(`${subject} has no default, but the table marks it with hasDefault()`),
      )
    }
  }
  if (isView) {
    return problems
  }
  for (const [name, actual] of relation.columns) {
    if (!definedNames.has(name) && actual.rejectsNull && !actual.hasDefault) {
      problems.push(
        createWriteProblem(
          `Column "${name}" is NOT NULL without a default, so every insert of the table, which does not declare it, fails`,
        ),
      )
    }
  }
  const indexes = indexesByTable.get(table.name) ?? []
  const { primaryKey, unique } = table.keys
  if (primaryKey !== undefined) {
    const problem = findKeyProblem(table, "Primary key", primaryKey, indexes)
    if (problem !== undefined) {
      // PostgreSQL rejects a query that groups by a deferrable primary key and selects other columns, so this problem affects reads too.
      problems.push(createProblem(problem.message))
    }
  }
  for (const key of unique) {
    pushDefined(problems, findKeyProblem(table, "Unique key", key, indexes))
  }
  if (table.singleton) {
    pushDefined(
      problems,
      findArbiterProblem(
        "Singleton table",
        "unique index of (true)",
        indexes.filter(index => index.expression === "(true)"),
        new Set(),
      ),
    )
  }
  return problems
}

/** Returns the problem of the type of column `actual`, declared with `sqlType`, or `undefined` when they match. */
function findTypeProblem(
  subject: string,
  sqlType: string,
  actual: CatalogColumn,
  catalog: Catalog,
): Problem | undefined {
  const expected = catalog.types.get(sqlType) ?? null
  if (expected === null) {
    return createProblem(`${subject} is of type "${sqlType}", which does not exist`)
  }
  if (expected.name === actual.type) {
    return undefined
  }
  const message = `${subject} is of type ${actual.type} rather than ${expected.name}`
  // Type parameters of a column declared with a type that has none, such as the length of `varchar(255)` declared as `varchar`, constrain only the values that the column stores.
  return expected.id === actual.typeId && !expected.hasModifier
    ? createWriteProblem(message)
    : createProblem(message)
}

/**
 * Returns the problem of key `columns` of `table`, or `undefined` when a unique index backs it.
 *
 * The indexes are those that PostgreSQL infers as the arbiters of `ON CONFLICT` of the columns of the key, which `onConflict` and `upsert` build: of the same set of columns, in any order, without expressions, valid, and without a predicate or with one whose tests are all among those that the key declares.
 * One of them must exist, with the declared predicate, and none may be deferrable, since PostgreSQL rejects the insert of a deferrable arbiter.
 */
function findKeyProblem(
  table: AnyRowSource,
  kind: string,
  columns: KeyColumns,
  indexes: readonly CatalogIndex[],
): Problem | undefined {
  const toName = (key: string) => getColumnName(table.columns[key]!, key)
  const names = new Set(columns.map(toName))
  const declaredTests = new Set<string>()
  for (const [key, test] of Object.entries(findKeyTests(table, columns) ?? {})) {
    declaredTests.add(formatTest(toName(key), test))
  }
  // An index may repeat a column, such as `(code, code)`, which PostgreSQL infers for `ON CONFLICT (code)`.
  const matching = indexes.filter(index => {
    const indexColumns = new Set(index.columns)
    return (
      !index.hasExpressions &&
      indexColumns.size === names.size &&
      index.columns.every(name => names.has(name))
    )
  })
  return findArbiterProblem(
    `${kind} (${columns.join(", ")})`,
    "unique index",
    matching,
    declaredTests,
  )
}

/** Returns test `test` of the column named `name` as the catalog query gives it, such as `deleted_at IS NULL`. */
function formatTest(name: string, test: KeyTest): string {
  return `${name} ${test === null ? "IS NULL" : "IS NOT NULL"}`
}

/**
 * Returns the problem of `subject` when the indexes of `matching` cannot serve as its arbiters of `ON CONFLICT`, or `undefined` when they can.
 *
 * `declaredTests` are the tests of the declared predicate as `formatTest` gives them, empty without a predicate.
 */
function findArbiterProblem(
  subject: string,
  description: string,
  matching: readonly CatalogIndex[],
  declaredTests: ReadonlySet<string>,
): Problem | undefined {
  const arbiters = matching.filter(
    index =>
      index.valid &&
      (!index.partial || index.predicateTests?.every(test => declaredTests.has(test))),
  )
  const deferrable = arbiters.find(index => !index.immediate)
  if (deferrable !== undefined) {
    // A deferrable index lets rows repeat only within the transaction that writes them.
    return createWriteProblem(
      `${subject} has deferrable ${description} "${deferrable.name}", which ON CONFLICT rejects as an arbiter`,
    )
  }
  const isDeclared = (index: CatalogIndex) =>
    (index.predicateTests?.length ?? 0) === declaredTests.size
  if (arbiters.some(isDeclared)) {
    return undefined
  }
  if (arbiters.length > 0) {
    // Every arbiter without the declared predicate, or with a part of it, guarantees the key too.
    return createWriteProblem(
      `${subject} has no ${description} of its declared predicate: that of "${arbiters[0]!.name}" differs`,
    )
  }
  if (matching.length === 0) {
    return createProblem(`${subject} has no ${description}`)
  }
  const index = matching[0]!
  const flaws: string[] = []
  if (index.partial) {
    flaws.push(
      declaredTests.size === 0
        ? "partial"
        : index.predicateTests === null
          ? "partial by a predicate that a key cannot declare"
          : "partial by another predicate",
    )
  }
  if (!index.valid) {
    flaws.push("not valid")
  }
  return createProblem(
    `${subject} has no usable ${description}: "${index.name}" is ${flaws.join(" and ")}`,
  )
}

/** Returns the problem of a required relation `one` of `definition` to a table, or `undefined` when a foreign key backs it or the relation is not checked. */
function findRelationProblem(
  definition: RelationDefinition,
  catalog: Catalog,
): Problem | undefined {
  if (definition.kind !== "one" || !definition.required) {
    return undefined
  }
  const { source, target } = definition
  // A missing or another relation of either table is the problem of that table, and a view has no foreign keys.
  for (const table of [source, target]) {
    const relation = catalog.schemas.get(table)!.relations.get(table.name)
    if (relation === undefined || !isTableKind(relation.kind)) {
      return undefined
    }
  }
  const pairs = new Set<string>()
  for (let index = 0; index < definition.from.length; index++) {
    const fromKey = definition.from[index]!
    const toKey = definition.to[index]!
    pairs.add(
      formatPair(
        getColumnName(source.columns[fromKey]!, fromKey),
        getColumnName(target.columns[toKey]!, toKey),
      ),
    )
  }
  // A foreign key can also guarantee the record when it includes extra columns, such as a tenant ID, and the order of its columns does not matter.
  const targetSchema = catalog.schemas.get(target)!.schemaName
  const matching = (catalog.schemas.get(source)!.foreignKeys.get(source.name) ?? []).filter(
    foreignKey =>
      foreignKey.target === target.name &&
      foreignKey.targetSchema === targetSchema &&
      includesPairs(foreignKey, pairs),
  )
  const sourceColumns = catalog.schemas.get(source)!.relations.get(source.name)!.columns
  const subject = `Required relation ${formatRelationName(definition.key, definition.name)}`
  // A deferrable foreign key lets a record be missing only within the transaction that writes it.
  const keysValidAtCommit = matching.filter(
    foreignKey =>
      foreignKey.validated &&
      foreignKey.enforced &&
      !comparesPeriod(foreignKey, pairs) &&
      findSkippingColumns(foreignKey, pairs, sourceColumns).length === 0,
  )
  if (keysValidAtCommit.some(foreignKey => !foreignKey.deferrable)) {
    return undefined
  }
  if (matching.length === 0) {
    return createProblem(`${subject} has no foreign key of its columns`)
  }
  const foreignKey = keysValidAtCommit[0] ?? matching[0]!
  const flaws: string[] = []
  if (foreignKey.deferrable) {
    flaws.push("deferrable")
  }
  if (!foreignKey.validated) {
    flaws.push("not valid")
  }
  if (!foreignKey.enforced) {
    flaws.push("not enforced")
  }
  if (comparesPeriod(foreignKey, pairs)) {
    flaws.push("of a period")
  }
  const skippingColumns = findSkippingColumns(foreignKey, pairs, sourceColumns)
  if (skippingColumns.length > 0) {
    const names = skippingColumns
      .map(name => formatColumnName(findColumnKey(source, name) ?? name, name))
      .join(" or ")
    flaws.push(`not checked when ${names} is NULL`)
  }
  const message = `${subject} has no usable foreign key of its columns: "${foreignKey.name}" is ${flaws.join(" and ")}`
  return keysValidAtCommit.length > 0 ? createWriteProblem(message) : createProblem(message)
}

/** Whether `foreignKey` has every pair of columns of `pairs`, which `formatPair` gives. */
function includesPairs(foreignKey: CatalogForeignKey, pairs: ReadonlySet<string>): boolean {
  const keyPairs = new Set(
    foreignKey.from.map((name, index) => formatPair(name, foreignKey.to[index]!)),
  )
  return pairs.isSubsetOf(keyPairs)
}

/** Whether the `PERIOD` of `foreignKey` is one of `pairs`, so that the relation compares by equality what the foreign key does not. */
function comparesPeriod(foreignKey: CatalogForeignKey, pairs: ReadonlySet<string>): boolean {
  return foreignKey.period && pairs.has(formatPair(foreignKey.from.at(-1)!, foreignKey.to.at(-1)!))
}

/**
 * Returns the names of the columns of `foreignKey` outside `pairs` whose `NULL` makes PostgreSQL skip its check, so that the record of the relation may be missing.
 *
 * The columns of `pairs` are left out, since a required relation declares them as not nullable, which the check of its table compares with the database.
 */
function findSkippingColumns(
  foreignKey: CatalogForeignKey,
  pairs: ReadonlySet<string>,
  columns: ReadonlyMap<string, CatalogColumn>,
): string[] {
  // `MATCH FULL` skips only a row whose columns are all `NULL`, and those of `pairs` are not.
  if (foreignKey.matchFull) {
    return []
  }
  return foreignKey.from.filter(
    (name, index) =>
      !pairs.has(formatPair(name, foreignKey.to[index]!)) && !columns.get(name)!.notNullValidated,
  )
}

/** Creates a problem that can affect reads. */
function createProblem(message: string): Problem {
  return { message, affectsReads: true }
}

/** Creates a problem that affects only writes. */
function createWriteProblem(message: string): Problem {
  return { message, affectsReads: false }
}

/** Returns the subject of a message of the column of `key`, with its physical name when it differs. */
function formatColumn(key: string, name: string): string {
  return `Column ${formatColumnName(key, name)}`
}

/** Returns the key of a column in a message, with its physical name when it differs. */
function formatColumnName(key: string, name: string): string {
  return key === name ? `"${key}"` : `"${key}" (${name})`
}

/** Returns the key of the column of `table` with physical name `name`, or `undefined` when the table does not declare it. */
function findColumnKey(table: AnyRowSource, name: string): string | undefined {
  return Object.keys(table.columns).find(key => getColumnName(table.columns[key]!, key) === name)
}

/** Returns a key of a pair of the names of a source column and a target column; a name cannot contain a NUL character. */
function formatPair(from: string, to: string): string {
  return `${from}\0${to}`
}

/** Whether `relkind` is of a table: ordinary, partitioned, or foreign. */
function isTableKind(kind: string): boolean {
  return kind === "r" || kind === "p" || kind === "f"
}

/** Whether `relkind` is of a view or a materialized view. */
function isViewKind(kind: string): boolean {
  return kind === "v" || kind === "m"
}

function addToGroup<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key)
  if (group === undefined) {
    groups.set(key, [item])
  } else {
    group.push(item)
  }
}

function pushDefined(problems: Problem[], problem: Problem | undefined): void {
  if (problem !== undefined) {
    problems.push(problem)
  }
}
