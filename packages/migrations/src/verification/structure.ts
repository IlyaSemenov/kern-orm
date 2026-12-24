// Structure of a PostgreSQL schema as its objects with their definitions, which the verification compares before a migration and after its rollback, and `describeStructure` gives for comparing databases.

import type { Database, SqlStatement, TransactionOptions } from "kern-db"

import type { MigrationTarget, MigrationTargetOptions } from "../target"
import { checkTargetArguments, getTargetDatabase, isMigrationTargetDb } from "../target"

/** Letters of the privileges of an ACL item in the order in which PostgreSQL prints them, such as `arwdDxtm` of a table. */
const privilegeLetters = "arwdDxtXUCTcsAm"

/** SQL of the letter of privilege `privilege`, a `privilege_type` of `aclexplode`, as an ACL item prints it. */
function formatPrivilegeLetter(privilege: string): string {
  return `CASE ${privilege} WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a' WHEN 'UPDATE' THEN 'w' WHEN 'DELETE' THEN 'd' WHEN 'TRUNCATE' THEN 'D' WHEN 'REFERENCES' THEN 'x' WHEN 'TRIGGER' THEN 't' WHEN 'EXECUTE' THEN 'X' WHEN 'USAGE' THEN 'U' WHEN 'CREATE' THEN 'C' WHEN 'TEMPORARY' THEN 'T' WHEN 'CONNECT' THEN 'c' WHEN 'SET' THEN 's' WHEN 'ALTER SYSTEM' THEN 'A' WHEN 'MAINTAIN' THEN 'm' ELSE '?' END`
}

/** SQL of how an ACL names role `role`: empty for `PUBLIC`, `OWNER` for a role of the CTE `owners`, and the quoted name of another role. */
function formatAclRole(role: string, owners: string): string {
  return `CASE WHEN ${role} = 0 THEN '' WHEN ${role} IN (SELECT oid FROM ${owners}) THEN 'OWNER' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(${role})) END`
}

/**
 * SQL of the items of ACL `acl` in the order of their bytes, such as `{=X/OWNER,OWNER=X/OWNER}`, so that the same privileges match whatever the order of their grants.
 *
 * It writes each role of the CTE `owners` as `OWNER`, so that databases with different owner roles compare equal.
 * It keeps `NULL`, the default privileges, apart from `{}`, an ACL that grants nothing.
 */
function sortAcl(acl: string, owners = "default_owner"): string {
  return `CASE WHEN ${acl} IS NOT NULL THEN '{' || coalesce((
    SELECT string_agg(item, ',' ORDER BY item COLLATE "C")
    FROM (
      SELECT concat(
        ${formatAclRole("privilege.grantee", owners)}, '=',
        string_agg(privilege.letter || CASE WHEN privilege.is_grantable THEN '*' ELSE '' END, '' ORDER BY strpos('${privilegeLetters}', privilege.letter)),
        '/', ${formatAclRole("privilege.grantor", owners)}
      ) AS item
      FROM (
        SELECT explode.grantee, explode.grantor, explode.is_grantable, ${formatPrivilegeLetter("explode.privilege_type")} AS letter
        FROM pg_catalog.aclexplode(${acl}) AS explode
      ) AS privilege
      GROUP BY privilege.grantee, privilege.grantor
    ) AS items
  ), '') || '}' END`
}

/**
 * SQL of ` GRANT <items>` for ACL `acl` of an object of kind `kind` of `acldefault`, owned by `owner`, or `NULL` for its default privileges, writing the roles of the CTE `owners` as `OWNER`.
 *
 * A grant and its revoke leave an explicit ACL, which matches no grant when its items are those of the default ACL.
 */
function formatGrant(acl: string, kind: string, owner: string, owners = "default_owner"): string {
  const defaultAcl = `pg_catalog.acldefault(${kind}, ${owner})`
  return `' GRANT ' || nullif(${sortAcl(`coalesce(${acl}, ${defaultAcl})`, owners)}, ${sortAcl(defaultAcl, owners)})`
}

/** SQL of ` OWNER <role>` for owner `owner` other than the roles of the CTE `owners`, which own the objects that the migrations create, or `NULL`. */
function formatOwner(owner: string, owners = "default_owner"): string {
  return `CASE WHEN ${owner} NOT IN (SELECT oid FROM ${owners}) THEN ' OWNER ' || pg_catalog.pg_get_userbyid(${owner}) END`
}

/** SQL of the options of `options`, such as of a table, in the order of their bytes, as PostgreSQL keeps them in the order of their last change. */
function sortOptions(options: string): string {
  return `(SELECT string_agg(option, ', ' ORDER BY option COLLATE "C") FROM unnest(${options}) AS option)`
}

/** SQL of a suffix of a line for the mode `mode` of a trigger or a rule that differs from the default `O`. */
function formatFiringMode(mode: string): string {
  return `CASE ${mode} WHEN 'D' THEN ' DISABLED' WHEN 'R' THEN ' ENABLE REPLICA' WHEN 'A' THEN ' ENABLE ALWAYS' END`
}

/**
 * Statement that describes the objects of the schema of `$1`: a row for each with the values of `StructureObject`, in the order of the bytes of the definitions.
 *
 * - It describes what `pg_catalog` gives of tables, columns, constraints, indexes, views, sequences, types, functions, triggers, rules, policies, statistics, and collations, with the owners other than the role of `$2`, and the privileges that differ from the default ones.
 * - When `$3` is true, for comparing databases, it also describes the schema itself, with its owner and privileges, counting pg_database_owner as the role of `$2` when that role owns the database, gives the names of the columns of each relation other than a sequence in their order, and leaves out the versions of collations, which follow the library of the server rather than the schema.
 *   Without it, the rows do not tell the order of columns, since PostgreSQL adds a column only at the end, so that a column that a rollback adds back matches.
 * - It leaves out the objects of extensions, which `createExtension` keeps on rollback, the objects that another object creates with itself, such as the array type of a type and the constructors of a range type, and the `NOT NULL` constraints of PostgreSQL 18, which the definitions of columns show.
 * - It sorts the items of ACLs and options, whose order follows the order of their changes rather than what they grant or set.
 * - Names in definitions, such as of types and functions, depend on the search path, so definitions compare only under one search path.
 */
const describeStatement = `
WITH
  namespace AS (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1),
  default_owner AS (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = $2),
  -- The owners of the schema itself.
  -- For comparing databases, pg_database_owner also counts when the role of $2 owns the database, since PostgreSQL 15 and later create schema public owned by it.
  -- Objects of the schema do not count it, since an object of pg_database_owner, such as a SECURITY DEFINER function, has other privileges than the owner of the database.
  schema_owner AS (
    SELECT oid FROM default_owner
    UNION ALL
    SELECT database_role.oid FROM pg_catalog.pg_roles AS database_role, pg_catalog.pg_database AS db
    WHERE $3::boolean AND database_role.rolname = 'pg_database_owner' AND db.datname = pg_catalog.current_database()
      AND pg_catalog.pg_get_userbyid(db.datdba) = $2
  ),
  relation AS MATERIALIZED (
    SELECT class.* FROM pg_catalog.pg_class AS class
    WHERE class.relnamespace = (SELECT oid FROM namespace)
      AND class.relkind IN ('r', 'p', 'f', 'v', 'm', 'S', 'c')
      AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_depend
        WHERE classid = 'pg_catalog.pg_class'::regclass AND objid = class.oid AND deptype = 'e'
      )
      -- An extension owns the type of its composite type rather than its relation.
      AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_depend
        WHERE classid = 'pg_catalog.pg_type'::regclass AND objid = class.reltype AND deptype = 'e'
      )
  ),
  schema_type AS MATERIALIZED (
    SELECT type.* FROM pg_catalog.pg_type AS type
    WHERE type.typnamespace = (SELECT oid FROM namespace)
      AND type.typtype IN ('b', 'd', 'e', 'r')
      -- The array type of a type follows it.
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_type AS element WHERE element.typarray = type.oid)
      AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_depend
        WHERE classid = 'pg_catalog.pg_type'::regclass AND objid = type.oid AND deptype = 'e'
      )
  )
SELECT object, name, table_name, variant, columns, concat(object, ' ', body) AS definition FROM (
  SELECT
    CASE relation.relkind
      WHEN 'f' THEN 'foreign table'
      WHEN 'v' THEN 'view'
      WHEN 'm' THEN 'materialized view'
      WHEN 'S' THEN 'sequence'
      WHEN 'c' THEN 'type'
      ELSE 'table'
    END AS object,
    relation.relname AS name,
    CASE WHEN relation.relkind = 'S' THEN owner.relname ELSE relation.relname END AS table_name,
    NULL AS variant,
    CASE WHEN $3::boolean AND relation.relkind <> 'S' THEN (
      SELECT coalesce(json_agg(attribute.attname ORDER BY attribute.attnum), '[]')
      FROM pg_catalog.pg_attribute AS attribute
      WHERE attribute.attrelid = relation.oid AND attribute.attnum > 0 AND NOT attribute.attisdropped
    ) END AS columns,
    concat(
      relation.relname,
      CASE WHEN relation.relkind = 'c' THEN ' COMPOSITE' END,
      CASE WHEN relation.relpersistence = 'u' THEN ' UNLOGGED' END,
      CASE WHEN relation.relkind = 'p' THEN ' PARTITION BY ' || pg_catalog.pg_get_partkeydef(relation.oid) END,
      (
        SELECT CASE WHEN relation.relispartition THEN ' PARTITION OF ' ELSE ' INHERITS ' END
          || string_agg(inheritance.inhparent::regclass::text, ', ' ORDER BY inheritance.inhseqno)
        FROM pg_catalog.pg_inherits AS inheritance
        WHERE inheritance.inhrelid = relation.oid
      ),
      CASE WHEN relation.relispartition THEN ' ' || pg_catalog.pg_get_expr(relation.relpartbound, relation.oid) END,
      (
        SELECT concat(' SERVER ', server.srvname, ' OPTIONS (' || ${sortOptions("foreign_table.ftoptions")} || ')')
        FROM pg_catalog.pg_foreign_table AS foreign_table
        JOIN pg_catalog.pg_foreign_server AS server ON server.oid = foreign_table.ftserver
        WHERE foreign_table.ftrelid = relation.oid
      ),
      (
        SELECT concat(
          ' AS ', pg_catalog.format_type(sequence.seqtypid, NULL),
          ' START ', sequence.seqstart, ' INCREMENT ', sequence.seqincrement,
          ' MINVALUE ', sequence.seqmin, ' MAXVALUE ', sequence.seqmax, ' CACHE ', sequence.seqcache,
          CASE WHEN sequence.seqcycle THEN ' CYCLE' END
        )
        FROM pg_catalog.pg_sequence AS sequence
        WHERE sequence.seqrelid = relation.oid
      ),
      ' OWNED BY ' || owner.relname || '.' || owner.attname,
      CASE WHEN relation.relkind IN ('v', 'm') THEN ' ' || ltrim(pg_catalog.pg_get_viewdef(relation.oid)) END,
      ' WITH (' || ${sortOptions("relation.reloptions")} || ')',
      CASE WHEN relation.relrowsecurity THEN ' ROW LEVEL SECURITY' END,
      CASE WHEN relation.relforcerowsecurity THEN ' FORCE ROW LEVEL SECURITY' END,
      CASE WHEN relation.relkind IN ('r', 'p') THEN
        CASE relation.relreplident
          WHEN 'f' THEN ' REPLICA IDENTITY FULL'
          WHEN 'n' THEN ' REPLICA IDENTITY NOTHING'
          WHEN 'i' THEN ' REPLICA IDENTITY USING INDEX ' || (
            SELECT index_class.relname
            FROM pg_catalog.pg_index AS index
            JOIN pg_catalog.pg_class AS index_class ON index_class.oid = index.indexrelid
            WHERE index.indrelid = relation.oid AND index.indisreplident
          )
        END
      END,
      ${formatOwner("relation.relowner")},
      CASE
        WHEN relation.relkind = 'c' THEN (
          SELECT ${formatGrant("row_type.typacl", "'T'", "row_type.typowner")}
          FROM pg_catalog.pg_type AS row_type
          WHERE row_type.oid = relation.reltype
        )
        ELSE ${formatGrant(
          "relation.relacl",
          `(CASE WHEN relation.relkind = 'S' THEN 's' ELSE 'r' END)::"char"`,
          "relation.relowner",
        )}
      END
    ) AS body
  FROM relation
  -- The column that owns a sequence, as of serial or identity.
  LEFT JOIN LATERAL (
    SELECT owner_table.relname, owner_column.attname
    FROM pg_catalog.pg_depend AS dependency
    JOIN pg_catalog.pg_class AS owner_table ON owner_table.oid = dependency.refobjid
    JOIN pg_catalog.pg_attribute AS owner_column
      ON owner_column.attrelid = dependency.refobjid AND owner_column.attnum = dependency.refobjsubid
    WHERE relation.relkind = 'S'
      AND dependency.classid = 'pg_catalog.pg_class'::regclass AND dependency.objid = relation.oid
      AND dependency.refclassid = 'pg_catalog.pg_class'::regclass AND dependency.refobjsubid > 0
      AND dependency.deptype IN ('a', 'i')
  ) AS owner ON true
  UNION ALL
  SELECT 'schema', described_schema.nspname, NULL, NULL, NULL, concat(
    described_schema.nspname,
    ${formatOwner("described_schema.nspowner", "schema_owner")},
    ${formatGrant("described_schema.nspacl", "'n'", "described_schema.nspowner", "schema_owner")}
  )
  FROM pg_catalog.pg_namespace AS described_schema
  WHERE $3::boolean AND described_schema.oid = (SELECT oid FROM namespace)
  UNION ALL
  SELECT
    CASE WHEN relation.relkind = 'c' THEN 'attribute' ELSE 'column' END, attribute.attname, relation.relname, NULL, NULL, concat(
    relation.relname, '.', attribute.attname, ' ', pg_catalog.format_type(attribute.atttypid, attribute.atttypmod),
    CASE WHEN attribute.attcollation <> attribute_type.typcollation THEN ' COLLATE ' || attribute.attcollation::regcollation::text END,
    CASE WHEN attribute.attnotnull THEN ' NOT NULL' END,
    CASE attribute.attgenerated
      WHEN 's' THEN ' GENERATED ALWAYS AS (' || pg_catalog.pg_get_expr(def.adbin, def.adrelid) || ') STORED'
      WHEN 'v' THEN ' GENERATED ALWAYS AS (' || pg_catalog.pg_get_expr(def.adbin, def.adrelid) || ') VIRTUAL'
      ELSE ' DEFAULT ' || pg_catalog.pg_get_expr(def.adbin, def.adrelid)
    END,
    CASE attribute.attidentity
      WHEN 'a' THEN ' GENERATED ALWAYS AS IDENTITY'
      WHEN 'd' THEN ' GENERATED BY DEFAULT AS IDENTITY'
    END,
    CASE WHEN attribute.attstorage <> attribute_type.typstorage THEN
      CASE attribute.attstorage WHEN 'p' THEN ' STORAGE PLAIN' WHEN 'e' THEN ' STORAGE EXTERNAL' WHEN 'm' THEN ' STORAGE MAIN' ELSE ' STORAGE EXTENDED' END
    END,
    CASE attribute.attcompression WHEN 'p' THEN ' COMPRESSION pglz' WHEN 'l' THEN ' COMPRESSION lz4' END,
    -- The default target is NULL since PostgreSQL 17 and -1 before it.
    CASE WHEN attribute.attstattarget >= 0 THEN ' STATISTICS ' || attribute.attstattarget END,
    -- A column grants nothing of its own by default, whether its ACL is NULL or empty.
    ' GRANT ' || nullif(${sortAcl("attribute.attacl")}, '{}')
  )
  FROM relation
  JOIN pg_catalog.pg_attribute AS attribute
    ON attribute.attrelid = relation.oid AND attribute.attnum > 0 AND NOT attribute.attisdropped
  JOIN pg_catalog.pg_type AS attribute_type ON attribute_type.oid = attribute.atttypid
  LEFT JOIN pg_catalog.pg_attrdef AS def ON def.adrelid = attribute.attrelid AND def.adnum = attribute.attnum
  WHERE relation.relkind <> 'S'
  UNION ALL
  SELECT 'constraint', con.conname, relation.relname, NULL, NULL, concat(relation.relname, '.', con.conname, ' ', pg_catalog.pg_get_constraintdef(con.oid))
  FROM relation
  JOIN pg_catalog.pg_constraint AS con ON con.conrelid = relation.oid
  WHERE con.contype <> 'n'
  UNION ALL
  -- An index that is not valid, such as one that a failed concurrent build leaves, serves no query.
  SELECT 'index', index_class.relname, relation.relname, NULL, NULL, concat(pg_catalog.pg_get_indexdef(index.indexrelid), CASE WHEN NOT index.indisvalid THEN ' INVALID' END)
  FROM relation
  JOIN pg_catalog.pg_index AS index ON index.indrelid = relation.oid
  JOIN pg_catalog.pg_class AS index_class ON index_class.oid = index.indexrelid
  UNION ALL
  SELECT 'type', schema_type.typname, schema_type.typname, NULL, NULL, concat(
    schema_type.typname,
    CASE schema_type.typtype
      WHEN 'e' THEN ' ENUM (' || coalesce((
        SELECT string_agg(quote_literal(label.enumlabel), ', ' ORDER BY label.enumsortorder)
        FROM pg_catalog.pg_enum AS label
        WHERE label.enumtypid = schema_type.oid
      ), '') || ')'
      WHEN 'd' THEN concat(
        ' DOMAIN ', pg_catalog.format_type(schema_type.typbasetype, schema_type.typtypmod),
        (
          SELECT ' COLLATE ' || schema_type.typcollation::regcollation::text
          FROM pg_catalog.pg_type AS base_type
          WHERE base_type.oid = schema_type.typbasetype AND schema_type.typcollation <> base_type.typcollation
        ),
        CASE WHEN schema_type.typnotnull THEN ' NOT NULL' END,
        ' DEFAULT ' || schema_type.typdefault
      )
      WHEN 'r' THEN (
        SELECT concat(
          ' RANGE (SUBTYPE = ', pg_catalog.format_type(range.rngsubtype, NULL),
          CASE WHEN range.rngcollation <> 0 THEN ', COLLATION = ' || range.rngcollation::regcollation::text END,
          CASE WHEN range.rngcanonical::oid <> 0 THEN ', CANONICAL = ' || range.rngcanonical::text END,
          CASE WHEN range.rngsubdiff::oid <> 0 THEN ', SUBTYPE_DIFF = ' || range.rngsubdiff::text END,
          ')'
        )
        FROM pg_catalog.pg_range AS range
        WHERE range.rngtypid = schema_type.oid
      )
      ELSE ' BASE'
    END,
    ${formatOwner("schema_type.typowner")},
    ${formatGrant("schema_type.typacl", "'T'", "schema_type.typowner")}
  )
  FROM schema_type
  UNION ALL
  SELECT 'constraint', con.conname, schema_type.typname, NULL, NULL, concat(schema_type.typname, '.', con.conname, ' ', pg_catalog.pg_get_constraintdef(con.oid))
  FROM schema_type
  JOIN pg_catalog.pg_constraint AS con ON con.contypid = schema_type.oid
  WHERE con.contype <> 'n'
  UNION ALL
  SELECT CASE WHEN proc.prokind = 'a' THEN 'aggregate' ELSE 'function' END, proc.proname, NULL, pg_catalog.oidvectortypes(proc.proargtypes), NULL, concat(
    CASE
      -- pg_get_functiondef rejects an aggregate.
      WHEN proc.prokind = 'a' THEN (
        SELECT concat(
          proc.proname, '(', pg_catalog.pg_get_function_identity_arguments(proc.oid), ')',
          ' (SFUNC = ', aggregate.aggtransfn::text, ', STYPE = ', pg_catalog.format_type(aggregate.aggtranstype, NULL),
          CASE WHEN aggregate.aggfinalfn::oid <> 0 THEN ', FINALFUNC = ' || aggregate.aggfinalfn::text END,
          CASE WHEN aggregate.aggcombinefn::oid <> 0 THEN ', COMBINEFUNC = ' || aggregate.aggcombinefn::text END,
          ', INITCOND = ' || quote_literal(aggregate.agginitval),
          ')'
        )
        FROM pg_catalog.pg_aggregate AS aggregate
        WHERE aggregate.aggfnoid = proc.oid
      )
      ELSE rtrim(pg_catalog.pg_get_functiondef(proc.oid), E'\\n')
    END,
    ${formatOwner("proc.proowner")},
    ${formatGrant("proc.proacl", "'f'", "proc.proowner")}
  )
  FROM pg_catalog.pg_proc AS proc
  WHERE proc.pronamespace = (SELECT oid FROM namespace)
    -- An internal dependency marks a function that an object creates with itself, such as the constructors of a range type.
    AND NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend
      WHERE classid = 'pg_catalog.pg_proc'::regclass AND objid = proc.oid AND deptype IN ('e', 'i')
    )
  UNION ALL
  SELECT 'trigger', trigger.tgname, relation.relname, NULL, NULL, concat(pg_catalog.pg_get_triggerdef(trigger.oid), ${formatFiringMode("trigger.tgenabled")})
  FROM relation
  JOIN pg_catalog.pg_trigger AS trigger ON trigger.tgrelid = relation.oid
  WHERE NOT trigger.tgisinternal
  UNION ALL
  SELECT 'rule', rule.rulename, relation.relname, NULL, NULL, concat(pg_catalog.pg_get_ruledef(rule.oid), ${formatFiringMode("rule.ev_enabled")})
  FROM relation
  JOIN pg_catalog.pg_rewrite AS rule ON rule.ev_class = relation.oid
  WHERE rule.rulename <> '_RETURN'
  UNION ALL
  SELECT 'policy', policy.polname, relation.relname, NULL, NULL, concat(
    relation.relname, '.', policy.polname,
    CASE WHEN policy.polpermissive THEN ' AS PERMISSIVE' ELSE ' AS RESTRICTIVE' END,
    ' FOR ', CASE policy.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END,
    ' TO ', (
      SELECT string_agg(role_name, ', ' ORDER BY role_name)
      FROM (
        SELECT CASE WHEN role_oid = 0 THEN 'public' ELSE role_oid::regrole::text END AS role_name
        FROM unnest(policy.polroles) AS role_oid
      ) AS roles
    ),
    ' USING (' || pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) || ')',
    ' WITH CHECK (' || pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) || ')'
  )
  FROM relation
  JOIN pg_catalog.pg_policy AS policy ON policy.polrelid = relation.oid
  UNION ALL
  SELECT 'statistics', statistics.stxname, statistics_table.relname, NULL, NULL, concat(pg_catalog.pg_get_statisticsobjdef(statistics.oid), ${formatOwner("statistics.stxowner")})
  FROM pg_catalog.pg_statistic_ext AS statistics
  JOIN pg_catalog.pg_class AS statistics_table ON statistics_table.oid = statistics.stxrelid
  WHERE statistics.stxnamespace = (SELECT oid FROM namespace)
  UNION ALL
  -- The columns of pg_collation differ between versions of PostgreSQL, and JSON lists those of the running one.
  -- For comparing databases, it leaves out the version of a collation, which follows the library of the server, such as ICU, rather than the schema.
  SELECT 'collation', coll.collname, NULL, coll.collencoding::text, NULL, concat(
    coll.collname, ' ',
    (to_jsonb(coll.*) - 'oid' - 'collname' - 'collnamespace' - 'collowner' - CASE WHEN $3::boolean THEN 'collversion' ELSE '' END)::text,
    ${formatOwner("coll.collowner")}
  )
  FROM pg_catalog.pg_collation AS coll
  WHERE coll.collnamespace = (SELECT oid FROM namespace)
    AND NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend
      WHERE classid = 'pg_catalog.pg_collation'::regclass AND objid = coll.oid AND deptype = 'e'
    )
) AS objects
ORDER BY concat(object, ' ', body) COLLATE "C"
`

/**
 * Kind of a schema object, such as `table` or `index`, at the start of its definition.
 *
 * A minor version may add new kinds, so include a `default` case when switching on the kind.
 */
export type StructureObjectKind =
  | "aggregate"
  | "attribute"
  | "collation"
  | "column"
  | "constraint"
  | "extension"
  | "foreign table"
  | "function"
  | "index"
  | "materialized view"
  | "policy"
  | "rule"
  | "schema"
  | "sequence"
  | "statistics"
  | "table"
  | "trigger"
  | "type"
  | "view"

/** Object of a described schema. */
export interface StructureObject {
  /**
   * Kind of the object: `column` is of a table or a view, `attribute` of a composite type, and a procedure is a `function`.
   *
   * A minor version may add new kinds, so include a `default` case when switching on the kind.
   */
  readonly object: StructureObjectKind
  /** Name of the object, such as of a column. */
  readonly name: string
  /** Table, view, or type that the object is or belongs to, such as the table of an index or of the column that owns a sequence; without it, the object stands on its own, such as a function. */
  readonly table?: string
  /** What tells the object from others of its kind and name: the types of the arguments of a function or an aggregate, such as `integer, text`, or the number of the encoding of a collation. */
  readonly variant?: string
  /** Names of the columns of a table, a view, or a composite type in their order, for comparing databases. */
  readonly columns?: readonly string[]
  /** Whole definition of the object, such as `column form.slug text`. */
  readonly definition: string
}

/**
 * Describes the structure of PostgreSQL schema `schemaName` as its objects in the order of their definitions.
 *
 * It names the owners of the objects other than role `ownerName`, which creates the objects of the schema, such as the role that verifies migrations, read before they run, since a migration may set another role.
 * Two descriptions of one schema compare as its structure only under one search path, since definitions qualify the names of the schemas that the search path lacks.
 * It leaves out the objects of extensions.
 * With `comparable`, for comparing databases, it also describes the schema itself and the order of columns, which the rollback check of the verification leaves out.
 */
export async function describeSchema(
  database: Database,
  schemaName: string,
  ownerName: string,
  comparable = false,
): Promise<StructureObject[]> {
  const { rows } = await database.execute({
    text: describeStatement,
    parameters: [schemaName, ownerName, String(comparable)],
  })
  const objects: StructureObject[] = []
  for (const [object, name, table, variant, columns, definition] of rows) {
    objects.push({
      object: object as StructureObjectKind,
      name: name!,
      ...(table === null ? {} : { table: table! }),
      ...(variant === null ? {} : { variant: variant! }),
      ...(columns === null ? {} : { columns: JSON.parse(columns!) as string[] }),
      definition: definition!,
    })
  }
  return objects
}

/** Structure of a PostgreSQL schema that `describeStructure` reads, a plain value that can be saved as JSON and compared later with `checkStructure` of the same version of the package. */
export interface DatabaseStructure {
  /** Name of the described schema, such as `public`. */
  readonly schemaName: string
  /** Major version of the PostgreSQL server that described it, such as `18`. */
  readonly serverVersion: number
  /** Objects of the schema and the schema itself, in the order of the bytes of their definitions. */
  readonly objects: readonly StructureObject[]
}

/** Options of `describeStructure`. */
export interface DescribeStructureOptions extends MigrationTargetOptions {
  /**
   * Role that should own the objects of the schema, which definitions leave unnamed and privileges name `OWNER`; `current_user` by default.
   *
   * For the owner of the schema itself, `pg_database_owner`, which owns schema `public` of a database that PostgreSQL 15 or later created, counts as this role when it owns the database.
   */
  owner?: string
}

/** Settings of the session that change how definitions print, such as the time zone of a `timestamptz` default, with the values that `runWithDescriptionSettings` gives them, so that schemas described under different settings compare equal. */
const descriptionSettings: readonly (readonly [name: string, value: string])[] = [
  ["TimeZone", "UTC"],
  ["DateStyle", "ISO, MDY"],
  ["IntervalStyle", "postgres"],
  ["extra_float_digits", "1"],
  ["bytea_output", "hex"],
  ["quote_all_identifiers", "off"],
  ["standard_conforming_strings", "on"],
]

/**
 * Describes the structure of the target schema of `target` from the catalogs of PostgreSQL, without reading rows, so that `checkStructure` compares it with the structure of another database.
 *
 * It describes the tables, columns and their order, constraints, indexes, views, sequences, types, functions, triggers, rules, policies, statistics, and collations, and the schema itself, with their owners other than `owner` and their privileges other than the default ones, naming `owner` in privileges as `OWNER`, so that databases with different owner roles compare equal.
 * It leaves out the objects of extensions, comments, tablespaces, and the versions that collations record.
 * It describes the schema under the search path `pg_catalog, pg_temp`, so that definitions name the described schema and the others, such as of extensions, whatever the search path of the connection and whether its role may use the schema.
 * It fixes the settings that change how definitions print, such as `TimeZone`, for the description and restores them after it.
 */
export async function describeStructure(
  target: MigrationTarget,
  options: DescribeStructureOptions = {},
): Promise<DatabaseStructure> {
  checkTargetArguments(target, options)
  const { owner } = options
  if (owner !== undefined && (typeof owner !== "string" || owner === "")) {
    throw new TypeError("owner must be a string that is not empty")
  }
  const database = getTargetDatabase(target)
  // The function of `schemaName` of a Db is called once, so that the call describes one schema.
  const schemaName =
    options.schemaName ?? (isMigrationTargetDb(target) ? target.$schemaName : undefined)
  const { rows } = await database.execute({
    text: "SELECT target.name, EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname = target.name), coalesce($2::text, current_user), EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = coalesce($2::text, current_user)), current_setting('server_version_num') FROM (SELECT coalesce($1::text, current_schema()) AS name) AS target",
    parameters: [schemaName ?? null, owner ?? null],
  })
  const [name, schemaExists, ownerName, ownerExists, versionNumber] = rows[0]!
  if (name === null || name === undefined) {
    throw new Error(
      "Cannot resolve the schema to describe: current_schema() is NULL, since the role may use no schema of the search path; pass schemaName",
    )
  }
  if (schemaExists !== "t") {
    throw new Error(`Cannot describe schema ${name}: it does not exist`)
  }
  if (ownerExists !== "t") {
    throw new Error(
      `Cannot describe schema ${name} with owner ${ownerName}: the role does not exist`,
    )
  }
  const objects = await describeComparableSchema(database, name, ownerName!)
  return {
    schemaName: name,
    serverVersion: Math.floor(Number(versionNumber) / 10000),
    objects,
  }
}

/**
 * Describes the structure of PostgreSQL schema `schemaName` as `describeSchema` with `comparable` does, under search path `pg_catalog, pg_temp` and with fixed settings that change how definitions print, so that every definition names its schema and does not depend on the session.
 *
 * It restores the search path and the settings after the description.
 */
export async function describeComparableSchema(
  database: Database,
  schemaName: string,
  ownerName: string,
): Promise<StructureObject[]> {
  return await runWithDescriptionSettings(
    database,
    () => describeSchema(database, schemaName, ownerName, true),
    { searchPath: ["pg_catalog", "pg_temp"] },
  )
}

/**
 * Describes the structure of the temporary schema `schemaName` of a verification as `describeSchema` does, under the current search path and with fixed settings that change how definitions print, so that a setting of a migration, such as `SET LOCAL TimeZone`, makes no difference between two descriptions.
 *
 * It restores the settings after the description.
 */
export async function describeVerifiedSchema(
  database: Database,
  schemaName: string,
  ownerName: string,
): Promise<StructureObject[]> {
  return await runWithDescriptionSettings(database, () =>
    describeSchema(database, schemaName, ownerName),
  )
}

/** Runs `describe` in a transaction, nested in the enclosing one, if any, with the settings of `descriptionSettings`, and restores the previous settings. */
async function runWithDescriptionSettings(
  database: Database,
  describe: () => Promise<StructureObject[]>,
  options?: TransactionOptions,
): Promise<StructureObject[]> {
  return await database.transaction(async () => {
    const restore = await setDescriptionSettings(database)
    const objects = await describe()
    // A released savepoint keeps its settings until the transaction ends, so restore those of the enclosing transaction; an error rolls them back with the savepoint.
    await database.execute(restore)
    return objects
  }, options)
}

/** Gives the settings of `descriptionSettings` their values until the transaction ends, and returns the statement that restores their previous values. */
async function setDescriptionSettings(database: Database): Promise<SqlStatement> {
  const names: string[] = []
  for (const [name] of descriptionSettings) {
    names.push(name)
  }
  const { rows } = await database.execute({
    text: `SELECT ${names.map((_, index) => `current_setting($${index + 1})`).join(", ")}`,
    parameters: names,
  })
  const previous = rows[0]!
  await database.execute(createSetConfigStatement(descriptionSettings))
  return createSetConfigStatement(names.map((name, index) => [name, previous[index]!] as const))
}

/** Creates a statement that sets each of `settings` until the transaction ends, as `SET LOCAL` does. */
function createSetConfigStatement(
  settings: readonly (readonly [name: string, value: string])[],
): SqlStatement {
  const parameters: string[] = []
  const calls: string[] = []
  for (const [name, value] of settings) {
    parameters.push(name, value)
    calls.push(`set_config($${parameters.length - 1}, $${parameters.length}, true)`)
  }
  return { text: `SELECT ${calls.join(", ")}`, parameters }
}
